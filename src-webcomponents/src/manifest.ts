/**
 * The manifest of the web component. Read by the build only (`vite.config.ts`), which writes it as
 * `onvif-camera.json` next to the module - a host reads that file for its palette and its settings without loading
 * the module.
 */
import type { WebComponentManifest } from '@iobroker/web-components';

// with the extension: `vite.config.ts` imports this file, and Vite may load its config natively
import { COMPONENT, MIN_INTERVAL, POLLING_INTERVAL, POLLING_INTERVAL_FULL } from './constants.ts';
import { getTexts } from './manifestWords.ts';

export function buildManifest(): WebComponentManifest {
    return {
        $schema: 'https://raw.githubusercontent.com/ioBroker/web-components/main/schemas/manifest.json',
        manifestVersion: 1,
        tag: COMPONENT.tag,
        name: getTexts('name'),
        description: getTexts('description'),
        // relative to this file: /adapter/onvif/onvif.png
        icon: '../onvif.png',
        module: `${COMPONENT.file}.js`,
        // as the native vis-2 widgets are placed: 240 px high, 4:3
        size: { width: 320, height: 240 },
        settings: {
            type: 'panel',
            items: {
                camera: {
                    type: 'objectId',
                    types: 'device',
                    root: 'onvif',
                    label: getTexts('camera'),
                    help: getTexts('cameraHelp'),
                },
                title: { type: 'text', label: getTexts('title'), help: getTexts('titleHelp') },
                ptz: { type: 'checkbox', label: getTexts('ptz'), help: getTexts('ptzHelp'), default: true },
                pollingInterval: {
                    type: 'number',
                    label: getTexts('pollingInterval'),
                    help: getTexts('pollingIntervalHelp'),
                    min: MIN_INTERVAL,
                    max: 600000,
                    step: 100,
                    default: POLLING_INTERVAL,
                },
                pollingIntervalFull: {
                    type: 'number',
                    label: getTexts('pollingIntervalFull'),
                    min: MIN_INTERVAL,
                    max: 600000,
                    step: 100,
                    default: POLLING_INTERVAL_FULL,
                },
            },
        },
    };
}
