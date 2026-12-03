'use strict';

/**
 * The web component `<iob-onvif-camera>` (built from src-webcomponents into admin/webcomponents/): its manifest as
 * hosts read it, its module, and what it expects from the adapter - the messages it sends and the states it reads.
 * Its behavior in a browser is not tested here: there is no DOM in these tests.
 */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const admin = path.join(root, 'admin');
const ioPackage = require('../io-package.json');

const LANGUAGES = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
const SETTING_TYPES = [
    'text',
    'password',
    'number',
    'slider',
    'checkbox',
    'color',
    'select',
    'objectId',
    'instance',
    'header',
    'staticText',
    'divider',
];

function readManifest(file) {
    return JSON.parse(fs.readFileSync(path.join(admin, file), 'utf8'));
}

function assertTexts(text, where) {
    assert.strictEqual(typeof text, 'object', `${where} must be a text in all languages`);
    for (const lang of LANGUAGES) {
        assert.ok(text[lang] && typeof text[lang] === 'string', `${where} has no text in "${lang}"`);
    }
}

describe('Web component', () => {
    const files = ioPackage.common.webComponents;
    const mainJs = fs.readFileSync(path.join(root, 'build', 'main.js'), 'utf8');

    it('is listed in io-package.json and its files exist', () => {
        assert.deepStrictEqual(files, ['webcomponents/onvif-camera.json']);
        for (const file of files) {
            const manifest = readManifest(file);
            const folder = path.dirname(path.join(admin, file));
            assert.ok(fs.existsSync(path.join(folder, manifest.module)), `${manifest.module} is missing`);
            assert.ok(fs.existsSync(path.join(folder, manifest.icon)), `${manifest.icon} is missing`);
        }
    });

    it('has a complete manifest', () => {
        const manifest = readManifest(files[0]);
        assert.strictEqual(manifest.manifestVersion, 1);
        assert.strictEqual(manifest.tag, 'iob-onvif-camera');
        assert.match(manifest.tag, /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/);
        assertTexts(manifest.name, 'name');
        assertTexts(manifest.description, 'description');
        assert.ok(manifest.size.width > 0 && manifest.size.height > 0);
        assert.strictEqual(manifest.settings.type, 'panel');
        const items = manifest.settings.items;
        assert.deepStrictEqual(Object.keys(items).sort(), [
            'camera',
            'pollingInterval',
            'pollingIntervalFull',
            'ptz',
            'title',
        ]);
        for (const [name, item] of Object.entries(items)) {
            assert.ok(SETTING_TYPES.includes(item.type), `${name}: type ${item.type} is not allowed`);
            assertTexts(item.label, `${name}.label`);
            if (item.help) {
                assertTexts(item.help, `${name}.help`);
            }
        }
        // the devices of the adapter: onvif.<n>.<device id>
        assert.strictEqual(items.camera.type, 'objectId');
        assert.strictEqual(items.camera.types, 'device');
        assert.strictEqual(items.camera.root, 'onvif');
        assert.strictEqual(items.ptz.default, true);
    });

    it('is one module that defines its tag and imports nothing', () => {
        const manifest = readManifest(files[0]);
        const code = fs.readFileSync(path.join(admin, path.dirname(files[0]), manifest.module), 'utf8');
        assert.ok(code.includes(`\`${manifest.tag}\``) || code.includes(`'${manifest.tag}'`), 'the tag is not defined');
        // a host imports exactly this URL: no chunks, no React, no bare specifiers
        assert.doesNotMatch(code, /(^|[;}\s])import\s*[\w{*'"`]/);
        assert.doesNotMatch(code, /\bimport\s*\(/);
    });

    it('sends only messages that the adapter answers', () => {
        const manifest = readManifest(files[0]);
        const code = fs.readFileSync(path.join(admin, path.dirname(files[0]), manifest.module), 'utf8');
        const onMessage = mainJs.slice(mainJs.indexOf('async onMessage('), mainJs.indexOf('async onStateChange('));
        for (const command of ['getSnapshotDataUrl', 'ptz']) {
            assert.ok(code.includes(`\`${command}\``) || code.includes(`'${command}'`), `${command} is not sent`);
            assert.ok(onMessage.includes(`obj.command === '${command}'`), `the adapter does not answer ${command}`);
        }
        // the actions of the message ptz that it uses
        for (const action of ['move', 'stop', 'home', 'preset', 'presets']) {
            assert.match(code, new RegExp(`action:\`${action}\``), `the action ${action} is not sent`);
            assert.ok(mainJs.includes(`case '${action}':`), `the adapter does not know the action ${action}`);
        }
    });

    it('reads the states that the adapter creates', () => {
        const manifest = readManifest(files[0]);
        const code = fs.readFileSync(path.join(admin, path.dirname(files[0]), manifest.module), 'utf8');
        // only a PTZ camera has it: the controls are shown for such a camera
        assert.ok(code.includes('.remote.ptzLeft'));
        assert.ok(mainJs.includes('ptzLeft'));
        assert.ok(code.includes('.connection'));
        assert.ok(mainJs.includes('.connection`'));
        assert.ok(code.includes('.alive'));
    });
});
