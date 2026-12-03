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
  };
  const adapter = new EventEmitter();
  Object.assign(adapter, {
    name: 'onvif',
    namespace: 'onvif.0',
    config: { user: 'admin', pass: 'settings-pass', credentialId: '', useHighRes: false },
    log: { debug() {}, info() {}, warn() {}, error() {} },
    deviceNatives: { cam_80: { ...objects.cam_80.native, password: 'secret' } },
    getDevicesAsync: async () => Object.values(objects),
    getObjectAsync: async (id) => objects[id],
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
