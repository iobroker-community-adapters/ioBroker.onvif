import type { Cam } from 'onvif';

/** `native` of a camera device `onvif.<i>.<id>` */
export interface DeviceNative {
    /** host and port with "_" instead of ".", e.g. 192_168_178_100_80 */
    id: string;
    /** manufacturer, model and host:port */
    name: string;
    /** address the camera answered from (discovery) or was searched with (manual search) */
    ip: string;
    port: number | string;
    hostname: string;
    user?: string;
    password?: string;
    snapshotUrl?: string;
    /** RTSP URL of the first profile that has one, with user and password in it */
    majorStreamUrl?: string;
    /** RTSP URL of the last profile that has one, with user and password in it */
    minorStreamUrl?: string;
}

/** what the event handling needs of a device: its native */
export interface CameraDevice {
    native: DeviceNative;
}

/** an onvif Cam with the fields this adapter adds for the watchdog */
export interface OnvifCam extends Cam {
    /** time of the last response of the camera */
    lastActivity?: number;
    /** time of the last error of the event loop */
    lastError?: number;
    /** time the last event error was logged (throttling) */
    lastErrorLog?: number;
    /** the last error is one the onvif library retries by itself */
    lastErrorRetryable?: boolean;
    connected?: boolean;
    /** set by the manual search only (to the hostname) */
    ip?: string;
}

export interface InitDeviceOptions {
    ip: string;
    port: number | string;
    username?: string;
    password?: string;
}

/** the rejection of `initDevice()` */
export interface InitDeviceError {
    err: Error;
    data?: unknown;
    xml?: string;
}

/** a running or finished snapshot request of a camera */
export interface SnapshotRequest {
    useHighRes: boolean;
    /** time of the request, not of its completion */
    startedAt: number;
    pending: boolean;
    promise: Promise<Buffer | undefined> | null;
}

export interface OnvifSimpleItem {
    $: { Name: string; Value: unknown };
}

/** an event as the onvif library emits it */
export interface OnvifEvent {
    topic?: { _?: string };
    message?: {
        message: {
            source?: { simpleItem?: OnvifSimpleItem | OnvifSimpleItem[] };
            data?: { simpleItem?: OnvifSimpleItem | OnvifSimpleItem[]; elementItem?: unknown };
        };
    };
}

/** a media profile as `getProfiles()` returns it */
export interface CamProfileData {
    name: string;
    $: { token: string };
    [key: string]: unknown;
}

export interface MediaUri {
    uri: string;
    [key: string]: unknown;
}

/** the URLs of one profile, written to `infos.streamUris.<profile>` */
export interface ProfileStreamUris {
    snapshotUrl?: MediaUri;
    live_stream_tcp?: MediaUri;
    live_stream_udp?: MediaUri;
    live_stream_multicast?: MediaUri;
    http_stream?: MediaUri;
}

/** the scopes of a discovery reply: `onvif://www.onvif.org/<key>/<value>[/<sub value>]` */
export type ScopeObject = Record<string, string | string[] | Record<string, string>>;

/** a node of the discovery reply as xml2js parses it with `charkey: 'payload'` and `explicitCharkey` */
export interface XmlNode {
    payload?: string;
    [key: string]: XmlNode[] | string | undefined;
}

export interface DiscoverMessage {
    user: string;
    password: string;
}

export interface ManualSearchMessage {
    startIp: string;
    endIp: string;
    /** ports separated by comma */
    port: string;
    user: string;
    password: string;
}

export interface GetSnapshotMessage {
    id: string;
    base64?: boolean;
}
