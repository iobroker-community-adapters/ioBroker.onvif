import type { Cam } from 'onvif';

/**
 * `native` of a camera device `onvif.<i>.<id>`.
 *
 * In the object the password is encrypted with the system secret (`encrypted: true`), or empty if the camera takes
 * user and password from `credentialId`. In `this.deviceNatives` of the adapter it is the usable one: decrypted, or
 * read from the credential.
 */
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
    /** ID of a credential (`system.credentials.<name>`): its login and password (or key) are used for the camera */
    credentialId?: string;
    /** in the object only: `password` is encrypted. 1.x wrote it as plain text, without this flag */
    encrypted?: boolean;
    /**
     * in memory only: the stored password could not be decrypted (another system secret). It is written back as it
     * is until a new password is entered, and the camera is not contacted: every try would be a wrong login.
     */
    undecryptable?: string;
    snapshotUrl?: string;
    /** RTSP URL of the first profile that has one; user and password are added when ffmpeg uses it (1.x stored them in it) */
    majorStreamUrl?: string;
    /** RTSP URL of the last profile that has one, without user and password like `majorStreamUrl` */
    minorStreamUrl?: string;
    /** the camera has a PTZ service: it gets the states remote.ptz* and the controls in the live view */
    ptz?: boolean;
    /** false: its PTZ nodes say it has no home position (GetNodes); the controls offer none then */
    ptzHome?: boolean;
}

/** user and password of a camera, or for the discovery */
export interface Login {
    user?: string;
    password?: string;
    /** ID of a credential (`system.credentials.<name>`) that gives them instead */
    credentialId?: string;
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
    /** the credential user and password were taken from: written into the native instead of the password */
    credentialId?: string;
    /** the camera refused the login while connecting (the library reports it only as "warning") */
    loginError?: string;
}

export interface InitDeviceOptions {
    ip: string;
    port: number | string;
    username?: string;
    password?: string;
    /** the credential username and password were taken from */
    credentialId?: string;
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
    /** a credential instead of user and password */
    credentialId?: string;
}

export interface ManualSearchMessage {
    startIp: string;
    endIp: string;
    /** ports separated by comma */
    port: string;
    user: string;
    password: string;
    /** a credential instead of user and password */
    credentialId?: string;
}

/** the message `ptz`; the states remote.ptz* and the live view use it too */
export interface PtzMessage {
    /** device id */
    id: string;
    /**
     * - move: with the speeds x (pan, > 0 right), y (tilt, > 0 up) and zoom (> 0 in), each -1..1, until `time` is over
     *   or stop comes; the same move again only makes it longer
     * - stop
     * - preset: to the preset with the token `preset`; home: to the home position
     * - setPreset: saves the position as a new preset with the name `name`
     * - presets: the list of the presets
     */
    action: 'move' | 'stop' | 'preset' | 'home' | 'setPreset' | 'presets';
    x?: number;
    y?: number;
    zoom?: number;
    /** ms; default 1000, at most 10000 */
    time?: number;
    preset?: string;
    name?: string;
}

export interface PtzPreset {
    token: string;
    name: string;
}

/** the answer of the message `ptz` */
export interface PtzAnswer {
    result?: string | PtzPreset[];
    error?: string;
    /** with the presets: false if the camera has no home position */
    home?: boolean;
}

/** the presets as `getPresets()` of the library gives them: by name */
export type PresetMap = Record<string, { $?: { token?: string | number }; name?: string } | undefined>;

export interface GetSnapshotMessage {
    id: string;
    base64?: boolean;
}

/** a TCP port in the used resources registry of js-controller 8 */
export interface TcpPortResource {
    port: number;
    bind?: string;
    family?: 4 | 6;
}

/** an entry of the used resources registry of js-controller 8 */
export interface RegisteredResource {
    type: string;
    data: Record<string, string | number | boolean>;
    /** the instance that occupies the resource, e.g. "web.0" */
    instance: string;
    ts: number;
    /** the instance runs and holds the resource (false: it would occupy it when started) */
    isBlocked: boolean;
}

/**
 * The used resources registry of js-controller 8 (`supportsFeature('CONTROLLER_USED_RESOURCES')`, with
 * `common.declareUsedResources: true`): not in `@iobroker/types` 7 yet, so only the part this adapter calls.
 */
export interface UsedResourcesApi {
    registerUsedResource(type: 'tcpPort', data: TcpPortResource): Promise<void>;
    checkUsedResource(type: 'tcpPort', data?: Partial<TcpPortResource>): Promise<RegisteredResource[]>;
}
