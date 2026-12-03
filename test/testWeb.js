'use strict';

const assert = require('node:assert/strict');
const { describe, it, afterEach } = require('mocha');

// the compiled extension: run `npm run build` first. web loads it like this and takes `default`
const OnvifWebExtension = require('../build/lib/web').default;

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

/**
 * The extension with a fake web instance: `answer` is what onvif answers to getSnapshotDataUrl (null: no answer)
 *
 * @param {object} [options]
 * @param {unknown} [options.answer]
 * @param {boolean} [options.alive]
 */
function setup({ answer = `data:image/jpeg;base64,${JPEG.toString('base64')}`, alive = true } = {}) {
  const routes = {};
  const messages = [];
  const adapter = {
    log: { debug() {}, info() {}, warn() {}, error() {} },
    getForeignStateAsync: async (id) => (id === 'system.adapter.onvif.0.alive' ? { val: alive } : null),
    getForeignObjectAsync: async (id) => (id === 'onvif.0.cam_80' ? { type: 'device' } : null),
    sendTo: (instance, command, message, callback) => {
      messages.push([instance, command, message]);
      if (answer !== null) {
        setImmediate(() => callback(answer));
      }
    },
  };
  const app = { use: (path, handler) => (routes[path] = handler) };
  const ext = new OnvifWebExtension({}, { port: 8082 }, adapter, { _id: 'system.adapter.onvif.0', native: {} }, app);
  return { ext, routes, messages };
}

/** calls the route like express does: the URL without the mount point */
function get(handler, url) {
  return new Promise((resolve) => {
    const res = {
      headersSent: false,
      writeHead(status, headers) {
        this.status = status;
        this.headers = headers;
        this.headersSent = true;
      },
      end(body) {
        resolve({ status: this.status, headers: this.headers, body });
      },
    };
    handler({ url }, res);
  });
}

describe('Web extension', () => {
  const timeout = OnvifWebExtension.messageTimeout;
  afterEach(() => (OnvifWebExtension.messageTimeout = timeout));

  it('serves the picture of a camera below the instance, asked from onvif with getSnapshotDataUrl', async () => {
    const { ext, routes, messages } = setup();
    assert.equal(ext.supportsHotReload, true);
    assert.deepEqual(Object.keys(routes), ['/onvif.0']);
    // vis adds a query to load the picture again
    const res = await get(routes['/onvif.0'], '/cam_80?ts=123');
    assert.equal(res.status, 200);
    assert.equal(res.headers['Content-Type'], 'image/jpeg');
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.deepEqual(res.body, JPEG);
    assert.deepEqual(messages, [['onvif.0', 'getSnapshotDataUrl', { id: 'cam_80' }]]);
  });

  it('answers 502 for a camera without a picture and 404 for an unknown one', async () => {
    const { routes } = setup({ answer: '' });
    assert.equal((await get(routes['/onvif.0'], '/cam_80')).status, 502);
    assert.equal((await get(routes['/onvif.0'], '/unknown_80')).status, 404);
  });

  it('refuses other paths without asking onvif', async () => {
    const { routes, messages } = setup();
    assert.equal((await get(routes['/onvif.0'], '/')).status, 404);
    assert.equal((await get(routes['/onvif.0'], '/cam_80/../x')).status, 400);
    assert.equal((await get(routes['/onvif.0'], '/info.connection')).status, 400);
    assert.equal((await get(routes['/onvif.0'], '/%E0%A4%A')).status, 400);
    assert.equal(messages.length, 0);
  });

  it('does not send a message to an onvif instance that is not running', async () => {
    const { routes, messages } = setup({ alive: false });
    const res = await get(routes['/onvif.0'], '/cam_80');
    assert.equal(res.status, 503);
    assert.equal(messages.length, 0);
  });

  it('answers 504 if onvif does not answer, and 503 for the waiting requests when it is unloaded', async () => {
    OnvifWebExtension.messageTimeout = 20;
    const first = setup({ answer: null });
    assert.equal((await get(first.routes['/onvif.0'], '/cam_80')).status, 504);

    OnvifWebExtension.messageTimeout = 60_000;
    const second = setup({ answer: null });
    const waiting = get(second.routes['/onvif.0'], '/cam_80');
    await new Promise(setImmediate);
    await second.ext.unload();
    assert.equal((await waiting).status, 503);
    assert.equal((await get(second.routes['/onvif.0'], '/cam_80')).status, 503);
  });
});
