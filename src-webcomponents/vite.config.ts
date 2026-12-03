import { checkManifest, getReactImportPath, REACT_SPECIFIERS } from '@iobroker/web-components';
import type { Plugin, UserConfig } from 'vite';

// with the extension: Vite may load its config natively, without a bundler that would add it
import { COMPONENT, MODULE_FOLDER } from './src/constants.ts';
import { buildManifest } from './src/manifest.ts';

/**
 * The web component of the adapter: `vite build` writes `onvif-camera.js` and its manifest `onvif-camera.json` into
 * `admin/webcomponents/`. The module is one file with everything it needs: a host imports exactly one URL.
 */

/** Writes the manifest next to the module, checked like a host checks it */
function manifestFile(): Plugin {
    const fileName = `${COMPONENT.file}.json`;
    return {
        name: 'onvif-web-component-manifest',
        generateBundle() {
            const manifest = buildManifest();
            const problem = checkManifest(manifest);
            if (problem) {
                this.error(`${fileName}: ${problem}`);
            }
            this.emitFile({ type: 'asset', fileName, source: `${JSON.stringify(manifest, null, 4)}\n` });
        },
    };
}

export default (): UserConfig => {
    // The component draws with plain DOM and imports no React. Should it ever do, it takes the React of the host
    // (`lib/esm/react-19.js` beside `adapter/`, relative to the module) instead of bundling a second one
    const reactImport = getReactImportPath(`${MODULE_FOLDER}/${COMPONENT.file}.js`);
    return {
        plugins: [manifestFile()],
        define: {
            'process.env.NODE_ENV': JSON.stringify('production'),
        },
        build: {
            target: 'es2022',
            outDir: `../admin/${MODULE_FOLDER}`,
            // outside of this folder: Vite empties it only when told
            emptyOutDir: true,
            lib: {
                entry: COMPONENT.entry,
                formats: ['es'],
                fileName: (): string => `${COMPONENT.file}.js`,
            },
            rollupOptions: {
                external: [...REACT_SPECIFIERS],
                output: {
                    paths: Object.fromEntries(REACT_SPECIFIERS.map(specifier => [specifier, reactImport])),
                    // one file: a host imports exactly one URL
                    codeSplitting: false,
                    // library mode keeps whitespace for the bundler of a consumer; this module is loaded as it is
                    minify: true,
                },
            },
        },
    };
};
