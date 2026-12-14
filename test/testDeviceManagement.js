'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('mocha');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

// the compiled device manager with the real dm-utils: run `npm run build` first
const { OnvifDeviceManagement } = require('../build/lib/deviceManagement');

/** an adapter with two cameras: cam_80 is connected and has a snapshot URL, other_80 is not connected */
function setup() {
  const calls = [];
  const objects = {
    cam_80: {
      _id: 'onvif.0.cam_80',
      type: 'device',
      common: { name: 'Vendor Model 10.0.0.2:80' },
      native: {
        id: 'cam_80',
        ip: '10.0.0.2',
        port: 80,
        user: 'admin',
        password: 'enc:secret',
        encrypted: true,
        majorStreamUrl: 'rtsp://10.0.0.2:554/main',
        minorStreamUrl: 'rtsp://10.0.0.2:554/sub',
        snapshotUrl: 'http://10.0.0.2/snap.jpg',
      },
    },
    other_80: {
      _id: 'onvif.0.other_80',
      type: 'device',
      common: { name: 'Other 10.0.0.3:80' },
      native: { id: 'other_80', ip: '10.0.0.3', port: 80, credentialId: 'system.credentials.cams', encrypted: true },
    },
    'cam_80.remote.gotoPreset': {
      _id: 'onvif.0.cam_80.remote.gotoPreset',
      type: 'state',
      common: { type: 'string', states: { '001': 'Gate', '002': 'Door' } },
      native: {},
    },
  };
  // the events as Reolink sends them: a state appears with the first event
  const event = (topic, type) => ({ _id: `onvif.0.cam_80.events.${topic}`, type: 'state', common: { type } });
  const events = {};
  for (const [topic, type] of [
    ['VideoSource/MotionAlarm', 'boolean'],
    ['RuleEngine/CellMotionDetector/Motion', 'boolean'],
    ['RuleEngine/CellMotionDetector/Motion_Rule', 'string'],
    ['RuleEngine/MyRuleDetector/PeopleDetect', 'boolean'],
    ['RuleEngine/MyRuleDetector/VehicleDetect', 'boolean'],
    ['RuleEngine/MyRuleDetector/Non_Motor_VehicleDetect', 'boolean'],
    ['RuleEngine/MyRuleDetector/DogCatDetect', 'boolean'],
    ['RuleEngine/MyRuleDetector/Visitor', 'boolean'],
  ]) {
    events[`onvif.0.cam_80.events.${topic}`] = event(topic, type);
  }
  const adapter = new EventEmitter();
  Object.assign(adapter, {
    name: 'onvif',
    namespace: 'onvif.0',
    config: { user: 'admin', pass: 'settings-pass', credentialId: '', useHighRes: false },
    log: { debug() {}, info() {}, warn() {}, error() {} },
    deviceNatives: { cam_80: { ...objects.cam_80.native, password: 'secret' } },
    getDevicesAsync: async () => Object.values(objects),
    getObjectAsync: async (id) => objects[id],
    getForeignObjectsAsync: async (pattern) => (pattern === 'onvif.0.cam_80.events.*' ? events : {}),
    getSnapshotDataUrl: async (id) => (id === 'cam_80' ? 'data:image/jpeg;base64,AAA=' : ''),
    ptzButton: async (id, command, value) => {
      calls.push(['ptzButton', id, command, value]);
      return command === 'ptzZoomIn' ? { error: 'The camera did not accept it' } : { result: 'moving' };
    },
    getStateAsync: async (id) => (id === 'cam_80.infos.deviceInformation.manufacturer' ? { val: 'Vendor' } : null),
    addCamera: async (ip, port, login) => {
      calls.push(['addCamera', ip, port, login]);
      return { name: 'New camera' };
    },
    changeLogin: async (id, login) => {
      calls.push(['changeLogin', id, login]);
      return true;
    },
    refreshCamera: async (id) => id === 'cam_80',
    removeCamera: async (id) => calls.push(['removeCamera', id]),
    discoverCameras: async () => ['Found camera'],
  });
  const dm = new OnvifDeviceManagement(adapter);
  return { adapter, dm, calls };
}

/** a context of an action that answers the form with `form` and records the messages */
function context(form) {
  const messages = [];
  const forms = [];
  return {
    messages,
    forms,
    showMessage: async (text) => messages.push(text),
    showConfirmation: async () => true,
    showForm: async (schema, options) => {
      forms.push({ schema, options });
      return form;
    },
    openProgress: async () => ({ update: async () => {}, close: async () => {} }),
  };
}

async function loadCards(dm) {
  const cards = [];
  await dm.loadDevices({ addDevice: (card) => cards.push(card), setTotalDevices: () => {} });
  return cards;
}

describe('Device manager', () => {
  it('shows a picture on the card of a connected camera only', async () => {
    const { dm } = setup();
    const [cam, other] = await loadCards(dm);
    assert.equal(cam.id, 'cam_80');
    assert.equal(cam.identifier, '10.0.0.2:80');
    assert.equal(cam.status.connection.stateId, 'onvif.0.cam_80.connection');
    const picture = cam.customInfo.schema.items._snapshot;
    assert.equal(picture.type, 'imageSendTo');
    assert.equal(picture.command, 'getSnapshotDataUrl');
    assert.deepEqual(picture.data, { id: 'cam_80' });
    // with a snapshot URL the picture loads directly
    assert.equal(picture.sendFirstByClick, undefined);
    assert.equal(other.customInfo, undefined);
  });

  it('shows the picture of an ffmpeg camera only on request', async () => {
    const { adapter, dm } = setup();
    delete adapter.deviceNatives.cam_80.snapshotUrl;
    const [cam] = await loadCards(dm);
    assert.equal(cam.customInfo.schema.items._snapshot.sendFirstByClick.de, 'Bild anzeigen');
  });

  it('shows the live view and the stream URLs without a password in the details', async () => {
    const { dm } = setup();
    const details = await dm.getDeviceDetails('cam_80');
    const live = details.schema.items._live;
    assert.equal(live.type, 'iframe');
    assert.equal(live.url, 'adapter/onvif/live.html?instance=onvif.0&id=cam_80');
    assert.equal(details.data.manufacturer, 'Vendor');
    assert.equal(details.data.majorStreamUrl, 'rtsp://10.0.0.2:554/main');
    assert.equal(details.data.login, 'admin');
    assert.ok(!JSON.stringify(details).includes('secret'));

    const other = await dm.getDeviceDetails('other_80');
    assert.equal(other.schema.items._live, undefined);
    assert.ok(other.schema.items._notConnected);
    assert.equal(other.data.login, 'system.credentials.cams');
    assert.equal(await dm.getDeviceDetails('unknown'), null);
  });

  it('shows the PTZ controls in the live view of a PTZ camera', async () => {
    const { adapter, dm } = setup();
    adapter.deviceNatives.cam_80.ptz = true;
    const details = await dm.getDeviceDetails('cam_80');
    assert.equal(details.schema.items._live.url, 'adapter/onvif/live.html?instance=onvif.0&id=cam_80&ptz=1');
  });

  it('shows the camera with its picture and its events, without PTZ', async () => {
    const { dm } = setup();
    const [cam, other] = await loadCards(dm);
    assert.equal(other.controls, undefined);
    const picture = cam.controls.find((c) => c.role === 'link.camera');
    assert.equal(picture.type, 'info');
    assert.equal(picture.needsConnection, true);
    assert.equal(picture.refreshInterval, 10000);
    const state = await picture.getStateHandler('cam_80');
    assert.equal(state.val, 'data:image/jpeg;base64,AAA=');
    assert.ok(state.ts > 0);
    assert.equal(cam.controls.filter((c) => c.role?.startsWith('button.camera')).length, 0);

    const roles = Object.fromEntries(cam.controls.filter((c) => c.role?.startsWith('sensor.')).map((c) => [c.role, c]));
    assert.deepEqual(Object.keys(roles).sort(), [
      'sensor.doorbell',
      'sensor.motion',
      'sensor.motion.animal',
      'sensor.motion.person',
      'sensor.motion.vehicle',
    ]);
    // the cell motion detector before the motion alarm, the bicycles are no vehicles
    assert.equal(roles['sensor.motion'].stateId, 'onvif.0.cam_80.events.RuleEngine/CellMotionDetector/Motion');
    assert.equal(roles['sensor.motion.vehicle'].stateId, 'onvif.0.cam_80.events.RuleEngine/MyRuleDetector/VehicleDetect');
    assert.equal(roles['sensor.doorbell'].stateId, 'onvif.0.cam_80.events.RuleEngine/MyRuleDetector/Visitor');
    assert.equal(roles['sensor.motion.person'].label.de, 'Person');
    assert.equal(roles['sensor.motion.animal'].label.de, 'Tier');
    // events stay visible while the camera is offline: when each one was last
    assert.equal(roles['sensor.motion'].needsConnection, undefined);
  });

  it('takes a picture of an ffmpeg camera on the card only on request', async () => {
    const { adapter, dm } = setup();
    delete adapter.deviceNatives.cam_80.snapshotUrl;
    const [cam] = await loadCards(dm);
    assert.equal(cam.controls.find((c) => c.role === 'link.camera').refreshInterval, 0);
  });

  it('moves a PTZ camera with its buttons and presets', async () => {
    const { adapter, dm, calls } = setup();
    adapter.deviceNatives.cam_80.ptz = true;
    const [cam] = await loadCards(dm);
    const byRole = Object.fromEntries(cam.controls.map((c) => [c.role, c]));
    for (const role of ['up', 'down', 'left', 'right', 'zoomin', 'zoomout', 'home']) {
      assert.equal(byRole[`button.camera.${role}`].type, 'button', role);
      assert.equal(byRole[`button.camera.${role}`].needsConnection, true, role);
    }
    assert.equal(byRole['button.camera.left'].label.de, 'Links');

    const left = byRole['button.camera.left'];
    const moved = await left.handler('cam_80', left.id, true);
    assert.equal(moved.val, true);
    await left.handler('cam_80', left.id, false);
    assert.deepEqual(calls.slice(0, 2), [
      ['ptzButton', 'cam_80', 'ptzLeft', true],
      ['ptzButton', 'cam_80', 'ptzLeft', false],
    ]);
    const refused = await byRole['button.camera.zoomin'].handler('cam_80', 'ptzZoomIn', true);
    assert.equal(refused.error.message, 'The camera did not accept it');

    const presets = byRole['level.camera.ptz'];
    assert.equal(presets.type, 'select');
    assert.deepEqual(presets.options, [
      { value: '001', label: 'Gate' },
      { value: '002', label: 'Door' },
    ]);
    await presets.handler('cam_80', presets.id, '002');
    assert.deepEqual(calls.at(-1), ['ptzButton', 'cam_80', 'gotoPreset', '002']);
    await byRole['button.camera.home'].handler('cam_80', 'gotoHomePosition', true);
    assert.deepEqual(calls.at(-1), ['ptzButton', 'cam_80', 'gotoHomePosition', true]);
  });

  it('has no home button for a camera without a home position', async () => {
    const { adapter, dm } = setup();
    Object.assign(adapter.deviceNatives.cam_80, { ptz: true, ptzHome: false });
    const [cam] = await loadCards(dm);
    assert.ok(cam.controls.some((c) => c.role === 'button.camera.left'));
    assert.ok(!cam.controls.some((c) => c.role === 'button.camera.home'));
  });

  it('adds a camera with the password of the settings if none is entered', async () => {
    const { dm, calls } = setup();
    const info = await dm.getInstanceInfo();
    const add = info.actions.find((a) => a.id === 'add');
    const ctx = context({ ip: ' 10.0.0.5 ', port: 8080, user: 'cam', password: '', credentialId: '' });
    assert.deepEqual(await add.handler(ctx), { refresh: true });
    assert.deepEqual(calls[0], ['addCamera', '10.0.0.5', 8080, { user: 'cam', password: 'settings-pass', credentialId: undefined }]);
    assert.equal(ctx.forms[0].options.data.password, '');
    assert.equal(ctx.messages[0].en, 'Added the camera New camera');
  });

  it('changes the login without sending the password to the browser', async () => {
    const { dm, calls } = setup();
    const [cam] = await loadCards(dm);
    const login = cam.actions.find((a) => a.id === 'login');
    const ctx = context({ user: 'new', password: '', credentialId: 'system.credentials.cams' });
    const result = await login.handler('cam_80', ctx);
    assert.equal(ctx.forms[0].options.data.password, '');
    assert.deepEqual(calls[0], ['changeLogin', 'cam_80', { user: 'new', password: '', credentialId: 'system.credentials.cams' }]);
    assert.equal(result.update.id, 'cam_80');
    assert.equal(ctx.messages.length, 0);
  });

  it('says so if the camera refuses the new login', async () => {
    const { adapter, dm } = setup();
    adapter.changeLogin = async () => false;
    const [cam] = await loadCards(dm);
    const ctx = context({ user: 'admin', password: 'wrong', credentialId: '' });
    await cam.actions.find((a) => a.id === 'login').handler('cam_80', ctx);
    assert.match(ctx.messages[0].en, /the camera refuses it or does not answer/);
    assert.match(ctx.messages[0].de, /Kamera lehnt sie ab/);
  });

  it('deletes a camera and refreshes only a connected one', async () => {
    const { dm, calls } = setup();
    const [cam, other] = await loadCards(dm);
    assert.deepEqual(await cam.actions.find((a) => a.id === 'delete').handler('cam_80'), { delete: 'cam_80' });
    assert.deepEqual(calls[0], ['removeCamera', 'cam_80']);
    const ctx = context();
    assert.deepEqual(await other.actions.find((a) => a.id === 'refresh').handler('other_80', ctx), { refresh: 'none' });
    assert.equal(ctx.messages.length, 1);
  });

  it('reports the cameras the discovery added', async () => {
    const { dm } = setup();
    const info = await dm.getInstanceInfo();
    const ctx = context();
    assert.deepEqual(await info.actions.find((a) => a.id === 'discover').handler(ctx), { refresh: true });
    assert.equal(ctx.messages[0].de, 'Hinzugefügte Kameras: Found camera');
  });
});

describe('Translations', () => {
  it('has every text of en.json in every language', () => {
    const dir = path.join(__dirname, '..', 'admin', 'i18n');
    const keys = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'))).sort();
    for (const file of fs.readdirSync(dir)) {
      const words = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      assert.deepEqual(Object.keys(words).sort(), keys, file);
      for (const key of keys) {
        assert.ok(words[key], `${file}: ${key}`);
      }
    }
  });

  it('has a translation for every text of the device manager', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'deviceManagement.ts'), 'utf8');
    const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'admin', 'i18n', 'en.json'), 'utf8'));
    // t('...') and the read-only fields of the details, text('...')
    const used = [...source.matchAll(/\b(?:t|text)\(\s*'([^']+)'/g)].map((m) => m[1]);
    assert.ok(used.length > 20);
    assert.ok(used.includes('Firmware'));
    for (const key of used) {
      assert.ok(en[key], key);
    }
  });

  it('has a translation for every text of the settings', () => {
    const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'admin', 'jsonConfig.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'admin', 'i18n', 'en.json'), 'utf8'));
    const used = [];
    const collect = (items) => {
      for (const item of Object.values(items)) {
        for (const attr of ['label', 'text', 'help', 'title']) {
          if (typeof item[attr] === 'string') used.push(item[attr]);
        }
        for (const attr of ['error', 'result']) {
          if (item[attr]) used.push(...Object.values(item[attr]));
        }
        if (item.items) collect(item.items);
      }
    };
    collect(config.items);
    assert.ok(used.length > 20);
    for (const key of used) {
      assert.ok(en[key], key);
    }
  });
});
