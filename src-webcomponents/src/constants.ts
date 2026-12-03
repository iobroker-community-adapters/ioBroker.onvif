/**
 * What the build and the element share: the component, where its files go, the defaults of the settings and the
 * messages of the adapter it sends.
 *
 * Read by `vite.config.ts` too, so the imports of the files it loads carry their extension.
 */
import type { WebComponentSettings } from '@iobroker/web-components';

/** The folder of the module and the manifest in the admin folder; `common.webComponents` names the manifest in it */
export const MODULE_FOLDER = 'webcomponents';

export const COMPONENT = {
    tag: 'iob-onvif-camera',
    /** `admin/webcomponents/onvif-camera.js` and `.json` */
    file: 'onvif-camera',
    entry: './src/camera.ts',
} as const;

/**
 * Ms from the answer to the next picture in the box, and in the dialog. A picture of a 4K camera is about 1 MB: the
 * box asks less often, the dialog is open only for a while
 */
export const POLLING_INTERVAL = 3000;
export const POLLING_INTERVAL_FULL = 300;
export const MIN_INTERVAL = 100;

/**
 * A PTZ move lasts this long on the instance and is renewed while a control is held: when the page is closed or
 * the connection is lost, the camera stops by itself within a second
 */
export const MOVE_TIME = 1000;
export const MOVE_REPEAT = 400;
/** Speed of the moves; the dialog has a slider for it */
export const DEFAULT_SPEED = 0.5;

export interface OnvifCameraSettings extends WebComponentSettings {
    /** The device of the camera, e.g. `onvif.0.192_168_1_10_80`, or a state below it */
    camera?: string;
    /** Shown above the picture */
    title?: string;
    pollingInterval?: number;
    pollingIntervalFull?: number;
    /** PTZ controls on the picture in the box (a PTZ camera only); the dialog has them always */
    ptz?: boolean;
}

/** A camera of the adapter */
export interface CameraRef {
    /** e.g. `onvif.0` */
    instance: string;
    /** the device id, e.g. `192_168_1_10_80` */
    id: string;
}

/**
 * The camera of a setting: the device `onvif.<n>.<id>` or any object below it
 *
 * @param value the setting
 */
export function parseCameraId(value: string | undefined): CameraRef | null {
    const match = /^(onvif\.\d+)\.([^.]+)/.exec(value || '');
    return match ? { instance: match[1], id: match[2] } : null;
}

/** The message `ptz` of the adapter without the id */
export type PtzCommand =
    | { action: 'move'; x: number; y: number; zoom: number; time: number }
    | { action: 'stop' | 'home' | 'presets' }
    | { action: 'preset'; preset: string };

export interface PtzPreset {
    token: string;
    name: string;
}

/** The answer of the message `ptz` */
export interface PtzAnswer {
    result?: string | PtzPreset[];
    error?: string;
    /** with the presets: false if the camera has no home position */
    home?: boolean;
}
