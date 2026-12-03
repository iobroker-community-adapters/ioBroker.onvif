/**
 * Builds the web component `<iob-onvif-camera>` into `admin/webcomponents/`: `onvif-camera.js` (one module file with
 * everything it needs) and its manifest `onvif-camera.json`. Every host - vis-2, devices, Aura, admin - loads them
 * from there as `/adapter/onvif/webcomponents/` (`common.webComponents` of io-package.json).
 *
 * Run with `npm run build:wc` in the root, or here with `npm run build`.
 */
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

/** This folder: the paths of the config are relative to it, wherever the build is started from */
const root = fileURLToPath(new URL('.', import.meta.url));

await build({ root, configFile: `${root}vite.config.ts` });
