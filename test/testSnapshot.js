'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('mocha');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');

// Exercise the adapter itself, stubbing only camera I/O and the ioBroker runtime.
// the compiled adapter: run `npm run build` first
const source = fs.readFileSync(path.join(__dirname, '..', 'build', 'main.js'), 'utf8');
// Complete, decodable 1x1 JPEG, including binary zero bytes.
const image = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDyOiiiuw5D/9k=',
  'base64',
);
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
/** @param {(...args: any[]) => Promise<any>} [request] */
function setup(request = async () => ({ status: 200, data: image })) {
  let now = 1000;
  const calls = [];
  class Adapter extends EventEmitter {
    constructor() {
      super();
      this.config = { useHighRes: false, serverPort: 0 };
      this.log = { debug() {}, info() {}, warn() {}, error() {} };
      this.setTimeout = setTimeout;
      this.clearTimeout = clearTimeout;
    }
    // reversible stand-ins for the AES encryption with the system secret
    encrypt(value) {
      return `enc:${value}`;
    }
    decrypt(value) {
      return value.replace(/^enc:/, '');
    }
  }
  const modules = {
    '@iobroker/adapter-core': { Adapter },
    urllib: {
      request: (...args) => {
        calls.push(args);
        return request(...args);
      },
    },
    json2iob: class {},
    onvif: {},
    xml2js: {},
    './lib/utils': require('../build/lib/utils'),
    './lib/deviceManagement': { OnvifDeviceManagement: class {} },
    'node:http': http,
  };
  const fakeModule = { exports: {} };
  /** @type {any} */
  const context = {
    module: fakeModule,
    exports: fakeModule.exports,
    Buffer,
    Date: { now: () => now },
    require: (name) => {
      assert.ok(Object.hasOwn(modules, name), `Unexpected dependency: ${name}`);
      return modules[name];
    },
  };
  vm.runInNewContext(source, context, { filename: 'build/main.js' });
  const adapter = context.module.exports();
  adapter.deviceNatives.c3 = { snapshotUrl: 'http://camera/c3', user: 'test', password: 'test' };
  adapter.deviceNatives.c4 = { snapshotUrl: 'http://camera/c4', user: 'test', password: 'test' };
  return {
    adapter,
    calls,
    advance: (ms) => {
      now += ms;
    },
  };
}
function fakeFfmpeg(adapter, run) {
  const commands = [];
  adapter.ffmpeg = (url) => {
    /** @type {any} */
    const command = new EventEmitter();
    command.url = url;
    command.inputOptions = () => command;
    command.addOptions = () => command;
    command.kill = () => {
      command.killed = true;
    };
    command.pipe = () => {
      const stream = new PassThrough();
      queueMicrotask(() => run(command, stream));
      return stream;
    };
    commands.push(command);
    return command;
  };
  return commands;
}
function get(port, camera) {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${port}/${camera}?_t=123`, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, data: Buffer.concat(chunks) }));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

describe('Snapshot errors', () => {
  it('logs the error of a request, not the whole request with its socket', async () => {
    const timeout = Object.assign(new Error('Request timeout for 7000 ms'), {
      name: 'HttpClientRequestTimeoutError',
      res: { socket: { bytesRead: 26784410 } },
    });
    const { adapter } = setup(async () => {
      throw timeout;
    });
    const errors = [];
    adapter.log.error = (message) => errors.push(message);
    assert.equal(await adapter.getSnapshot('c3'), undefined);
    assert.deepEqual(errors, ['Cannot get the snapshot of c3: Request timeout for 7000 ms']);
  });

  it('logs the start of an error page of the camera', async () => {
    const page = Buffer.from(`<html><body>${'Internal error '.repeat(40)}</body></html>`);
    const answers = [{ status: 401 }, { status: 500, data: page }];
    const { adapter } = setup(async () => answers.shift());
    const errors = [];
    adapter.log.error = (message) => errors.push(message);
    assert.equal(await adapter.getSnapshot('c3'), undefined);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /^Cannot get the snapshot of c3 \(digest auth\): HTTP 500 <html><body>Internal error /);
    assert.ok(errors[0].length < 300, 'the page is cut');
  });
});

describe('Snapshot concurrency and freshness', () => {
  it('shares a pending fetch even beyond 500 ms and retries immediately after a slow completion', async () => {
    const pending = deferred();
    const { adapter, calls, advance } = setup(() => pending.promise);
    const first = adapter.getSnapshot('c3');
    await Promise.resolve();
    advance(600);
    const second = adapter.getSnapshot('c3');
    pending.resolve({ status: 200, data: image });
    const results = await Promise.all([first, second]);
    assert.ok(results.every((result) => result === image));
    assert.equal(calls.length, 1);
    await adapter.getSnapshot('c3');
    assert.equal(calls.length, 2);
  });

  it('reuses a successful buffer until exactly 500 ms from request start', async () => {
    const { adapter, calls, advance } = setup();
    assert.equal(await adapter.getSnapshot('c3'), image);
    advance(499);
    assert.equal(await adapter.getSnapshot('c3'), image);
    assert.equal(calls.length, 1);
    advance(1);
    await adapter.getSnapshot('c3');
    assert.equal(calls.length, 2);
  });

  it('allows different cameras to fetch independently', async () => {
    const pending = deferred();
    const { adapter, calls } = setup((url) => (url.endsWith('c3') ? pending.promise : Promise.resolve({ status: 200, data: image })));
    const first = adapter.getSnapshot('c3');
    assert.equal(await adapter.getSnapshot('c4'), image);
    assert.equal(calls.length, 2);
    pending.resolve({ status: 200, data: image });
    await first;
  });

  it('does not reuse a snapshot after replacing camera configuration', async () => {
    const { adapter, calls } = setup();
    await adapter.getSnapshot('c3');
    adapter.deviceNatives.c3 = { ...adapter.deviceNatives.c3, snapshotUrl: 'http://camera/new' };
    await adapter.getSnapshot('c3');
    assert.equal(calls.length, 2);
  });

  it('shares Basic-to-Digest authentication and bounds both requests', async () => {
    const { adapter, calls } = setup(async (_url, options) => ({ status: options.digestAuth ? 200 : 401, data: image }));
    const results = await Promise.all([adapter.getSnapshot('c3'), adapter.getSnapshot('c3')]);
    assert.ok(results.every((result) => result === image));
    assert.equal(calls.length, 2);
    assert.equal(calls[0][1].timeout, 7000);
    assert.equal(calls[1][1].timeout, 7000);
    assert.equal(calls[1][1].digestAuth, 'test:test');
  });

  for (const mode of ['http', 'network', 'empty', 'digest']) {
    it(`does not cache ${mode} failures or return an expired image, and recovers`, async () => {
      let fail = false;
      const { adapter, advance } = setup(async (_url, options) => {
        if (!fail) return { status: 200, data: image };
        if (mode === 'network') throw new Error('ETIMEDOUT');
        if (mode === 'empty') return { status: 200, data: Buffer.alloc(0) };
        if (mode === 'digest' && !options.digestAuth) return { status: 401, data: Buffer.alloc(0) };
        return { status: 503, data: Buffer.from('unavailable') };
      });
      await adapter.getSnapshot('c3');
      advance(500);
      fail = true;
      assert.equal(await adapter.getSnapshot('c3'), undefined);
      fail = false;
      assert.equal(await adapter.getSnapshot('c3'), image);
    });
  }

  it('shares FFmpeg fallback, preserves binary chunks and selects high resolution', async () => {
    const { adapter } = setup();
    adapter.config.useHighRes = true;
    adapter.deviceNatives.c3.majorStreamUrl = 'rtsp://camera/main';
    const commands = fakeFfmpeg(adapter, (command, stream) => {
      stream.write(image.subarray(0, 4));
      stream.end(image.subarray(4));
      command.emit('end');
    });
    const results = await Promise.all([adapter.getSnapshot('c3'), adapter.getSnapshot('c3')]);
    results.forEach((result) => assert.deepEqual(result, image));
    assert.equal(commands.length, 1);
    // the native keeps the URL without the login: it is added for ffmpeg
    assert.equal(commands[0].url, 'rtsp://test:test@camera/main');
    assert.equal(adapter.deviceNatives.c3.majorStreamUrl, 'rtsp://camera/main');
  });

  it('uses the minor stream when no snapshot URL exists', async () => {
    const { adapter } = setup();
    adapter.deviceNatives.c3 = { minorStreamUrl: 'rtsp://camera/sub' };
    const commands = fakeFfmpeg(adapter, (_command, stream) => stream.end(image));
    assert.deepEqual(await adapter.getSnapshot('c3'), image);
    assert.equal(commands[0].url, 'rtsp://camera/sub');
  });

  it('kills stalled FFmpeg work, releases all waiters and permits retry', async () => {
    const { adapter } = setup();
    adapter.deviceNatives.c3 = { minorStreamUrl: 'rtsp://camera/sub' };
    let expire;
    adapter.setTimeout = (callback, ms) => {
      assert.equal(ms, 15000);
      expire = callback;
      return 1;
    };
    adapter.clearTimeout = () => {};
    const commands = fakeFfmpeg(adapter, () => {});
    const results = Promise.allSettled([adapter.getSnapshot('c3'), adapter.getSnapshot('c3')]);
    await new Promise(setImmediate);
    expire();
    assert.ok((await results).every((result) => result.status === 'rejected'));
    assert.equal(commands[0].killed, true);
    fakeFfmpeg(adapter, (_command, stream) => stream.end(image));
    assert.deepEqual(await adapter.getSnapshot('c3'), image);
  });

  it('clears failed FFmpeg work for an immediate retry', async () => {
    const { adapter } = setup();
    adapter.deviceNatives.c3 = { minorStreamUrl: 'rtsp://camera/sub' };
    fakeFfmpeg(adapter, (command) => command.emit('error', new Error('camera offline')));
    await assert.rejects(adapter.getSnapshot('c3'), /camera offline/);
    fakeFfmpeg(adapter, (_command, stream) => stream.end(image));
    assert.deepEqual(await adapter.getSnapshot('c3'), image);
  });

  it('answers getSnapshot with the Buffer, or with base64 on request', async () => {
    const { adapter } = setup();
    const answers = [];
    adapter.sendTo = (_from, _command, message) => answers.push(message);
    await adapter.onMessage({ command: 'getSnapshot', message: { id: 'c3' }, from: 'x', callback: {} });
    assert.equal(answers[0].img.rawImage, image);
    await adapter.onMessage({ command: 'getSnapshot', message: { id: 'c3', base64: true }, from: 'x', callback: {} });
    assert.equal(answers[1].img.base64, image.toString('base64'));
    assert.equal(answers[1].img.rawImage, undefined);
  });

  it('answers getSnapshotDataUrl always: a data URL, or an empty string', async () => {
    const { adapter } = setup();
    const answers = [];
    adapter.sendTo = (_from, _command, message) => answers.push(message);
    await adapter.onMessage({ command: 'getSnapshotDataUrl', message: { id: 'c3' }, from: 'x', callback: {} });
    assert.equal(answers[0], `data:image/jpeg;base64,${image.toString('base64')}`);
    await adapter.onMessage({ command: 'getSnapshotDataUrl', message: { id: 'unknown' }, from: 'x', callback: {} });
    assert.equal(answers[1], '');
    adapter.deviceNatives.c3 = { minorStreamUrl: 'rtsp://camera/sub' };
    fakeFfmpeg(adapter, (command) => command.emit('error', new Error('camera offline')));
    await adapter.onMessage({ command: 'getSnapshotDataUrl', message: { id: 'c3' }, from: 'x', callback: {} });
    assert.equal(answers[2], '');
  });

  it('refreshes the infos for remote.Refresh and remote.refresh', async () => {
    const { adapter } = setup();
    const cam = {};
    const refreshed = [];
    adapter.getObjectAsync = async () => ({ native: { ip: '192.168.1.5' } });
    adapter.devices = { '192.168.1.5': cam };
    adapter.fetchCameraInfos = async (c, { address }) => {
      refreshed.push([c, address]);
      return { id: '192_168_1_5_80' };
    };
    await adapter.onStateChange('onvif.0.192_168_1_5_80.remote.Refresh', { val: true, ack: false });
    await adapter.onStateChange('onvif.0.192_168_1_5_80.remote.refresh', { val: true, ack: false });
    assert.equal(refreshed.length, 2);
    assert.ok(refreshed.every(([c, address]) => c === cam && address === '192.168.1.5'));
  });

  it('logs a used server port instead of crashing', async () => {
    const blocker = http.createServer();
    await new Promise((resolve) => blocker.listen(0, resolve));
    const { adapter } = setup();
    const errors = [];
    adapter.log.error = (message) => errors.push(message);
    adapter.config.serverPort = blocker.address().port;
    try {
      adapter.startServer();
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(errors.length, 1);
      assert.match(errors[0], /Error starting server: .*EADDRINUSE/);
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
  });

  it('lists the port in the used resources registry of js-controller 8 once it is open', async () => {
    const free = http.createServer();
    await new Promise((resolve) => free.listen(0, '127.0.0.1', resolve));
    const port = free.address().port;
    await new Promise((resolve) => free.close(resolve));
    const { adapter } = setup();
    const calls = [];
    const warnings = [];
    adapter.log.warn = (message) => warnings.push(message);
    adapter.supportsFeature = (feature) => feature === 'CONTROLLER_USED_RESOURCES';
    adapter.checkUsedResource = async (type, data) => {
      calls.push(['check', type, { ...data }]);
      return [{ instance: 'web.0', isBlocked: true }];
    };
    adapter.registerUsedResource = async (type, data) => calls.push(['register', type, { ...data }]);
    adapter.config.serverPort = String(port);
    adapter.config.serverBind = '127.0.0.1';
    await adapter.startServer();
    try {
      if (!adapter.server.listening) await new Promise((resolve) => adapter.server.once('listening', resolve));
      await new Promise(setImmediate);
      assert.equal(adapter.server.address().address, '127.0.0.1');
      assert.deepEqual(calls, [
        ['check', 'tcpPort', { port, bind: '127.0.0.1' }],
        ['register', 'tcpPort', { port, bind: '127.0.0.1' }],
      ]);
      assert.match(warnings[0], /already used by web\.0/);
    } finally {
      await new Promise((resolve) => adapter.server.close(resolve));
    }
  });

  it('serves concurrent HTTP clients successfully and retains real failure/404 responses', async () => {
    let fail = false;
    const { adapter, calls, advance } = setup(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { status: fail ? 503 : 200, data: image };
    });
    await adapter.startServer();
    if (!adapter.server.listening) await new Promise((resolve) => adapter.server.once('listening', resolve));
    const port = adapter.server.address().port;
    try {
      const results = await Promise.all(Array.from({ length: 8 }, () => get(port, 'c3')));
      results.forEach((result) => {
        assert.equal(result.status, 200);
        assert.deepEqual(result.data, image);
      });
      assert.equal(calls.length, 1);
      assert.equal((await get(port, 'unknown')).status, 404);
      advance(500);
      fail = true;
      assert.equal((await get(port, 'c3')).status, 500);
      fail = false;
      assert.equal((await get(port, 'c3')).status, 200);
    } finally {
      await new Promise((resolve) => adapter.server.close(resolve));
    }
  });
});

describe('Passwords', () => {
  it('moves the plain text password of the settings into the encrypted pass once', async () => {
    const { adapter } = setup();
    const updates = [];
    adapter.updateConfig = async (config) => updates.push(config);
    assert.equal(await adapter.migrateSettingsPassword(), false);
    adapter.config.password = 'secret';
    adapter.config.pass = '';
    assert.equal(await adapter.migrateSettingsPassword(), true);
    // the objects come from the context of the vm: copy them into this one
    assert.deepEqual({ ...updates[0] }, { pass: 'secret', password: '' });
    // a password entered in the new settings before the first start wins
    adapter.config.pass = 'newer';
    assert.equal(await adapter.migrateSettingsPassword(), true);
    assert.deepEqual({ ...updates[1] }, { password: '' });
  });

  it('encrypts the password of a 1.x camera and removes it from its stream URLs', async () => {
    const { adapter } = setup();
    const written = [];
    adapter.extendObject = async (id, obj) => written.push([id, obj]);
    const native = await adapter.readDeviceNative({
      _id: 'onvif.0.cam_80',
      native: {
        id: 'cam_80',
        user: 'admin',
        password: 'p@ss',
        majorStreamUrl: 'rtsp://admin:p@ss@10.0.0.2:554/main',
        minorStreamUrl: 'rtsp://admin:p@ss@10.0.0.2:554/sub',
      },
    });
    assert.equal(native.password, 'p@ss');
    assert.equal(native.majorStreamUrl, 'rtsp://10.0.0.2:554/main');
    assert.equal(native.minorStreamUrl, 'rtsp://10.0.0.2:554/sub');
    assert.equal(native.encrypted, undefined);
    assert.equal(written.length, 1);
    assert.equal(written[0][0], 'cam_80');
    const stored = written[0][1].native;
    assert.equal(stored.password, 'enc:p@ss');
    assert.equal(stored.encrypted, true);
    assert.equal(stored.majorStreamUrl, 'rtsp://10.0.0.2:554/main');
  });

  it('decrypts the password of a camera that is already migrated, without writing', async () => {
    const { adapter } = setup();
    let writes = 0;
    adapter.extendObject = async () => writes++;
    const native = await adapter.readDeviceNative({
      _id: 'onvif.0.cam_80',
      native: { id: 'cam_80', user: 'admin', password: 'enc:secret', encrypted: true, majorStreamUrl: 'rtsp://h/main' },
    });
    assert.equal(native.password, 'secret');
    assert.equal(native.majorStreamUrl, 'rtsp://h/main');
    assert.equal(writes, 0);
  });

  it('stores no password for a camera that uses a credential', () => {
    const { adapter } = setup();
    const stored = adapter.storedNative({ id: 'c', user: 'u', password: 'p', credentialId: 'system.credentials.cam' });
    assert.equal(stored.password, '');
    assert.equal(stored.credentialId, 'system.credentials.cam');
    assert.equal(stored.encrypted, true);
    assert.equal(adapter.storedNative({ id: 'c', user: 'u', password: 'p' }).password, 'enc:p');
  });

  it('adds the login to a stream URL only once', () => {
    const { adapter } = setup();
    const native = { user: 'u', password: 'p' };
    assert.equal(adapter.streamUrlWithLogin('rtsp://h/x', native), 'rtsp://u:p@h/x');
    assert.equal(adapter.streamUrlWithLogin('rtsp://a:b@h/x', native), 'rtsp://a:b@h/x');
    assert.equal(adapter.streamUrlWithLogin('rtsp://h/x', {}), 'rtsp://h/x');
  });
});

describe('Refused logins', () => {
  /** a camera that answers the system time and refuses every other request, which it counts */
  function refusingCam(message = 'Digest authentication failed 401') {
    const requests = [];
    const refuse =
      (name) =>
      (...args) => {
        requests.push(name);
        args[args.length - 1](new Error(message));
      };
    const cam = {
      hostname: '10.0.0.2',
      port: 80,
      username: 'admin',
      password: '',
      getSystemDateAndTime: (callback) => {
        requests.push('time');
        callback(null, 0);
      },
    };
    for (const name of [
      'getDeviceInformation',
      'getProfiles',
      'getCapabilities',
      'getServices',
      'getServiceCapabilities',
      'getScopes',
      'getVideoSources',
      'getStatus',
      'getPresets',
    ]) {
      cam[name] = refuse(name);
    }
    return { cam, requests };
  }

  it('recognizes a refused login and a camera locked because of wrong logins', () => {
    const { isLoginError } = require('../build/lib/utils');
    assert.ok(isLoginError(new Error('Digest authentication failed 401')));
    assert.ok(
      isLoginError('ONVIF SOAP Fault: The device is locked because of entering wrong username/password many times.'),
    );
    assert.ok(isLoginError({ message: 'Sender not Authorized' }));
    assert.equal(isLoginError(new Error('connect ETIMEDOUT 10.0.0.2:80')), false);
    assert.equal(isLoginError(undefined), false);
  });

  it('recognizes a 401 that a camera answers with an HTML page', () => {
    const { isLoginError, withLoginHint } = require('../build/lib/utils');
    const html = '<html><body><h2>Access Error: 401 -- Unauthorized</h2></body></html>';
    assert.ok(isLoginError(withLoginHint(new Error('Wrong ONVIF SOAP response'), html)));
    assert.equal(isLoginError(withLoginHint(new Error('Wrong ONVIF SOAP response'), '<html>404</html>')), false);
    assert.equal(withLoginHint(null, html), null);
  });

  it('asks no snapshot of a camera that refused the login, and stops at a refused snapshot', async () => {
    const { adapter, calls } = setup(async () => ({ status: 401, data: Buffer.from('') }));
    adapter.getObjectAsync = async () => null;
    assert.equal(await adapter.getSnapshot('c3'), undefined);
    // Basic, then Digest: both refused
    assert.equal(calls.length, 2);
    assert.ok(adapter.loginBlocked.has('c3'));
    assert.equal(await adapter.getSnapshot('c3'), undefined);
    assert.equal(calls.length, 2);
    // another camera is not affected
    await adapter.getSnapshot('c4');
    assert.equal(calls.length, 4);
  });

  it('stops reading the infos at the first refused login and writes nothing', async () => {
    const { adapter } = setup();
    const written = [];
    adapter.extendObject = async (id) => written.push(id);
    adapter.setObjectNotExistsAsync = async (id) => written.push(id);
    const { cam, requests } = refusingCam();
    assert.equal(await adapter.fetchCameraInfos(cam, { address: '10.0.0.2' }), undefined);
    assert.deepEqual(requests, ['time', 'getDeviceInformation']);
    assert.match(cam.loginError, /401/);
    assert.deepEqual(written, []);
  });

  it('does not add a camera that refuses the login', async () => {
    const { adapter } = setup();
    const { cam } = refusingCam();
    await assert.rejects(adapter.addConnectedCamera(cam, '10.0.0.2'), /refuses the login: Digest authentication failed 401/);
    assert.equal(Object.keys(adapter.deviceNatives).includes('10_0_0_2_80'), false);
  });

  it('waits 5 minutes after a refused login, doubled up to an hour, and logs a refusal once', async () => {
    const { adapter, advance } = setup();
    const warnings = [];
    adapter.log.warn = (message) => warnings.push(message);
    adapter.getObjectAsync = async () => null;
    adapter.loginRejected('cam_80', 'admin', false, new Error('Digest authentication failed 401'));
    // the event loop and the infos at the same time: one refusal
    adapter.loginRejected('cam_80', 'admin', false, 'locked');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /user "admin" and no password \(Digest authentication failed 401\)\. Next try in 5 minutes/);
    const waits = [];
    let previous = 1000;
    for (let i = 0; i < 6; i++) {
      const { until } = adapter.loginBlocked.get('cam_80');
      waits.push((until - previous) / 60000);
      advance(until - previous);
      previous = until;
      adapter.loginRejected('cam_80', 'admin', false, 'locked');
    }
    assert.deepEqual(waits, [5, 10, 20, 40, 60, 60]);
  });

  it('does not contact a camera that refused the login before the wait is over, then tries once', async () => {
    const { adapter, advance } = setup();
    adapter.deviceNatives = { cam_80: { id: 'cam_80', ip: '10.0.0.2', port: 80, user: 'admin', password: '' } };
    adapter.getObjectAsync = async () => null;
    const rebuilt = [];
    adapter.rebuildCamera = async (id) => {
      rebuilt.push(id);
      return false;
    };
    adapter.loginRejected('cam_80', 'admin', false, 'Digest authentication failed 401');
    await adapter.checkCameras();
    advance(5 * 60 * 1000 - 1);
    await adapter.checkCameras();
    assert.deepEqual(rebuilt, []);
    advance(1);
    await adapter.checkCameras();
    assert.deepEqual(rebuilt, ['cam_80']);
  });

  it('stops the event loop on a refused login and counts only real answers as connected', async () => {
    const { adapter } = setup();
    adapter.getObjectAsync = async () => null;
    adapter.setObjectNotExistsAsync = async () => {};
    adapter.extendObject = async () => {};
    adapter.setState = async () => {};
    const cam = new EventEmitter();
    cam.username = 'admin';
    cam.password = 'wrong';
    await adapter.attachCamEvents({ native: { id: 'cam_80' } }, cam);
    assert.equal(cam.listenerCount('event'), 1);
    cam.emit(
      'eventsError',
      new Error('ONVIF SOAP Fault: The device is locked because of entering wrong username/password many times'),
    );
    assert.equal(cam.listenerCount('event'), 0);
    assert.equal(cam.connected, false);
    assert.ok(adapter.loginBlocked.has('cam_80'));
    // a SOAP fault is an answer, but no success
    cam.emit('rawResponse', '<fault/>', 500);
    assert.equal(cam.connected, false);
    assert.ok(adapter.loginBlocked.has('cam_80'));
    cam.emit('rawResponse', '<ok/>', 200);
    assert.equal(cam.connected, true);
    assert.equal(adapter.loginBlocked.has('cam_80'), false);
  });

  it('tries a new login at once, also while the old one waits', async () => {
    const { adapter } = setup();
    adapter.deviceNatives = { cam_80: { id: 'cam_80', ip: '10.0.0.2', port: 80, user: 'admin', password: '' } };
    adapter.getObjectAsync = async () => null;
    adapter.extendObject = async () => {};
    adapter.loginRejected('cam_80', 'admin', false, 'Digest authentication failed 401');
    const rebuilt = [];
    adapter.rebuildCamera = async (id) => {
      rebuilt.push([id, adapter.loginBlocked.has(id)]);
      return true;
    };
    assert.equal(await adapter.changeLogin('cam_80', { user: 'admin', password: 'secret' }), true);
    assert.deepEqual(rebuilt, [['cam_80', false]]);
    assert.equal(adapter.deviceNatives.cam_80.password, 'secret');
  });

  it('keeps a password it cannot decrypt and does not contact the camera with it', async () => {
    const { adapter } = setup();
    adapter.decrypt = () => {
      throw new Error('bad decrypt');
    };
    const written = [];
    adapter.extendObject = async (id, obj) => written.push(obj);
    const native = await adapter.readDeviceNative({
      _id: 'onvif.0.cam_80',
      native: { id: 'cam_80', ip: '10.0.0.2', port: 80, user: 'admin', password: 'enc:other-secret', encrypted: true },
    });
    assert.equal(native.password, '');
    assert.deepEqual(written, []);
    // written back as it is, until a new password is entered
    assert.equal(adapter.storedNative(native).password, 'enc:other-secret');
    assert.equal('undecryptable' in adapter.storedNative(native), false);
    assert.equal(adapter.storedNative({ ...native, password: 'new' }).password, 'enc:new');

    adapter.deviceNatives = { cam_80: native };
    let connects = 0;
    adapter.initDevice = async () => {
      connects++;
      throw { err: new Error('must not connect') };
    };
    await adapter.checkCameras();
    assert.equal(await adapter.rebuildCamera('cam_80'), false);
    assert.equal(connects, 0);
  });
});

describe('PTZ', () => {
  /** a connected PTZ camera that records its requests */
  function ptzSetup() {
    const { adapter } = setup();
    const requests = [];
    const record =
      (name, answer) =>
      (options, callback) => {
        requests.push([name, { ...options }]);
        callback(null, typeof answer === 'function' ? answer() : answer);
      };
    const cam = {
      username: 'admin',
      password: 'secret',
      continuousMove: record('continuousMove'),
      stop: record('stop'),
      gotoPreset: record('gotoPreset'),
      gotoHomePosition: record('gotoHomePosition'),
      setPreset: record('setPreset'),
      getPresets: record('getPresets', () => ({
        Gate: { $: { token: '1' }, name: 'Gate' },
        Garden: { $: { token: '2' }, name: 'Garden' },
      })),
    };
    adapter.deviceNatives = { cam_80: { id: 'cam_80', ip: '10.0.0.2', hostname: '10.0.0.2', port: 80, ptz: true } };
    adapter.devices = { '10.0.0.2': cam };
    adapter.json2iob = { parse: async () => {} };
    const states = {};
    const objects = { 'cam_80.remote.gotoPreset': { _id: 'onvif.0.cam_80.remote.gotoPreset', type: 'state', common: {} } };
    adapter.namespace = 'onvif.0';
    adapter.getObjectAsync = async (id) => objects[id] || (id === 'cam_80' ? { native: { ip: '10.0.0.2' } } : null);
    adapter.setObject = async (id, obj) => (objects[id] = obj);
    adapter.getStateAsync = async (id) => (id in states ? { val: states[id] } : null);
    adapter.setState = async (id, val, ack) => (states[id] = { val, ack });
    return { adapter, cam, requests, states, objects };
  }
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // the answers come from the context of the vm: as plain objects of this one
  const plain = (value) => JSON.parse(JSON.stringify(value));

  it('moves with the given speeds, a repeated move only longer, and stops by itself when the time is over', async () => {
    const { adapter, requests } = ptzSetup();
    assert.deepEqual(plain(await adapter.ptz({ id: 'cam_80', action: 'move', x: 0.5, time: 100 })), { result: 'moving' });
    // a held button in the live view sends the same move again
    await wait(60);
    await adapter.ptz({ id: 'cam_80', action: 'move', x: 0.5, time: 100 });
    assert.deepEqual(requests, [
      ['continuousMove', { x: 0.5, y: 0, zoom: 0, onlySendPanTilt: true, onlySendZoom: false }],
    ]);
    await wait(60);
    assert.equal(requests.length, 1, 'renewed: not stopped yet');
    await wait(80);
    assert.deepEqual(requests[1], ['stop', {}]);
  });

  it('stops at once, sends only the zoom of a zoom move and keeps the speeds within -1..1', async () => {
    const { adapter, requests } = ptzSetup();
    await adapter.ptz({ id: 'cam_80', action: 'move', zoom: 3, time: 100 });
    assert.deepEqual(plain(await adapter.ptz({ id: 'cam_80', action: 'stop' })), { result: 'stopped' });
    await wait(150);
    assert.deepEqual(requests, [
      ['continuousMove', { x: 0, y: 0, zoom: 1, onlySendPanTilt: false, onlySendZoom: true }],
      ['stop', {}],
    ]);
  });

  it('steps with the states remote.ptz* and their speed and duration', async () => {
    const { adapter, requests, states } = ptzSetup();
    await adapter.onStateChange('onvif.0.cam_80.remote.ptzSpeed', { val: 3, ack: false });
    assert.deepEqual(states['onvif.0.cam_80.remote.ptzSpeed'], { val: 1, ack: true });
    await adapter.onStateChange('onvif.0.cam_80.remote.ptzSpeed', { val: 0.3, ack: false });
    await adapter.onStateChange('onvif.0.cam_80.remote.ptzStep', { val: 100, ack: false });
    states['cam_80.remote.ptzSpeed'] = 0.3;
    states['cam_80.remote.ptzStep'] = 100;
    await adapter.onStateChange('onvif.0.cam_80.remote.ptzLeft', { val: true, ack: false });
    assert.deepEqual(requests, [
      ['continuousMove', { x: -0.3, y: 0, zoom: 0, onlySendPanTilt: true, onlySendZoom: false }],
    ]);
    await wait(150);
    assert.deepEqual(requests[1], ['stop', {}]);
    await adapter.onStateChange('onvif.0.cam_80.remote.gotoHomePosition', { val: true, ack: false });
    assert.deepEqual(requests[2], ['gotoHomePosition', {}]);
  });

  it('goes to a preset, lists the presets and offers them as values of remote.gotoPreset', async () => {
    const { adapter, requests, objects } = ptzSetup();
    await adapter.onStateChange('onvif.0.cam_80.remote.gotoPreset', { val: '1', ack: false });
    assert.deepEqual(requests[0], ['gotoPreset', { preset: '1' }]);
    // the library puts the token into the XML as it is
    await adapter.ptz({ id: 'cam_80', action: 'preset', preset: '<x>' });
    assert.deepEqual(requests[1], ['gotoPreset', { preset: '&lt;x&gt;' }]);
    assert.deepEqual(plain(await adapter.ptz({ id: 'cam_80', action: 'presets' })), {
      result: [
        { token: '1', name: 'Gate' },
        { token: '2', name: 'Garden' },
      ],
      home: true,
    });
    assert.deepEqual({ ...objects['cam_80.remote.gotoPreset'].common.states }, { 1: 'Gate', 2: 'Garden' });
    assert.equal((await adapter.ptz({ id: 'cam_80', action: 'setPreset', name: 'Door' })).result, 'Saved the preset Door');
    assert.deepEqual(requests[3], ['setPreset', { presetName: 'Door' }]);
    assert.equal(requests[4][0], 'getPresets');
  });

  it('offers no home position when the PTZ nodes of the camera have none', async () => {
    const { ptzHomeSupported } = require('../build/lib/utils');
    // GetNodes as the onvif library gives it: by token, "true"/"false" as booleans
    assert.equal(ptzHomeSupported({ PTZNODE_1: { name: 'PTZ', homeSupported: false } }), false);
    assert.equal(ptzHomeSupported({ a: { homeSupported: false }, b: { homeSupported: true } }), true);
    assert.equal(ptzHomeSupported({ a: { name: 'PTZ' } }), undefined, 'not said: offered');
    assert.equal(ptzHomeSupported(undefined), undefined);

    const { adapter, requests } = ptzSetup();
    adapter.deviceNatives.cam_80.ptzHome = false;
    assert.match((await adapter.ptz({ id: 'cam_80', action: 'home' })).error, /no home position/);
    await adapter.onStateChange('onvif.0.cam_80.remote.gotoHomePosition', { val: true, ack: false });
    assert.equal(requests.filter(([name]) => name === 'gotoHomePosition').length, 0);
    assert.equal((await adapter.ptz({ id: 'cam_80', action: 'presets' })).home, false);
  });

  it('refuses a camera that is not connected or refuses the login, and answers the message always', async () => {
    const { adapter, requests } = ptzSetup();
    const answers = [];
    adapter.sendTo = (from, command, message) => answers.push(message);
    await adapter.onMessage({ command: 'ptz', message: { id: 'other_80', action: 'stop' }, from: 'x', callback: {} });
    assert.match(answers[0].error, /not connected/);
    adapter.loginRejected('cam_80', 'admin', true, 'Digest authentication failed 401');
    await adapter.onMessage({ command: 'ptz', message: { id: 'cam_80', action: 'home' }, from: 'x', callback: {} });
    assert.match(answers[1].error, /refuses the login/);
    assert.equal(requests.length, 0);
  });
});
