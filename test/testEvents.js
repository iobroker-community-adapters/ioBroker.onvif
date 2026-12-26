'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('mocha');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

// Load the adapter like testSnapshot.js, stubbing the ioBroker runtime and the camera libraries.
// the compiled adapter: run `npm run build` first
const source = fs.readFileSync(path.join(__dirname, '..', 'build', 'main.js'), 'utf8');

/** @param {Record<string, any>} [objects] the objects that exist already */
function setup(objects = {}) {
  /** every written value and object, in order */
  const values = [];
  const written = [];
  class Adapter extends EventEmitter {
    constructor() {
      super();
      this.config = {};
      this.log = { debug() {}, info() {}, warn() {}, error() {} };
    }
    async getObjectAsync(id) {
      return objects[id] ? structuredClone(objects[id]) : null;
    }
    async extendObject(id, obj) {
      written.push(id);
      objects[id] = { ...objects[id], ...obj, common: { ...objects[id]?.common, ...obj.common } };
    }
    async setState(id, val) {
      values.push([id, val]);
    }
  }
  const modules = {
    '@iobroker/adapter-core': { Adapter },
    urllib: {},
    json2iob: class {},
    onvif: {},
    xml2js: {},
    './lib/utils': require('../build/lib/utils'),
    './lib/deviceManagement': { OnvifDeviceManagement: class {} },
    'node:http': require('node:http'),
  };
  const fakeModule = { exports: {} };
  /** @type {any} */
  const context = {
    module: fakeModule,
    exports: fakeModule.exports,
    Buffer,
    require: (name) => {
      assert.ok(Object.hasOwn(modules, name), `Unexpected dependency: ${name}`);
      return modules[name];
    },
  };
  vm.runInNewContext(source, context, { filename: 'build/main.js' });
  const adapter = context.module.exports();
  return { objects, values, written, send: (event) => adapter.processEvent({ native: { id: 'cam' } }, event) };
}

const item = (Name, Value) => ({ $: { Name, Value } });
const event = (topic, sourceItem, data) => ({
  topic: { _: `tns1:${topic}` },
  message: { message: { source: { simpleItem: sourceItem }, data } },
});
const alarm = (value) => event('VideoSource/MotionAlarm', item('Source', '000'), { simpleItem: item('State', value) });
const STATE = 'cam.events.VideoSource/MotionAlarm';

describe('Events', () => {
  it('writes the source and the value into two states', async () => {
    const { objects, values, send } = setup();
    await send(alarm(true));
    assert.deepEqual(values, [
      [`${STATE}_Source`, '000'],
      [STATE, true],
    ]);
    assert.equal(objects[STATE].common.type, 'boolean');
    assert.equal(objects[STATE].common.name, 'State');
    assert.equal(objects[`${STATE}_Source`].common.type, 'string');
  });

  it('writes the objects only with the first event', async () => {
    const { values, written, send } = setup();
    await send(alarm(true));
    await send(alarm(false));
    await send(alarm(true));
    assert.deepEqual(written, [`${STATE}_Source`, STATE]);
    assert.equal(values.length, 6);
  });

  it('corrects the type "mixed" of older versions and keeps the name', async () => {
    const { objects, send } = setup({
      [STATE]: { type: 'state', common: { name: 'My alarm', type: 'mixed', role: 'state' } },
    });
    await send(alarm(false));
    assert.deepEqual(objects[STATE].common, { name: 'My alarm', type: 'boolean', role: 'state' });
  });

  it('has the type "mixed" if the values really differ, without rewriting it with every event', async () => {
    const { objects, written, send } = setup();
    for (const value of [true, 'unknown', false, 'unknown']) {
      await send(alarm(value));
    }
    assert.equal(objects[STATE].common.type, 'mixed');
    assert.equal(written.filter((id) => id === STATE).length, 2);
  });

  it('keeps the states of events with several sources or without a single value', async () => {
    const { values, send } = setup();
    await send(event('A/Motion', [item('Token', '1'), item('Rule', '2')], { simpleItem: item('IsMotion', true) }));
    await send(event('B/Count', item('Source', '3'), { simpleItem: [item('In', 4), item('Out', 5)] }));
    await send(event('C/Object', item('Source', '6'), { elementItem: { a: 1 } }));
    assert.deepEqual(values, [
      ['cam.events.A/Motion_Token', '1'],
      ['cam.events.A/Motion_Rule', '2'],
      ['cam.events.A/Motion', true],
      ['cam.events.B/Count', '3'],
      ['cam.events.B/Count_In', 4],
      ['cam.events.B/Count_Out', 5],
      ['cam.events.C/Object_Source', '6'],
      ['cam.events.C/Object', '{"a":1}'],
    ]);
  });
});
