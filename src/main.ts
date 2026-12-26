/*
 * Created with @iobroker/create-adapter v2.3.0
 */

// The adapter-core module gives you access to the core ioBroker functions
// you need to create an adapter
import * as utils from '@iobroker/adapter-core';
import { request } from 'urllib';
import Json2iob from 'json2iob';
import { Cam, Discovery, type DeviceInformation } from 'onvif';
import { Parser, processors } from 'xml2js';
import { createServer, type Server } from 'node:http';
import type { RemoteInfo } from 'node:dgram';
import type Ffmpeg from 'fluent-ffmpeg';

import { OnvifDeviceManagement } from './lib/deviceManagement';
import type {
    CamProfileData,
    CameraDevice,
    DeviceNative,
    DiscoverMessage,
    GetSnapshotMessage,
    InitDeviceError,
    InitDeviceOptions,
    Login,
    ManualSearchMessage,
    MediaUri,
    OnvifCam,
    OnvifEvent,
    PresetMap,
    ProfileStreamUris,
    PtzAnswer,
    PtzMessage,
    PtzPreset,
    ScopeObject,
    SnapshotRequest,
    UsedResourcesApi,
} from './lib/types';
import {
    errorText,
    generateRange,
    isLoginError,
    maskPassword,
    ptzHomeSupported,
    withLoginHint,
    xmlEscape,
} from './lib/utils';

/**
 * The commands onMessage answers, for the answer of `help`; `write`: the command has an effect beyond returning
 * information. Keep it in sync with onMessage and HELP.
 */
const COMMANDS = [
    { command: 'help', write: false },
    { command: 'snapshot', write: false },
    { command: 'getSnapshot', write: false },
    { command: 'getSnapshotDataUrl', write: false },
    // moves a PTZ camera
    { command: 'ptz', write: true },
    // log in to the found cameras and create their devices
    { command: 'discover', write: true },
    { command: 'manualSearch', write: true },
];

/** The answer of `help`, written for an AI agent (e.g. ioBroker.pi-agent) and for script authors */
const HELP = `ioBroker.onvif: connects ONVIF IP cameras. It finds them (discovery at the start or a manual search), logs
in with the user and password of the settings, creates one device per camera with its infos, stream and snapshot
URLs, writes the events of the camera (motion, tampering ...) into states, takes snapshots and moves PTZ cameras
to presets. An agent can take a snapshot of a camera to look at it, read the events and move a PTZ camera.

Cameras: the devices onvif.0.<id>; <id> = host and port with "_" instead of ".", e.g. 192_168_178_100_80; the name
of the device is manufacturer, model and host:port. Only cameras the adapter could log in to since its start give
snapshots; onvif.0.<id>.connection shows whether a camera answers.

Commands (sendTo onvif.0):
- snapshot "<id>" (the message is the id itself, a string): the current picture of the camera as a Node.js Buffer
  of the JPEG, which arrives as {type: "Buffer", data: [bytes 0-255]} (in a script: Buffer.from(result.data)).
  From the snapshot URL of the camera, or with ffmpeg from the RTSP stream if it has none or "high resolution" is
  set (up to 15 s). No answer at all for an unknown id, a camera that is not connected or when it gives no picture.
- getSnapshot {id, base64?: boolean}: the same as {img: {rawImage: <Buffer as above>}}; with base64: true as
  {img: {base64: "<the JPEG as base64>"}} instead (smaller and easier to use, e.g. as data:image/jpeg;base64,...).
- getSnapshotDataUrl {id}: the picture as "data:image/jpeg;base64,...", or "" if there is none; always answers.
- ptz {id, action, ...}: pan, tilt and zoom of a PTZ camera (one that has onvif.0.<id>.remote.ptzLeft); answers
  {result} or {error}. action "presets": the list [{token, name}] as result, and home: false if the camera has no
  home position; "preset" {preset: "<token>"}: moves it to that preset; "home": to its home position;
  "move" {x, y, zoom, time}: moves it with these speeds (-1..1; x > 0 right, y > 0 up, zoom > 0 in) until time
  (ms, default 1000, at most 10000) is over or "stop" comes; "stop"; "setPreset" {name}: saves the position as a
  new preset.
- help: this text and the list of commands with their write flag.
- discover {user, password, credentialId?}, manualSearch {startIp, endIp, port, user, password, credentialId?}:
  for the settings, not for agents (they log in to the cameras they find and create their devices).

States (onvif.0.<id>.*):
- events.<topic>: the events of the camera as it sends them, e.g. events.RuleEngine/CellMotionDetector/Motion
  (true while there is motion), events.VideoSource/MotionAlarm; a state appears when the event came once.
  events.<topic>_<name>: further values, e.g. events.VideoSource/MotionAlarm_Source (the token of the video source).
- connection: the camera answers.
- infos.*: device information, profiles, presets (infos.presets), stream URIs (infos.streamUris.<profile>.
  snapshotUrl.uri / live_stream_tcp.uri), read at the start or with remote.Refresh.
- remote.gotoPreset (string: the token of a preset, e.g. "1" or "001"; infos.presets.<name> holds the tokens):
  moves a PTZ camera to that preset.
  remote.gotoHomePosition (true): moves it to its home position. remote.Refresh (true): reads the infos again.
  Only PTZ cameras: remote.ptzLeft, ptzRight, ptzUp, ptzDown, ptzZoomIn, ptzZoomOut (true): one step (speed
  remote.ptzSpeed 0.05-1, duration remote.ptzStep in ms); remote.ptzStop; remote.ptzSetPreset (a name): saves the
  position as a new preset.
  remote.snapshot (true): takes a snapshot into onvif.0.<id>.snapshot as "data:image/jpg;base64,...".

How to talk to the user:
- Name a camera by the name of its device (or the room it is in), not by its ID; if the user's words fit several
  cameras or none, ask which one.
- Look at a snapshot and say what it shows: people, vehicles, animals, an open door or gate, packages, light and
  weather; say when it is too dark or blurred to tell. Get a new one for a question about now.
- Pictures of cameras are private: do not send them to other people (messenger, e-mail) or to another adapter
  unless the user asked for exactly that.
- Moving a PTZ camera (ptz, gotoPreset, gotoHomePosition, ptzLeft ...): only on the user's request; say where it
  points afterwards (take a snapshot).`;

// Watchdog timings. A healthy but idle camera keeps a PullMessages request open for up
// to ~60s (the onvif library uses an 80s reply timeout), so the silent backstop must
// stay above that to avoid rebuilding a working connection. The error-stale threshold
// is much shorter but only applies to a dead loop (see below), not to a camera whose
// errors the onvif library retries on its own.
const CAM_CHECK_INTERVAL_MS = 30 * 1000;
const CAM_STALE_MS = 100 * 1000;
const CAM_ERROR_STALE_MS = 20 * 1000;
// The onvif library retries a lost event loop with a 10ms-growing backoff, so it emits
// dozens of identical eventsError within seconds while a camera reboots. Log the first
// one immediately, then at most one per this window.
const CAM_ERROR_LOG_THROTTLE_MS = 30 * 1000;
// Error codes the onvif library retries by itself (events.js retryErrorCodes). A camera
// that keeps producing these (e.g. "socket hang up" = ECONNRESET) is normal reconnect
// churn the library recovers from, not a dead loop. Only errors NOT in this list mean the
// pull loop stopped for good (unplugged/rebooted) and the watchdog has to rebuild.
const RETRY_ERROR_CODES = ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH'];
// A camera that refused the login is left alone this long, doubled after every new refusal up to the maximum. Every
// request is one more wrong login: Reolink locks itself after a few, and a try every 30 s keeps it locked for good.
const LOGIN_RETRY_MS = 5 * 60 * 1000;
const LOGIN_RETRY_MAX_MS = 60 * 60 * 1000;

// A move of a PTZ camera stops by itself after this time, unless it is renewed (the live view does that while a
// button is held): a lost "stop" does not drive the camera to its end stop.
const PTZ_MOVE_MS = 1000;
const PTZ_MAX_MOVE_MS = 10 * 1000;
/** the steps of the states remote.ptzLeft ...: the direction, multiplied by remote.ptzSpeed */
const PTZ_STEPS: Record<string, { x?: number; y?: number; zoom?: number }> = {
    ptzLeft: { x: -1 },
    ptzRight: { x: 1 },
    ptzUp: { y: 1 },
    ptzDown: { y: -1 },
    ptzZoomIn: { zoom: 1 },
    ptzZoomOut: { zoom: -1 },
};

/**
 * A speed of a PTZ move: -1..1 with 2 decimals, 0 for anything else.
 *
 * @param value the speed as given
 */
function ptzSpeed(value: unknown): number {
    const speed = Number(value);
    if (!Number.isFinite(speed)) {
        return 0;
    }
    return Math.round(Math.min(1, Math.max(-1, speed)) * 100) / 100;
}

/**
 * The start of the body of an HTTP answer, for the log: an error page of a camera can be long.
 *
 * @param data the body
 */
function responseText(data: unknown): string {
    const text = Buffer.isBuffer(data) ? data.toString() : typeof data === 'string' ? data : '';
    const short = text.replace(/\s+/g, ' ').trim();
    return short.length > 200 ? `${short.substring(0, 200)}...` : short;
}

/**
 * The presets as list, from the answer of `getPresets()` (by name).
 *
 * @param presets the presets by name
 */
function presetList(presets: PresetMap | undefined): PtzPreset[] {
    const list: PtzPreset[] = [];
    for (const [name, preset] of Object.entries(presets || {})) {
        const token = preset?.$?.token;
        if (token !== undefined && token !== null) {
            list.push({ token: String(token), name: preset?.name || name || String(token) });
        }
    }
    return list;
}

/** fetchCameraInfos stops at the first refused login */
class LoginRejectedError extends Error {}

/**
 * In fetchCameraInfos, the first thing in the catch of a request: a refused login ends it, every further request
 * would be one more wrong login.
 *
 * @param error the error of the request
 */
function stopOnLoginError(error: unknown): void {
    if (isLoginError(error)) {
        throw new LoginRejectedError(errorText(error));
    }
}

/** The expected shape of a WS-Discovery reply as xml2js parses it (namespaces stripped, text in `payload`) */
interface XmlText {
    payload?: string;
}
interface DiscoveryReply {
    Envelope: {
        Body: {
            ProbeMatches: {
                ProbeMatch: {
                    EndpointReference?: { Address?: XmlText[] }[];
                    XAddrs?: XmlText[];
                    Types?: XmlText[];
                    Scopes?: XmlText[];
                }[];
            }[];
        }[];
    };
}

/**
 * Calls a callback based method of the onvif library and returns its data as a promise, like util.promisify:
 * rejects with the error, resolves with the first value after it.
 */
function onvifRequest<T = unknown>(
    call: (callback: (err: unknown, data?: T, xml?: unknown) => void) => void,
): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        // like promisify: reject with whatever the library passes as error (Discovery.probe passes an array)
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        call((err, data, xml) => (err ? reject(withLoginHint(err, xml)) : resolve(data as T)));
    });
}

export class Onvif extends utils.Adapter {
    /** the cameras connected since the start, by device id: user and password usable (decrypted) */
    public deviceNatives: Record<string, DeviceNative> = {};
    /** the last PTZ button of the device manager per camera: when it came, to tell a held one from a click */
    private ptzButtons = new Map<string, { command: string; at: number }>();
    private readonly snapshotRequests = new WeakMap<DeviceNative, SnapshotRequest>();
    /** cameras that refused the login, by device id: not contacted again before `until` */
    private readonly loginBlocked = new Map<string, { failures: number; until: number }>();
    /** cameras whose infos were read since the start: one connected only later reads them then */
    private readonly infosRead = new Set<string>();
    /** event states written since the start: the type of each is checked anew with its first event */
    private readonly eventsSeen = new Set<string>();
    /** the running PTZ moves by device id: the speeds, and the timer that stops the camera */
    private readonly ptzMoves = new Map<string, { key: string; timer: ioBroker.Timeout | undefined }>();
    /** the connected cameras by hostname (and by IP after a reconnect) */
    private devices: Record<string, OnvifCam> = {};
    /** names of the cameras the discovery of the message `discover` added */
    private discoveredDevices: string[] = [];
    private readonly json2iob: Json2iob;
    private checkRunning = false;
    private unloaded = false;
    private readonly noSnapshotLogged = new Set<string>();
    private ignoredIps: Set<string> | undefined;
    private watchdogInterval: ioBroker.Interval | undefined;
    private server: Server | undefined;
    /** fluent-ffmpeg, loaded on the first snapshot that needs it */
    private ffmpeg: typeof Ffmpeg | undefined;
    /** the credentials in use: a change of one restarts the instance */
    private readonly watchedCredentials = new Set<string>();
    /** the cameras in the device manager of admin (also a tab of the settings) */
    private readonly deviceManagement: OnvifDeviceManagement;

    public constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({
            ...options,
            name: 'onvif',
        });
        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('unload', this.onUnload.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.json2iob = new Json2iob(this);
        this.deviceManagement = new OnvifDeviceManagement(this);
    }

    /**
     * Is called when databases are connected and adapter received configuration.
     */
    private async onReady(): Promise<void> {
        if (await this.migrateSettingsPassword()) {
            // updateConfig restarts the instance
            return;
        }
        if (this.config.credentialId) {
            const login = await this.resolveLogin({
                user: this.config.user,
                password: this.config.pass,
                credentialId: this.config.credentialId,
            });
            this.config.user = login.user || '';
            this.config.pass = login.password || '';
        }
        await this.cleanOldVersion();

        this.ignoredIps = new Set(
            (this.config.ignoreIps || '')
                .split(/[,;\s]+/)
                .map(s => s.trim())
                .filter(Boolean),
        );
        if (this.ignoredIps.size) {
            this.log.info(`Ignoring cameras with IPs: ${[...this.ignoredIps].join(', ')}`);
        }

        this.subscribeStates('*');

        const adapterDevices = await this.getDevicesAsync();
        for (const device of adapterDevices) {
            const native = await this.readDeviceNative(device);
            this.log.info(`Found Adapter Device: ${device._id} ${device.common.name as string}`);
            this.log.debug(`Device: ${JSON.stringify({ ...device, native: this.storedNative(native) })}`);
            if (!native.ip) {
                this.log.error(
                    `Device ${device.common.name as string} has no ip address, please delete device and rediscover the camera`,
                );
                native.ip = native.hostname;
            }
            if (this.isIgnored(native.ip) || this.isIgnored(native.hostname)) {
                this.log.info(`Skip device ${native.ip} because it is in the ignore list`);
                await this.setDisconnected(native.id);
                continue;
            }
            if (native.undecryptable && !native.password) {
                // known to the device manager, where a new password can be entered; not contacted before
                this.deviceNatives[native.id] = native;
                await this.setDisconnected(native.id);
                continue;
            }
            const camObj = await this.initDevice({
                ip: native.ip,
                port: native.port,
                username: native.user,
                password: native.password,
                credentialId: native.credentialId,
            })
                .then(cam => {
                    this.log.info(`Device successful initialized: ${cam.hostname}:${cam.port}`);
                    return cam;
                })
                .catch((error: InitDeviceError) => {
                    const err = (error?.err || error) as NodeJS.ErrnoException;
                    const code = err?.code || '';
                    const networkErrors = ['EHOSTUNREACH', 'ECONNREFUSED', 'ETIMEDOUT', 'ENETUNREACH'];

                    if (isLoginError(err)) {
                        this.loginRejected(native.id, native.user, !!native.password, err);
                    } else if (networkErrors.includes(code)) {
                        this.log.warn(`Device ${native.ip}:${native.port} is unreachable (${code})`);
                    } else {
                        this.log.error(`Error initializing device ${native.ip}:${native.port}: ${String(err)}`);
                        this.log.debug(`Data: ${String(error?.data)} XML: ${error?.xml}`);
                        this.log.debug(err?.stack || String(err));
                    }
                    return null;
                });
            let cameraNative: DeviceNative | undefined;
            if (camObj) {
                this.devices[camObj.hostname] = camObj;
                await this.setObjectNotExistsAsync(`${native.id}.events`, {
                    type: 'channel',
                    common: {
                        name: 'Camera Events',
                    },
                    native: {},
                });
                // the infos first: a refused login ends there, before the event loop tries once more
                cameraNative = await this.fetchCameraInfos(camObj, { address: native.ip });
                if (cameraNative) {
                    this.deviceNatives[native.id] = cameraNative;
                    await this.attachCamEvents({ native }, camObj);
                } else {
                    this.loginRejected(native.id, native.user, !!native.password, camObj.loginError);
                }
            }
            if (!cameraNative && this.loginBlocked.has(native.id)) {
                // the watchdog tries again after the wait, the device manager can change the login before
                this.deviceNatives[native.id] = native;
                await this.setDisconnected(native.id);
            }
        }

        this.log.info('Start onvif discovery');
        await this.discovery();
        this.log.info('Finished onvif discovery');
        if (this.config.activateServer) {
            this.log.info('Starting snapshot server');
            await this.startServer();
        }
        // Watchdog: the onvif event pull loop dies silently on errors that are not in its
        // retry list (e.g. "Network timeout", HTTP 5xx, SOAP faults) which happen while a
        // camera reboots. It never restarts itself, so we monitor activity and rebuild the
        // connection when a camera goes quiet.
        this.watchdogInterval = this.setInterval(() => {
            void this.checkCameras();
        }, CAM_CHECK_INTERVAL_MS);
        this.log.debug('Camera watchdog started');
    }

    /**
     * Check if the IP or hostname of a camera is in the ignore list from the settings.
     */
    private isIgnored(ip: string | undefined): boolean {
        return !!ip && !!this.ignoredIps && this.ignoredIps.has(ip);
    }

    /**
     * 1.x kept the password of the settings as plain text in `password`. It is stored encrypted in `pass` now
     * (encryptedNative): move it there once. A new attribute, because a plain text value of an encrypted one cannot
     * be told from an encrypted one with every system secret.
     *
     * @returns true if the settings were changed: updateConfig restarts the instance
     */
    private async migrateSettingsPassword(): Promise<boolean> {
        const legacy = this.config.password;
        if (!legacy) {
            return false;
        }
        // a password entered in the new settings before the first start wins
        this.log.info('Moving the password of the settings into the encrypted storage. The instance restarts.');
        await this.updateConfig(this.config.pass ? { password: '' } : { pass: legacy, password: '' });
        return true;
    }

    /**
     * User and password of a camera or of the discovery: with a credential its login and password, or its key as
     * the password and the user as it is. If the credential cannot be read, the user and the password as they are.
     *
     * @param login user, password and optional credential ID
     */
    public async resolveLogin(login: Login): Promise<Login> {
        const id = login.credentialId;
        if (!id) {
            return login;
        }
        try {
            this.watchCredentials(id);
            const credentials = await utils.Credentials.getCredentials(this, id);
            const values = credentials.values;
            if (utils.Credentials.getCredentialForm(values) === 'key') {
                return { ...login, password: String(values.key ?? '') };
            }
            return { ...login, user: String(values.login ?? ''), password: String(values.password ?? '') };
        } catch (e) {
            this.log.error(`Cannot use the credentials "${id}": ${(e as Error).message}`);
            return login;
        }
    }

    /**
     * Restart the instance when a credential in use changes, so every camera logs in with the new values.
     *
     * @param id credential ID
     */
    private watchCredentials(id: string): void {
        if (this.watchedCredentials.has(id)) {
            return;
        }
        this.watchedCredentials.add(id);
        utils.Credentials.subscribeCredentials(this, id, () => {
            this.log.info(`Credentials "${id}" were changed. Restarting...`);
            this.restart();
        }).catch((e: Error) => this.log.warn(`Cannot watch the credentials "${id}": ${e.message}`));
    }

    /**
     * The native of a camera device as the runtime uses it: the password decrypted, or user and password read from
     * the credential. 1.x stored the password as plain text and in the stream URLs: that is encrypted and removed
     * here, once.
     *
     * @param device the device object
     */
    public async readDeviceNative(device: ioBroker.Object): Promise<DeviceNative> {
        const stored = device.native as DeviceNative;
        // the id in the native is the one of the object without the namespace
        const native: DeviceNative = { ...stored, id: stored.id || device._id.substring(this.namespace.length + 1) };
        delete native.encrypted;
        if (stored.encrypted) {
            try {
                native.password = stored.password ? this.decrypt(stored.password) : '';
            } catch (e) {
                // e.g. the objects were moved to a system with another secret. The stored value is kept: one day
                // it may be readable again, and a camera is not contacted with a wrong password
                this.log.error(
                    `Cannot decrypt the password of the camera ${native.id}: ${(e as Error).message}. Enter it again in the tab "Cameras" of the instance settings`,
                );
                native.password = '';
                native.undecryptable = stored.password;
            }
        } else {
            // 1.x put user and password in front of the host: `rtsp://user:password@`
            const prefix = `rtsp://${stored.user}:${stored.password}@`;
            for (const key of ['majorStreamUrl', 'minorStreamUrl'] as const) {
                const url = native[key];
                if (url && url.startsWith(prefix)) {
                    native[key] = `rtsp://${url.substring(prefix.length)}`;
                }
            }
            await this.extendObject(native.id, { native: this.storedNative(native) });
            this.log.info(`Encrypted the password of the camera ${native.id}`);
        }
        const login = await this.resolveLogin(native);
        native.user = login.user;
        native.password = login.password;
        return native;
    }

    /**
     * The native as it is written to the object: the password encrypted, or empty if a credential gives it.
     *
     * @param native the native the runtime uses
     */
    public storedNative(native: DeviceNative): DeviceNative {
        const { undecryptable, ...rest } = native;
        let password = '';
        if (!native.credentialId) {
            // a password that could not be decrypted stays as it is until a new one is entered
            password = native.password ? this.encrypt(native.password) : undecryptable || '';
        }
        return {
            ...rest,
            password,
            credentialId: native.credentialId || '',
            encrypted: true,
        };
    }

    /**
     * The camera refused user and password, or it is locked because of too many wrong logins: no new try before the
     * wait is over (5 minutes, doubled after every refusal up to an hour).
     *
     * @param deviceId device id
     * @param user the user that was refused
     * @param hasPassword whether a password was sent
     * @param error what the camera answered
     */
    private loginRejected(deviceId: string, user: string | undefined, hasPassword: boolean, error: unknown): void {
        const now = Date.now();
        const blocked = this.loginBlocked.get(deviceId);
        if (blocked && now < blocked.until) {
            // the same refusal once more (event loop and infos at the same time): already waiting
            return;
        }
        const failures = (blocked?.failures || 0) + 1;
        const wait = Math.min(LOGIN_RETRY_MS * 2 ** (failures - 1), LOGIN_RETRY_MAX_MS);
        this.loginBlocked.set(deviceId, { failures, until: now + wait });
        const reason = errorText(error);
        this.log.warn(
            `The camera ${deviceId} refuses the login with user "${user || ''}" ${hasPassword ? 'and its password' : 'and no password'}${reason ? ` (${reason})` : ''}. Next try in ${Math.round(wait / 60000)} minutes; set user and password of the camera in the tab "Cameras" of the instance settings`,
        );
        void this.setDisconnected(deviceId);
    }

    /**
     * The camera refused the login, and the wait before the next try is not over.
     *
     * @param deviceId device id
     */
    private isLoginBlocked(deviceId: string): boolean {
        const blocked = this.loginBlocked.get(deviceId);
        return !!blocked && Date.now() < blocked.until;
    }

    /**
     * Pan, tilt and zoom of a camera: the message `ptz`, the states remote.ptz* and remote.gotoPreset, and the
     * controls of the live view.
     *
     * @param message what to do, see PtzMessage
     */
    public async ptz(message: PtzMessage): Promise<PtzAnswer> {
        const id = message && typeof message === 'object' ? message.id : '';
        const cam = id ? this.ptzCam(id) : undefined;
        if (!cam) {
            return { error: `The camera ${id} is not connected` };
        }
        if (this.isLoginBlocked(id)) {
            return { error: `The camera ${id} refuses the login` };
        }
        try {
            switch (message.action) {
                case 'move':
                    return await this.ptzMove(id, cam, message);
                case 'stop':
                    this.clearPtzMove(id);
                    await onvifRequest(callback => cam.stop({}, callback));
                    return { result: 'stopped' };
                case 'preset': {
                    const preset =
                        message.preset === undefined || message.preset === null ? '' : String(message.preset);
                    if (!preset) {
                        return { error: 'No preset given' };
                    }
                    this.clearPtzMove(id);
                    await onvifRequest(callback => cam.gotoPreset({ preset: xmlEscape(preset) }, callback));
                    return { result: `Moving to the preset ${preset}` };
                }
                case 'home':
                    if (this.deviceNatives[id]?.ptzHome === false) {
                        return { error: 'The camera has no home position' };
                    }
                    this.clearPtzMove(id);
                    await onvifRequest(callback => cam.gotoHomePosition({}, callback));
                    return { result: 'Moving to the home position' };
                case 'setPreset': {
                    const name = typeof message.name === 'string' ? message.name.trim() : '';
                    if (!name) {
                        return { error: 'No name given' };
                    }
                    await onvifRequest(callback => cam.setPreset({ presetName: xmlEscape(name) }, callback));
                    await this.readPresets(id, cam);
                    return { result: `Saved the preset ${name}` };
                }
                case 'presets':
                    return {
                        result: await this.readPresets(id, cam),
                        home: this.deviceNatives[id]?.ptzHome !== false,
                    };
                default:
                    return { error: `Unknown action ${String((message as { action?: unknown }).action)}` };
            }
        } catch (e) {
            if (isLoginError(e)) {
                this.loginRejected(id, cam.username, !!cam.password, e);
            }
            return { error: errorText(e) || 'The camera did not accept it' };
        }
    }

    /**
     * A PTZ button or the presets of the device manager. `true` moves one step (remote.ptzStep at remote.ptzSpeed),
     * like the states remote.ptzLeft ...; a held button sends it again every 400 ms, and then each one lasts a
     * second, so the move goes on smoothly and stops by itself when the page is closed. `false`: let go, stop.
     *
     * @param id device id
     * @param command the name of the state remote.* that does the same: ptzLeft ..., gotoHomePosition, gotoPreset
     * @param value true or false; for gotoPreset the token of the preset
     */
    public async ptzButton(id: string, command: string, value: ioBroker.StateValue): Promise<PtzAnswer> {
        if (value === false) {
            this.ptzButtons.delete(id);
            return this.ptz({ id, action: 'stop' });
        }
        const message = await this.ptzMessageOfState(id, command, value);
        if (!message) {
            return { error: `Unknown PTZ command ${command}` };
        }
        if (message.action === 'move') {
            const last = this.ptzButtons.get(id);
            const now = Date.now();
            if (last?.command === command && now - last.at < PTZ_MOVE_MS) {
                message.time = PTZ_MOVE_MS;
            }
            this.ptzButtons.set(id, { command, at: now });
        }
        return this.ptz(message);
    }

    /**
     * The connected camera of a device id.
     *
     * @param id device id
     */
    private ptzCam(id: string): OnvifCam | undefined {
        const native = this.deviceNatives[id];
        return native ? this.devices[native.ip] || this.devices[native.hostname] : undefined;
    }

    /**
     * Start a continuous move, or make the running one with the same speeds longer. It stops by itself when the time
     * is over.
     *
     * @param id device id
     * @param cam the camera
     * @param message the speeds and the time
     */
    private async ptzMove(id: string, cam: OnvifCam, message: PtzMessage): Promise<PtzAnswer> {
        const x = ptzSpeed(message.x);
        const y = ptzSpeed(message.y);
        const zoom = ptzSpeed(message.zoom);
        if (!x && !y && !zoom) {
            this.clearPtzMove(id);
            await onvifRequest(callback => cam.stop({}, callback));
            return { result: 'stopped' };
        }
        const time = Math.min(PTZ_MAX_MOVE_MS, Math.max(100, Number(message.time) || PTZ_MOVE_MS));
        const key = `${x}|${y}|${zoom}`;
        const running = this.ptzMoves.get(id);
        if (running) {
            this.clearTimeout(running.timer);
        }
        const move: { key: string; timer: ioBroker.Timeout | undefined } = { key, timer: undefined };
        move.timer = this.setTimeout(() => {
            if (this.ptzMoves.get(id) === move) {
                this.ptzMoves.delete(id);
                cam.stop({}, (err: unknown) => {
                    if (err) {
                        this.log.warn(`Cannot stop the camera ${id}: ${errorText(err)}`);
                    }
                });
            }
        }, time);
        this.ptzMoves.set(id, move);
        if (running?.key === key) {
            // the same move again (a held button): only longer
            return { result: 'moving' };
        }
        try {
            // some cameras refuse pan, tilt and zoom in one request: only what moves
            await onvifRequest(callback =>
                cam.continuousMove({ x, y, zoom, onlySendPanTilt: !zoom, onlySendZoom: !x && !y }, callback),
            );
        } catch (e) {
            if (this.ptzMoves.get(id) === move) {
                this.clearPtzMove(id);
            }
            throw e;
        }
        return { result: 'moving' };
    }

    /**
     * Forget the running move of a camera, without stopping it.
     *
     * @param id device id
     */
    private clearPtzMove(id: string): void {
        const running = this.ptzMoves.get(id);
        if (running) {
            this.clearTimeout(running.timer);
            this.ptzMoves.delete(id);
        }
    }

    /**
     * What a write to a state remote.* does with PTZ, or undefined if it has nothing to do with it.
     *
     * @param id device id
     * @param command the name of the state
     * @param value the value written
     */
    private async ptzMessageOfState(
        id: string,
        command: string,
        value: ioBroker.StateValue,
    ): Promise<PtzMessage | undefined> {
        const step = PTZ_STEPS[command];
        if (step) {
            const speed = await this.ptzSetting(id, 'ptzSpeed', 0.5, 0.05, 1);
            const time = await this.ptzSetting(id, 'ptzStep', 500, 100, 5000);
            return {
                id,
                action: 'move',
                x: (step.x || 0) * speed,
                y: (step.y || 0) * speed,
                zoom: (step.zoom || 0) * speed,
                time,
            };
        }
        switch (command) {
            case 'ptzStop':
                return { id, action: 'stop' };
            case 'gotoPreset':
                return { id, action: 'preset', preset: value === null ? '' : String(value) };
            case 'gotoHomePosition':
                return { id, action: 'home' };
            case 'ptzSetPreset':
                return { id, action: 'setPreset', name: value === null ? '' : String(value) };
            default:
                return undefined;
        }
    }

    /**
     * A setting of the PTZ steps from its state, within its range.
     *
     * @param id device id
     * @param name ptzSpeed or ptzStep
     * @param def the value without a state
     * @param min smallest value
     * @param max biggest value
     */
    private async ptzSetting(id: string, name: string, def: number, min: number, max: number): Promise<number> {
        const state = await this.getStateAsync(`${id}.remote.${name}`);
        const value = Number(state?.val);
        return Number.isFinite(value) && value > 0 ? Math.min(max, Math.max(min, value)) : def;
    }

    /**
     * Read the presets of the camera again: into infos.presets and the list of remote.gotoPreset.
     *
     * @param id device id
     * @param cam the camera
     */
    private async readPresets(id: string, cam: OnvifCam): Promise<PtzPreset[]> {
        const presets = await onvifRequest<PresetMap>(callback => cam.getPresets({}, callback));
        void this.json2iob.parse(`${id}.infos.presets`, presets, {
            forceIndex: true,
            channelName: 'Presets of active source',
        });
        await this.setPresetStates(id, presets);
        return presetList(presets);
    }

    /**
     * The presets as the values to choose from of remote.gotoPreset (token: name).
     *
     * @param id device id
     * @param presets the presets by name
     */
    private async setPresetStates(id: string, presets: PresetMap | undefined): Promise<void> {
        const list = presetList(presets);
        if (!list.length) {
            return;
        }
        const states: Record<string, string> = {};
        for (const preset of list) {
            states[preset.token] = preset.name;
        }
        const obj = await this.getObjectAsync(`${id}.remote.gotoPreset`);
        if (obj?.type === 'state' && JSON.stringify(obj.common.states) !== JSON.stringify(states)) {
            // replaced, not merged: a deleted preset disappears
            obj.common.states = states;
            await this.setObject(obj._id.substring(this.namespace.length + 1), obj);
        }
    }

    /**
     * Set the state `connection` of a camera to false, if the camera has one.
     *
     * @param deviceId device id
     */
    private async setDisconnected(deviceId: string): Promise<void> {
        if (await this.getObjectAsync(`${deviceId}.connection`)) {
            await this.setState(`${deviceId}.connection`, false, true);
        }
    }

    /**
     * The stream URL with user and password, as ffmpeg needs it. The natives keep the URL without them.
     *
     * @param url RTSP URL of the camera
     * @param native the native with user and password
     */
    private streamUrlWithLogin(url: string, native: DeviceNative): string {
        if (!native.user || !url.startsWith('rtsp://') || /^rtsp:\/\/[^/]*@/.test(url)) {
            return url;
        }
        return url.replace('rtsp://', `rtsp://${native.user}:${native.password || ''}@`);
    }

    /**
     * Create the connection state of a camera if it does not exist yet.
     *
     * @param id device id
     */
    private async ensureConnectionObject(id: string): Promise<void> {
        await this.setObjectNotExistsAsync(`${id}.connection`, {
            type: 'state',
            common: {
                name: 'Connection to camera',
                type: 'boolean',
                role: 'indicator.connected',
                def: true,
                write: false,
                read: true,
            },
            native: {},
        });
    }

    /**
     * Attach event and error listeners to a camera. Attaching the first 'event' listener
     * bootstraps the onvif pull-point subscription loop.
     *
     * @param device object with a `native.id` property
     * @param cam onvif Cam instance
     */
    private async attachCamEvents(device: CameraDevice, cam: OnvifCam): Promise<void> {
        cam.lastActivity = Date.now();
        cam.lastError = 0;
        cam.lastErrorLog = 0;
        cam.lastErrorRetryable = false;
        cam.connected = true;
        // Create the connection object before any listener can write to it
        await this.ensureConnectionObject(device.native.id);
        void this.setState(`${device.native.id}.connection`, true, true);
        cam.on('event', this.processEvent.bind(this, device));
        // Any successful response proves the loop is alive again and restores the connection state
        // after a non-retryable outage. lastActivity itself is updated in initDevice's rawResponse.
        // A SOAP fault ("The device is locked ...") is a response too, but no success.
        cam.on('rawResponse', (_xml: string, statusCode?: number) => {
            if (statusCode && statusCode >= 400) {
                return;
            }
            // the event loop needs the login: an answer confirms it
            this.loginBlocked.delete(device.native.id);
            if (!cam.connected) {
                cam.connected = true;
                void this.setState(`${device.native.id}.connection`, true, true);
            }
        });
        cam.on('eventsError', (error: NodeJS.ErrnoException) => {
            const message = error && error.message ? error.message : String(error);
            const now = Date.now();
            cam.lastError = now;
            cam.lastErrorRetryable = !!(error && RETRY_ERROR_CODES.includes(error.code as string));
            // Throttle the flood the library's ~10ms retry backoff produces. Retryable errors
            // ("socket hang up" etc.) are normal churn the library recovers from, so keep them out
            // of the warn log; a non-retryable error means the loop is dead and belongs in warn.
            if (isLoginError(error)) {
                // the loop has stopped (not retryable); without the listener a late answer does not restart it
                cam.removeAllListeners('event');
                this.loginRejected(device.native.id, cam.username, !!cam.password, error);
            } else if (now - (cam.lastErrorLog as number) > CAM_ERROR_LOG_THROTTLE_MS) {
                if (cam.lastErrorRetryable) {
                    this.log.debug(`Event churn for ${device.native.id}: ${message}`);
                } else {
                    this.log.warn(`Event error for ${device.native.id}: ${message}`);
                }
                cam.lastErrorLog = now;
            }
            // Only a non-retryable error takes the connection down. Retryable churn keeps the state,
            // the library reconnects on its own and rawResponse confirms it.
            if (!cam.lastErrorRetryable) {
                cam.connected = false;
                void this.setState(`${device.native.id}.connection`, false, true);
            }
        });
    }

    /**
     * Check all cameras for recent ONVIF activity and rebuild the connection of any that
     * went silent longer than CAM_STALE_MS. Guarded against overlapping runs: a slow
     * reconnect must not let the next interval tick rebuild the same camera in parallel.
     */
    private async checkCameras(): Promise<void> {
        if (this.checkRunning) {
            this.log.debug('Watchdog still running, skipping this tick');
            return;
        }
        this.checkRunning = true;
        try {
            for (const deviceId in this.deviceNatives) {
                if (this.unloaded) {
                    return;
                }
                const camNative = this.deviceNatives[deviceId];
                if (camNative.undecryptable && !camNative.password) {
                    // waits for a new password in the device manager
                    continue;
                }
                const blocked = this.loginBlocked.get(deviceId);
                if (blocked) {
                    if (Date.now() < blocked.until) {
                        this.log.debug(
                            `Camera ${deviceId} refused the login, next try in ${Math.round((blocked.until - Date.now()) / 1000)}s`,
                        );
                    } else {
                        this.log.info(`Trying the login of the camera ${deviceId} again`);
                        await this.rebuildCamera(deviceId);
                    }
                    continue;
                }
                const cam = this.devices[camNative.ip] || this.devices[camNative.hostname];
                const lastActivity = cam && cam.lastActivity ? cam.lastActivity : 0;
                const lastError = cam && cam.lastError ? cam.lastError : 0;
                const inactiveMs = Date.now() - lastActivity;
                // inError: the most recent thing on the loop was a failure, not a response.
                const inError = lastError > lastActivity;
                // A dead loop is one the onvif library will NOT retry itself: a non-retryable error
                // (unplugged/rebooted camera). Rebuilding a retryable-error camera ("socket hang up"
                // churn) only fights the library's own retry and thrashes the subscription, so we
                // leave those alone. stalledNoError catches a loop that went silent without any error.
                const deadLoop = cam && inError && !cam.lastErrorRetryable;
                const stalledNoError = cam && !inError && inactiveMs > CAM_STALE_MS;
                if (!cam || (deadLoop && inactiveMs > CAM_ERROR_STALE_MS) || stalledNoError) {
                    this.log.warn(
                        `No ONVIF activity from ${deviceId} for ${Math.round(inactiveMs / 1000)}s, reconnecting`,
                    );
                    await this.rebuildCamera(deviceId);
                } else {
                    this.log.debug(`Camera ${deviceId} last activity ${Math.round(inactiveMs / 1000)}s ago`);
                }
            }
        } finally {
            this.checkRunning = false;
        }
    }

    /**
     * Recreate the onvif Cam instance for a device. This re-runs connect and creates a
     * fresh pull-point subscription, recovering an event loop that stopped after a reboot.
     */
    private async rebuildCamera(deviceId: string): Promise<boolean> {
        const camNative = this.deviceNatives[deviceId];
        if (!camNative || this.isIgnored(camNative.ip) || (camNative.undecryptable && !camNative.password)) {
            return false;
        }
        const oldCam = this.devices[camNative.ip] || this.devices[camNative.hostname];
        if (oldCam) {
            // Removing the 'event' listeners lets the old pull loop stop itself.
            oldCam.removeAllListeners('event');
            oldCam.removeAllListeners('eventsError');
        }
        const newCam = await this.initDevice({
            ip: camNative.ip,
            port: camNative.port,
            username: camNative.user,
            password: camNative.password,
            credentialId: camNative.credentialId,
        }).catch((error: InitDeviceError) => {
            if (isLoginError(error.err)) {
                this.loginRejected(deviceId, camNative.user, !!camNative.password, error.err);
            } else {
                this.log.warn(`Reconnect to ${deviceId} failed: ${String(error.err)}`);
            }
            return null;
        });
        // Adapter may have been unloaded while initDevice was awaiting. Do not resurrect it.
        if (this.unloaded) {
            if (newCam) {
                newCam.removeAllListeners();
            }
            return false;
        }
        if (!newCam) {
            void this.setState(`${deviceId}.connection`, false, true);
            return false;
        }
        // Drop any stale alias still pointing at the old Cam (hostname differing from ip).
        if (oldCam && oldCam.hostname && oldCam.hostname !== newCam.hostname) {
            delete this.devices[oldCam.hostname];
        }
        this.devices[newCam.hostname] = newCam;
        this.devices[camNative.ip] = newCam;
        if (!this.infosRead.has(deviceId)) {
            // connected for the first time since the start: it refused the login or did not answer then
            const native = await this.fetchCameraInfos(newCam, { address: camNative.ip });
            if (!native) {
                this.loginRejected(deviceId, newCam.username, !!newCam.password, newCam.loginError);
                return false;
            }
            this.deviceNatives[deviceId] = native;
        }
        await this.attachCamEvents({ native: camNative }, newCam);
        void this.setState(`${deviceId}.connection`, true, true);
        this.log.info(`Reconnected to ${deviceId}`);
        return true;
    }

    /**
     * The used resources registry of the host (js-controller 8), or undefined with an older controller.
     */
    private usedResources(): UsedResourcesApi | undefined {
        // the feature is not in the SupportedFeature type of @iobroker/types 7 yet
        return this.supportsFeature?.('CONTROLLER_USED_RESOURCES' as ioBroker.SupportedFeature)
            ? (this as unknown as UsedResourcesApi)
            : undefined;
    }

    private async startServer(): Promise<void> {
        // older settings saved the port as text. 0 is a port the OS picks: not a static one for the registry
        const port = Number(this.config.serverPort);
        // empty: all addresses, like before the setting existed
        const bind = (this.config.serverBind || '').trim() || undefined;
        const resource = bind ? { port, bind } : { port };
        const registry = Number.isInteger(port) && port > 0 && port < 65536 ? this.usedResources() : undefined;
        if (registry) {
            // only a better message than EADDRINUSE: the registry knows what instances declare, not the OS
            try {
                const held = await registry.checkUsedResource('tcpPort', resource);
                if (held.length) {
                    this.log.warn(
                        `Port ${port} of the snapshot server is already used by ${held.map(entry => entry.instance).join(', ')}`,
                    );
                }
            } catch (e) {
                this.log.debug(`Cannot check whether port ${port} is used: ${(e as Error).message}`);
            }
        }
        this.server = createServer(async (req, res) => {
            try {
                const camId = (req.url as string).split('/')[1].split('?')[0];
                const native = this.deviceNatives[camId];
                if (native) {
                    const image = await this.getSnapshot(camId);
                    if (image != null) {
                        res.writeHead(200, { 'Content-Type': 'image/jpg' });
                        res.write(image);
                        res.end();
                    } else {
                        res.writeHead(500);
                        res.end();
                    }
                } else {
                    res.writeHead(404);
                    res.write('No camera found');
                    res.end();
                }
            } catch (error) {
                this.log.error(error);
                res.writeHead(500);
                res.end();
                this.log.error(error.stack);
            }
        });
        // a used port (EADDRINUSE) comes as an 'error' event, not as an exception of listen():
        // without a listener it would crash the adapter
        this.server.on('error', error => {
            this.log.error(
                `Error starting server: ${error} check port: ${this.config.serverPort} is not used by other application`,
            );
        });
        // js-controller 8: list the port in the used resources registry of the host once it is really open, so a
        // new instance of another adapter does not pick it. The host drops it at the next start of this instance
        // and marks it as not blocked when the instance stops.
        this.server.on('listening', () => {
            registry
                ?.registerUsedResource('tcpPort', resource)
                .catch((e: Error) => this.log.warn(`Cannot register port ${port} as used: ${e.message}`));
        });
        try {
            // older settings saved the port as text: listen() takes a numeric string as a port, too
            if (bind) {
                this.server.listen(this.config.serverPort as number, bind);
            } else {
                this.server.listen(this.config.serverPort as number);
            }
        } catch (error) {
            this.log.error(
                `Error starting server: ${error} check port: ${this.config.serverPort} is not used by other application`,
            );
        }
    }

    private async processEvent(device: CameraDevice, event: OnvifEvent): Promise<void> {
        this.log.debug(`Received event: ${JSON.stringify(event)}`);
        if (!event.topic || !event.topic._) {
            this.log.warn(`Event without topic: ${JSON.stringify(event)}`);
            // this.sendSentry(event);
            return;
        }
        let id = event.topic._.split(':')[1];
        id = id.replace(/\./g, '_');

        if (!event.message) {
            this.log.warn(`Event without message: ${JSON.stringify(event)}`);
            // this.sendSentry(event);
            return;
        }
        if (event.message.message.source && event.message.message.source.simpleItem) {
            if (Array.isArray(event.message.message.source.simpleItem)) {
                for (const item of event.message.message.source.simpleItem) {
                    let sourceName = item.$.Name;
                    sourceName = sourceName.replace(/\./g, '_');
                    let sourceValue = item.$.Value;
                    if (typeof sourceValue === 'object') {
                        sourceValue = JSON.stringify(sourceValue);
                    }
                    await this.setEventState(device, `${id}_${sourceName}`, sourceName, sourceValue);
                }
            } else {
                let sourceName = event.message.message.source.simpleItem.$.Name;
                let sourceValue = event.message.message.source.simpleItem.$.Value;
                sourceName = sourceName.replace(/\./g, '_');
                if (typeof sourceValue === 'object') {
                    sourceValue = JSON.stringify(sourceValue);
                }
                // a single value of the data gets the state of the topic: the source must not overwrite it
                const data = event.message.message.data;
                const taken = data?.simpleItem ? !Array.isArray(data.simpleItem) : !!data?.elementItem;
                await this.setEventState(device, taken ? `${id}_${sourceName}` : id, sourceName, sourceValue);
            }
        }
        if (event.message.message.data && event.message.message.data.simpleItem) {
            if (Array.isArray(event.message.message.data.simpleItem)) {
                for (const item of event.message.message.data.simpleItem) {
                    let sourceName = item.$.Name;
                    sourceName = sourceName.replace(/\./g, '_');
                    let sourceValue = item.$.Value;
                    if (typeof sourceValue === 'object') {
                        sourceValue = JSON.stringify(sourceValue);
                    }
                    await this.setEventState(device, `${id}_${sourceName}`, sourceName, sourceValue);
                }
            } else {
                let value = event.message.message.data.simpleItem.$.Value;
                let name = event.message.message.data.simpleItem.$.Name;
                name = name.replace(/\./g, '_');
                if (typeof value === 'object') {
                    value = JSON.stringify(value);
                }
                await this.setEventState(device, id, name, value);
            }
        } else if (event.message.message.data && event.message.message.data.elementItem) {
            const dataName = 'elementItem';
            const dataValue = JSON.stringify(event.message.message.data.elementItem);
            await this.setEventState(device, id, dataName, dataValue);
        } else {
            this.log.warn(`Event without event.message.message.data.simpleItem.$: ${JSON.stringify(event)}`);
            // this.sendSentry(event);
            return;
        }
    }

    /**
     * Writes a value of an event. The object is only written if it is new or its type changes: not with every event.
     *
     * @param device the camera
     * @param id the state below `events`
     * @param name the name of the value in the event
     * @param value the value from the XML of the camera: string, number or boolean
     */
    private async setEventState(device: CameraDevice, id: string, name: string, value: unknown): Promise<void> {
        const stateId = `${device.native.id}.events.${id}`;
        const valueType = typeof value as ioBroker.CommonType;
        const stored = await this.getObjectAsync(stateId);
        const storedType = (stored?.common as ioBroker.StateCommon | undefined)?.type;
        // up to 2.1.0 the source and the value shared a state, which made it "mixed": the first event corrects it
        const first = !this.eventsSeen.has(stateId);
        this.eventsSeen.add(stateId);
        const type = !storedType || storedType === valueType || (first && storedType === 'mixed') ? valueType : 'mixed';

        if (!stored) {
            await this.extendObject(stateId, {
                type: 'state',
                common: {
                    name,
                    type,
                    role: 'state',
                    read: true,
                    write: false,
                },
                native: {},
            });
        } else if (storedType !== type) {
            await this.extendObject(stateId, { common: { type } });
        }
        await this.setState(stateId, value as ioBroker.StateValue, true);
    }

    private sendSentry(event: unknown): void {
        if (this.supportsFeature?.('PLUGINS')) {
            const sentryInstance = this.getPluginInstance('sentry');
            if (sentryInstance) {
                const Sentry = sentryInstance.getSentryObject();
                Sentry &&
                    Sentry.captureMessage('Wrong Event', { extra: { message: JSON.stringify(event) }, level: 'info' });
            }
        }
    }

    private async discovery(): Promise<void> {
        Discovery.on('device', (cam: Cam | object, rinfo: RemoteInfo, xml: string) => {
            // Function will be called as soon as the NVT responses
            const port = (cam as Cam).port;

            // Parsing of Discovery responses taken from my ONVIF-Audit project, part of the 2018 ONVIF Open Source Challenge
            // Filter out xml name spaces
            xml = xml.replace(/xmlns([^=]*?)=(".*?")/g, '');

            const parser = new Parser({
                attrkey: 'attr',
                charkey: 'payload', // this ensures the payload is called .payload regardless of whether the XML Tags have Attributes or not
                explicitCharkey: true,
                tagNameProcessors: [processors.stripPrefix], // strip namespace eg tt:Data -> Data
            });
            parser.parseString(xml, async (err: Error | null, result: DiscoveryReply) => {
                if (err) {
                    return;
                }
                const scopeObject: ScopeObject = { name: '', hardware: '' };
                let xaddrs;
                let urn;

                try {
                    const probeMatch = result.Envelope.Body[0].ProbeMatches[0].ProbeMatch[0];

                    urn = probeMatch.EndpointReference?.[0]?.Address?.[0]?.payload || '';
                    xaddrs = probeMatch.XAddrs?.[0]?.payload || '';

                    const types = probeMatch.Types?.[0]?.payload || '';
                    const scopesPayload = probeMatch.Scopes?.[0]?.payload || '';

                    const isOnvifDevice =
                        /NetworkVideoTransmitter/i.test(types) || /onvif/i.test(xaddrs) || /onvif/i.test(scopesPayload);

                    if (!isOnvifDevice) {
                        this.log.debug(
                            `Skip non-ONVIF WS-Discovery device ${rinfo.address}: types=${types} xaddrs=${xaddrs}`,
                        );
                        return;
                    }

                    const scopes = scopesPayload ? scopesPayload.split(' ') : [];

                    try {
                        for (const scope of scopes) {
                            const scopeArray = scope.split('/');
                            const key = scopeArray[3];

                            const value = decodeURIComponent(scopeArray[4]);
                            if (scopeArray.length <= 5) {
                                const existing = scopeObject[key];
                                if (existing) {
                                    if (Array.isArray(existing)) {
                                        existing.push(value);
                                        continue;
                                    }
                                    // Kept from the JS version: the array starts with the key, not with the first value
                                    const array = [key];
                                    array.push(value);
                                    scopeObject[key] = array;
                                } else {
                                    scopeObject[key] = value;
                                }
                            } else {
                                const valueFinal = decodeURIComponent(scopeArray[5]);
                                if (scopeObject[key]) {
                                    // throws (and logs "Error parsing scopes") if the key already holds a string
                                    (scopeObject[key] as Record<string, string>)[value] = valueFinal;
                                } else {
                                    const subScopes: Record<string, string> = {};
                                    scopeObject[key] = subScopes;
                                    subScopes[value] = valueFinal;
                                }
                            }
                        }
                    } catch (error) {
                        this.log.error(`Error parsing scopes: ${error}`);
                        this.log.error(error.stack);
                    }
                } catch (error) {
                    this.log.debug(`Skip malformed discovery reply from ${rinfo.address}: ${error}`);
                    this.log.debug(xml);
                    return;
                }
                this.log.info(
                    `Discovery Reply from ${rinfo.address} (${scopeObject.name as string}) (${scopeObject.hardware as string}) (${xaddrs}) (${urn})`,
                );
                if (this.isIgnored(rinfo.address)) {
                    this.log.info(`Skip device ${rinfo.address} because it is in the ignore list`);
                    return;
                }
                if (this.devices[rinfo.address]) {
                    this.log.info(
                        `Skip device ${rinfo.address} because it is already configured via iobroker object. Delete the device under objects for reconfigure.`,
                    );
                    return;
                }

                this.log.info(
                    `Try to login to ${rinfo.address}:${port} with ${this.config.user}:${maskPassword(this.config.pass)}`,
                );
                await this.initDevice({
                    ip: rinfo.address,
                    port,
                    username: this.config.user,
                    password: this.config.pass,
                    credentialId: this.config.credentialId || undefined,
                })
                    .then(async newCam => {
                        this.log.info(`Device successful initialized: ${newCam.hostname}:${newCam.port}`);
                        const native = await this.addConnectedCamera(newCam, rinfo.address);
                        this.discoveredDevices.push(native.name);
                    })
                    .catch((error: InitDeviceError | Error) => {
                        // initDevice rejects with { err, data, xml }, addConnectedCamera with an Error
                        const failure = 'err' in error ? error : { err: error };
                        this.log.error(
                            `Failed to login to ${rinfo.address}:${port} with ${this.config.user}:${maskPassword(this.config.pass)}`,
                        );
                        this.log.error(`Error ${String(failure.err)}`);
                        this.log.debug(`${failure.err?.stack}`);
                        if ('data' in failure) {
                            this.log.info(`Data: ${JSON.stringify(failure.data)} xml: ${failure.xml}`);
                        }
                    });
            });
        });
        Discovery.on('error', (err: Error | string, xml?: string) => {
            // The ONVIF library had problems parsing some XML
            this.log.error(`Discovery error ${String(err)}`);
            this.log.error(String(xml));
            this.log.error(String((err as Error).stack));
        });
        await onvifRequest(callback => Discovery.probe(callback)).catch(err => {
            this.log.error(`Error during discovery: ${err}`);
        });
    }

    /**
     * Create (or update) the device of a camera the adapter just logged in to and watch its events.
     *
     * @param cam the connected camera
     * @param address the IP the camera answered from or was searched with
     */
    private async addConnectedCamera(cam: OnvifCam, address: string): Promise<DeviceNative> {
        const native = await this.fetchCameraInfos(cam, { address });
        if (!native) {
            // not created: a camera without a working login would only collect wrong logins
            throw new Error(`The camera refuses the login: ${cam.loginError}`);
        }
        this.deviceNatives[native.id] = native;
        this.devices[cam.hostname] = cam;
        await this.attachCamEvents({ native }, cam);
        return native;
    }

    /**
     * Read everything from the camera and write it into its device (created if new).
     *
     * @param cam the connected camera
     * @param rinfo where it answered from
     * @param rinfo.address its IP address
     * @returns its native, or undefined if the camera refused the login: then nothing is written, and
     *     `cam.loginError` says why
     */
    private async fetchCameraInfos(cam: OnvifCam, rinfo: { address: string }): Promise<DeviceNative | undefined> {
        if (cam.loginError) {
            return undefined;
        }
        try {
            const native = await this.readCameraInfos(cam, rinfo);
            this.infosRead.add(native.id);
            this.loginBlocked.delete(native.id);
            return native;
        } catch (e) {
            if (e instanceof LoginRejectedError) {
                cam.loginError = e.message;
                return undefined;
            }
            throw e;
        }
    }

    private async readCameraInfos(cam: OnvifCam, rinfo: { address: string }): Promise<DeviceNative> {
        this.log.debug(`Fetch camera infos for ${cam.hostname}:${cam.port}`);
        const timeDate = await onvifRequest<Date>(callback => cam.getSystemDateAndTime(callback)).catch(e => {
            stopOnLoginError(e);
            this.log.error('Failed to get SystemDateAndTime');
            this.log.error(e);
        });
        const deviceInformation = await onvifRequest<DeviceInformation>(callback =>
            cam.getDeviceInformation(callback),
        ).catch(e => {
            stopOnLoginError(e);
            this.log.error('Failed to get DeviceInformation');
            this.log.error(e);
        });
        const deviceProfiles = await onvifRequest<CamProfileData[]>(callback => cam.getProfiles(callback)).catch(e => {
            stopOnLoginError(e);
            this.log.error('Failed to get Profiles');
            this.log.error(e);
        });
        const deviceCapabilities = await onvifRequest(callback => cam.getCapabilities(callback)).catch(e => {
            stopOnLoginError(e);
            this.log.error('Failed to get Capabilities');
            this.log.error(e);
        });
        const deviceServices = await onvifRequest(callback => cam.getServices(true, callback)).catch(e => {
            stopOnLoginError(e);
            this.log.error('Failed to get Services');
            this.log.error(e);
        });
        const deviceServicesCapabilities = await onvifRequest(callback => cam.getServiceCapabilities(callback)).catch(
            e => {
                stopOnLoginError(e);
                this.log.error('Failed to get ServiceCapabilities');
                this.log.error(e);
            },
        );
        const scopes = await onvifRequest(callback => cam.getScopes(callback)).catch(e => {
            stopOnLoginError(e);
            this.log.error('Failed to get Scopes');
            this.log.error(e);
        });
        const videoSources = await onvifRequest(callback => cam.getVideoSources(callback)).catch(e => {
            stopOnLoginError(e);
            this.log.error('Failed to get VideoSources');
            this.log.error(e);
        });
        const status = await onvifRequest(callback => cam.getStatus(callback)).catch(e => {
            stopOnLoginError(e);
            this.log.debug(`No status found for ${cam.hostname}:${cam.port} ${e}`);
        });
        const presets = await onvifRequest(callback => cam.getPresets(callback)).catch(e => {
            stopOnLoginError(e);
            this.log.debug(`No presets found for ${cam.hostname}:${cam.port} ${e}`);
        });
        // whether it has a home position: Reolink, e.g., refuses GotoHomePosition with a bare SOAP fault
        const ptzNodes =
            cam.uri?.ptz || cam.uri?.PTZ
                ? await onvifRequest(callback => cam.getNodes(callback)).catch(e => {
                      stopOnLoginError(e);
                      this.log.debug(`No PTZ nodes found for ${cam.hostname}:${cam.port} ${e}`);
                  })
                : undefined;
        let snapshotUrl = '';
        let minorStreamUrl = '';
        let majorStreamUrl = '';
        const streamUris: Record<string, ProfileStreamUris> = {};
        if (deviceProfiles && deviceProfiles.length > 0) {
            //find image urls for each profile
            for (const profile of deviceProfiles) {
                //replace dots and quotes in profile name
                profile.name = profile.name.replace(/\./g, '_').replace(/"/g, '');
                streamUris[profile.name] = {};
                streamUris[profile.name].snapshotUrl = await onvifRequest<MediaUri>(callback =>
                    // Kept from the JS version: the library reads `profileToken`, so it ignores `ProfileToken`
                    // and every profile gets the snapshot URL of the active source.
                    cam.getSnapshotUri({ ProfileToken: profile.$.token } as { profileToken?: string }, callback),
                ).catch(e => {
                    stopOnLoginError(e);
                    const camKey = `${cam.hostname}:${cam.port}`;
                    if (this.noSnapshotLogged.has(camKey)) {
                        this.log.debug(`${camKey} ${profile.name} No snapshot url available, using ffmpeg fallback`);
                    } else {
                        this.noSnapshotLogged.add(camKey);
                        this.log.info(`${camKey} No snapshot url available, using ffmpeg fallback`);
                    }
                    this.log.debug(e);
                    return undefined;
                });
                const profileSnapshotUrl = streamUris[profile.name].snapshotUrl;
                if (!snapshotUrl && profileSnapshotUrl) {
                    snapshotUrl = profileSnapshotUrl.uri;
                    if (this.config.overwriteSnapshotPort) {
                        //find generic port in url and replace it
                        try {
                            let urlObject = new URL(snapshotUrl);
                            if (this.config.overwriteUrl) {
                                urlObject = new URL(this.config.overwriteUrl);
                            }
                            urlObject.port = String(cam.port);
                            if (this.config.overwritePort) {
                                urlObject.port = String(this.config.overwritePort);
                            }
                            snapshotUrl = urlObject.toString();
                        } catch (error) {
                            this.log.error(`Failed to parse snapshot url${snapshotUrl}`);
                            this.log.error(error);
                        }
                    }
                }
                streamUris[profile.name].live_stream_tcp = await onvifRequest<MediaUri>(callback =>
                    cam.getStreamUri(
                        { protocol: 'RTSP', stream: 'RTP-Unicast', profileToken: profile.$.token },
                        callback,
                    ),
                ).catch(e => {
                    stopOnLoginError(e);
                    this.log.warn(`${cam.hostname}:${cam.port} No livestream tcp url available: ${e}`);
                    return undefined;
                });
                streamUris[profile.name].live_stream_udp = await onvifRequest<MediaUri>(callback =>
                    cam.getStreamUri(
                        { protocol: 'UDP', stream: 'RTP-Unicast', profileToken: profile.$.token },
                        callback,
                    ),
                ).catch(e => {
                    stopOnLoginError(e);
                    this.log.warn(`${cam.hostname}:${cam.port} No livestream udp url available: ${e}`);
                    return undefined;
                });
                streamUris[profile.name].live_stream_multicast = await onvifRequest<MediaUri>(callback =>
                    cam.getStreamUri(
                        { protocol: 'UDP', stream: 'RTP-Multicast', profileToken: profile.$.token },
                        callback,
                    ),
                ).catch(e => {
                    stopOnLoginError(e);
                    this.log.warn(`${cam.hostname}:${cam.port} No livestream udp multi url available: ${e}`);
                    return undefined;
                });
                streamUris[profile.name].http_stream = await onvifRequest<MediaUri>(callback =>
                    cam.getStreamUri(
                        { protocol: 'HTTP', stream: 'RTP-Unicast', profileToken: profile.$.token },
                        callback,
                    ),
                ).catch(e => {
                    stopOnLoginError(e);
                    this.log.warn(`${cam.hostname}:${cam.port} No livestream http url available: ${e}`);
                    return undefined;
                });
            }
            for (const profile of deviceProfiles) {
                const uris = streamUris[profile.name];
                if (uris.live_stream_tcp) {
                    majorStreamUrl = uris.live_stream_tcp.uri;
                    break;
                }
                if (uris.live_stream_udp) {
                    majorStreamUrl = uris.live_stream_udp.uri;
                    break;
                }
                if (uris.live_stream_multicast) {
                    majorStreamUrl = uris.live_stream_multicast.uri;
                    break;
                }
            }
            //iterate over all profiles from end to beginning
            // Kept from the JS version: reverse() reorders deviceProfiles itself, so infos.deviceProfiles
            // below is written in reverse order. Existing installations have their states in this order.
            for (const profile of deviceProfiles.reverse()) {
                const uris = streamUris[profile.name];
                if (uris.live_stream_tcp) {
                    minorStreamUrl = uris.live_stream_tcp.uri;
                    break;
                }
                if (uris.live_stream_udp) {
                    minorStreamUrl = uris.live_stream_udp.uri;
                    break;
                }
                if (uris.live_stream_multicast) {
                    minorStreamUrl = uris.live_stream_multicast.uri;
                    break;
                }
            }
        } else {
            this.log.warn(`${cam.hostname}:${cam.port} No profiles found to receive snapshot or stream urls`);
        }

        const id = `${cam.hostname}_${cam.port}`.replace(/\./g, '_');
        let name = '';
        if (deviceInformation && deviceInformation.manufacturer) {
            name += `${deviceInformation.manufacturer} `;
        }
        if (deviceInformation && deviceInformation.model) {
            name += `${deviceInformation.model} `;
        }

        name += `${cam.hostname}:${cam.port}`;

        const native: DeviceNative = {
            id: id,
            name: name,
            ip: rinfo.address,
            port: cam.port,
            hostname: cam.hostname,
            user: cam.username,
            password: cam.password,
            credentialId: cam.credentialId,
        };

        if (snapshotUrl) {
            native.snapshotUrl = snapshotUrl;
        }
        // without user and password: fetchSnapshot adds them for ffmpeg
        if (majorStreamUrl) {
            native.majorStreamUrl = majorStreamUrl;
        }
        if (minorStreamUrl) {
            native.minorStreamUrl = minorStreamUrl;
        }
        if (cam.uri?.ptz || cam.uri?.PTZ) {
            native.ptz = true;
            const home = ptzHomeSupported(ptzNodes);
            if (home !== undefined) {
                native.ptzHome = home;
            }
        }
        const storedNative = this.storedNative(native);
        this.log.debug(
            `Creating camera ${id} with native ${JSON.stringify(storedNative)} and rinfo ${JSON.stringify(rinfo)}`,
        );
        await this.extendObject(id, {
            type: 'device',
            common: {
                name: name,
            },
            native: storedNative,
        });
        await this.setObjectNotExistsAsync(`${id}.events`, {
            type: 'channel',
            common: {
                name: 'Camera Events. If empty trigger the event on the camera',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${id}.remote`, {
            type: 'channel',
            common: {
                name: 'Remote Controls',
            },
            native: {},
        });
        await this.setObjectNotExistsAsync(`${id}.infos`, {
            type: 'channel',
            common: {
                name: 'Infos via ONVIF',
            },
            native: {},
        });
        await this.ensureConnectionObject(id);
        await this.setState(`${id}.connection`, true, true);

        const remoteArray: {
            command: string;
            name: string;
            type?: ioBroker.CommonType;
            role?: string;
            def?: ioBroker.StateValue;
            min?: number;
            max?: number;
            unit?: string;
        }[] = [
            { command: 'Refresh', name: 'True = Refresh' },
            { command: 'snapshot', name: 'True = Switch On, False = Switch Off' },
            { command: 'gotoPreset', name: 'PTZ preset (1 or 001)', type: 'string', role: 'text', def: '0' },
            { command: 'gotoHomePosition', name: 'Goto Home Position' },
        ];
        if (native.ptz) {
            remoteArray.push(
                { command: 'ptzLeft', name: 'PTZ: one step to the left' },
                { command: 'ptzRight', name: 'PTZ: one step to the right' },
                { command: 'ptzUp', name: 'PTZ: one step up' },
                { command: 'ptzDown', name: 'PTZ: one step down' },
                { command: 'ptzZoomIn', name: 'PTZ: zoom in one step' },
                { command: 'ptzZoomOut', name: 'PTZ: zoom out one step' },
                { command: 'ptzStop', name: 'PTZ: stop' },
                {
                    command: 'ptzSpeed',
                    name: 'PTZ: speed of a step',
                    type: 'number',
                    role: 'level',
                    def: 0.5,
                    min: 0.05,
                    max: 1,
                },
                {
                    command: 'ptzStep',
                    name: 'PTZ: duration of a step',
                    type: 'number',
                    role: 'level',
                    def: 500,
                    min: 100,
                    max: 5000,
                    unit: 'ms',
                },
                {
                    command: 'ptzSetPreset',
                    name: 'PTZ: save the position as a new preset with this name',
                    type: 'string',
                    role: 'text',
                    def: '',
                },
            );
        }
        remoteArray.forEach(remote => {
            const common: Partial<ioBroker.StateCommon> = {
                name: remote.name || '',
                type: remote.type || 'boolean',
                role: remote.role || 'button',
                def: remote.def != null ? remote.def : false,
                write: true,
                read: true,
            };
            if (remote.min !== undefined) {
                common.min = remote.min;
                common.max = remote.max;
            }
            if (remote.unit) {
                common.unit = remote.unit;
            }
            void this.extendObject(`${id}.remote.${remote.command}`, { type: 'state', common, native: {} });
        });
        // the presets as a list to choose from in admin and vis
        void this.setPresetStates(id, presets as PresetMap | undefined);

        void this.json2iob.parse(`${id}.general`, cam, {
            forceIndex: true,
            removePasswords: true,
            channelName: 'General Information',
        });
        void this.json2iob.parse(`${id}.infos.timeDate`, timeDate, { forceIndex: true, channelName: 'Time Date' });
        void this.json2iob.parse(`${id}.infos.presets`, presets, {
            forceIndex: true,
            channelName: 'Presets of active source',
        });
        void this.json2iob.parse(`${id}.infos.deviceInformation`, deviceInformation, {
            forceIndex: true,
            channelName: 'Device Information',
        });
        void this.json2iob.parse(`${id}.infos.deviceProfiles`, deviceProfiles, {
            forceIndex: true,
            channelName: 'Device Profiles',
        });
        void this.json2iob.parse(`${id}.infos.deviceCapabilities`, deviceCapabilities, {
            forceIndex: true,
            channelName: 'Device Capabilities',
        });
        void this.json2iob.parse(`${id}.infos.deviceServices`, deviceServices, {
            forceIndex: true,
            channelName: 'Device Services',
        });
        void this.json2iob.parse(`${id}.infos.deviceServicesCapabilities`, deviceServicesCapabilities, {
            forceIndex: true,
            channelName: 'Device Services Capabilities',
        });
        void this.json2iob.parse(`${id}.infos.scopes`, scopes, { forceIndex: true, channelName: 'Scopes' });
        void this.json2iob.parse(`${id}.infos.videoSources`, videoSources, {
            forceIndex: true,
            channelName: 'Video Sources',
        });
        void this.json2iob.parse(`${id}.infos.status`, status, { forceIndex: true, channelName: 'Status' });
        void this.json2iob.parse(`${id}.infos.streamUris`, streamUris, {
            forceIndex: true,
            channelName: 'Stream Uris',
        });
        return native;
    }

    private async initDevice(device: InitDeviceOptions): Promise<OnvifCam> {
        return new Promise((resolve, reject) => {
            const cam: OnvifCam = new Cam(
                {
                    hostname: device.ip,
                    username: device.username,
                    password: device.password,
                    // the manual search passes the port as a string; the library takes it as it is
                    port: device.port as number,
                    timeout: 5000,
                },
                function (this: OnvifCam, err: Error | null, data?: unknown, xml?: string) {
                    // connect() connects even if the camera refused GetProfiles and GetVideoSources
                    const failure = withLoginHint(err, xml) || (this.loginError ? new Error(this.loginError) : null);
                    if (failure) {
                        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the callers read err, data and xml
                        reject({ err: failure, data, xml });
                        return;
                    }
                    resolve(this);
                },
            );
            cam.credentialId = device.credentialId;
            cam.on('warning', (message: unknown) => {
                if (isLoginError(message)) {
                    cam.loginError = String(message);
                }
            });
            cam.on('rawResponse', (data: string, statusCode?: number) => {
                // Every successful pull/renew response marks the camera as alive for the watchdog. A SOAP fault
                // ("The device is locked ...") is no sign of a working loop.
                if (statusCode && statusCode >= 400) {
                    this.log.debug(`Raw response ${statusCode}: ${data}`);
                    return;
                }
                cam.lastActivity = Date.now();
                this.log.debug(`Raw response: ${data}`);
            });
            cam.on('rawRequest', (data: string) => {
                this.log.debug(`Raw request: ${data}`);
            });
            cam.on('connect', () => {
                this.log.debug(`Connected to ${cam.hostname}:${cam.port}`);
            });
        });
    }

    /**
     * A picture of the camera as a data URL, '' if there is none (not connected, the camera does not answer).
     *
     * @param id device id
     */
    public async getSnapshotDataUrl(id: string): Promise<string> {
        if (!this.deviceNatives[id]) {
            return '';
        }
        const snapshot = await this.getSnapshot(id).catch((e: Error) => {
            this.log.warn(`Cannot get a snapshot of ${id}: ${e.message}`);
            return undefined;
        });
        return snapshot ? `data:image/jpeg;base64,${Buffer.from(snapshot).toString('base64')}` : '';
    }

    private async getSnapshot(id: string): Promise<Buffer | undefined> {
        const native = this.deviceNatives[id];
        if (!native) {
            this.log.error(`No native found for cam ${id} cannot get snapshot`);
            return;
        }
        if (this.isLoginBlocked(id) || (native.undecryptable && !native.password)) {
            // every request would be one more wrong login (live view, vis and web ask every few seconds)
            this.log.debug(`No snapshot of ${id}: the camera refuses the login`);
            return;
        }
        // Share in-flight work and reuse successful snapshots only within the original
        // 500 ms window. Age starts at request time, not completion, so slow requests
        // do not extend the cache lifetime. Replaced camera configuration gets a new key.
        const cached = this.snapshotRequests.get(native);
        if (cached && cached.useHighRes === this.config.useHighRes) {
            if (cached.pending || Date.now() - cached.startedAt < 500) {
                return cached.promise as Promise<Buffer | undefined>;
            }
        }
        const entry: SnapshotRequest = {
            useHighRes: this.config.useHighRes,
            startedAt: Date.now(),
            pending: true,
            promise: null,
        };
        const promise = Promise.resolve()
            .then(() => this.fetchSnapshot(id, native))
            .then(image => {
                if (!Buffer.isBuffer(image) || image.length === 0) {
                    if (this.snapshotRequests.get(native) === entry) {
                        this.snapshotRequests.delete(native);
                    }
                    return undefined;
                }
                return image;
            })
            .catch(error => {
                if (this.snapshotRequests.get(native) === entry) {
                    this.snapshotRequests.delete(native);
                }
                throw error;
            })
            .finally(() => {
                entry.pending = false;
            });
        entry.promise = promise;
        this.snapshotRequests.set(native, entry);
        return promise;
    }

    private async fetchSnapshot(id: string, native: DeviceNative): Promise<Buffer | null | undefined> {
        if (!native || !native.snapshotUrl || this.config.useHighRes) {
            this.log.debug(`No snapshot url found for ${id} try ffmpeg as fallback`);
            if (!this.ffmpeg) {
                this.ffmpeg = require('fluent-ffmpeg') as typeof Ffmpeg;
                const ffmpegPath = (require('@ffmpeg-installer/ffmpeg') as { path: string }).path;
                const ffprobePath = (require('@ffprobe-installer/ffprobe') as { path: string }).path;
                this.ffmpeg.setFfmpegPath(ffmpegPath);
                this.ffmpeg.setFfprobePath(ffprobePath);
            }
            const ffmpeg = this.ffmpeg;
            return new Promise((resolve, reject) => {
                const streamUrl = this.config.useHighRes
                    ? native.majorStreamUrl
                    : native.minorStreamUrl || native.majorStreamUrl;
                if (!streamUrl) {
                    this.log.error(
                        `No stream url found for ${id} cannot get snapshot. Delete cam under objects and restart adapter`,
                    );
                    resolve(null);
                    return;
                }

                // set below; the handlers that clear it only run after the timer exists
                let timer: ioBroker.Timeout | undefined = undefined;
                const command = ffmpeg(this.streamUrlWithLogin(streamUrl, native))
                    .inputOptions(['-rtsp_transport tcp'])
                    .addOptions(['-f', 'image2', '-vframes', '1'])
                    .on('error', (err: Error) => {
                        this.clearTimeout(timer);
                        this.log.error(`An ffmpeg error occurred: ${err.message}`);
                        if (isLoginError(err)) {
                            // "Server returned 401 Unauthorized (authorization failed)"
                            this.loginRejected(id, native.user, !!native.password, 'RTSP 401 Unauthorized');
                        }
                        reject(err);
                    })
                    .on('end', () => {
                        this.clearTimeout(timer);
                    });

                timer = this.setTimeout(() => {
                    reject(new Error(`Snapshot ffmpeg timeout for ${id}`));
                    command.kill('SIGKILL');
                }, 15000);

                const ffstream = command.pipe();
                const buffers: Buffer[] = [];
                ffstream.on('data', (chunk: Buffer) => {
                    buffers.push(chunk);
                });
                ffstream.on('error', (error: Error) => {
                    this.clearTimeout(timer);
                    reject(error);
                    command.kill('SIGKILL');
                });
                ffstream.on('end', () => {
                    this.clearTimeout(timer);
                    const buffer = Buffer.concat(buffers);
                    resolve(buffer);
                });
            });
        }
        const snapshotUrl = native.snapshotUrl;
        const response = await request(snapshotUrl, {
            method: 'GET',
            auth: `${native.user}:${native.password}`,
            timeout: 7000,
        })
            .then(async response => {
                if (response.status === 401) {
                    this.log.debug('Basic auth failed, trying digest auth');
                    //if basic auth fails try digest auth
                    return await request(snapshotUrl, {
                        method: 'GET',
                        digestAuth: `${native.user}:${native.password}`,
                        timeout: 7000,
                    })
                        .then(response => {
                            if (response.status === 401) {
                                this.loginRejected(id, native.user, !!native.password, 'snapshot URL: 401');
                                return undefined;
                            }
                            if (response.status >= 400) {
                                this.log.error(
                                    `Cannot get the snapshot of ${id} (digest auth): HTTP ${response.status} ${responseText(response.data)}`,
                                );
                                return undefined;
                            }
                            return response.data as Buffer;
                        })
                        .catch(e => {
                            this.log.error(`Cannot get the snapshot of ${id} (digest auth): ${errorText(e) || e}`);
                            return undefined;
                        });
                }
                if (response.status >= 400) {
                    this.log.error(
                        `Cannot get the snapshot of ${id}: HTTP ${response.status} ${responseText(response.data)}`,
                    );
                    return undefined;
                }
                return response.data as Buffer;
            })
            .catch(e => {
                this.log.error(`Cannot get the snapshot of ${id}: ${errorText(e) || e}`);
                return undefined;
            });
        return response;
    }

    private async manualSearch(message: ManualSearchMessage): Promise<string[] | undefined> {
        try {
            const login = await this.resolveLogin({
                user: message.user,
                password: message.password,
                credentialId: message.credentialId,
            });
            const options = { ...message, user: login.user || '', password: login.password || '' };
            const ipRange = generateRange(options.startIp, options.endIp);
            const devices: string[] = [];
            const portArray = options.port.replace(/\s/g, '').split(',');
            for (const ip of ipRange) {
                if (this.isIgnored(ip)) {
                    this.log.info(`Skip device ${ip} because it is in the ignore list`);
                    continue;
                }
                for (const port of portArray) {
                    const deviceName = await this.initDevice({
                        ip: ip,
                        port: port,
                        username: options.user,
                        password: options.password,
                        credentialId: options.credentialId || undefined,
                    })
                        .then(async cam => {
                            this.log.info(
                                `Device successful initialized via manual search: ${cam.hostname}:${cam.port} with IP ${cam.ip}`,
                            );
                            if (!cam.ip) {
                                this.log.info('No IP found, using hostname instead');
                                this.log.debug(JSON.stringify({ ...cam, password: maskPassword(cam.password) }));
                                cam.ip = cam.hostname;
                            }
                            const native = await this.addConnectedCamera(cam, cam.ip);
                            return native.name;
                        })
                        .catch((error: InitDeviceError | Error) => {
                            // initDevice rejects with { err, data, xml }, addConnectedCamera with an Error
                            const failure = 'err' in error ? error : { err: error };
                            this.log.error(
                                `Failed to login to ${ip}:${port} with ${options.user}:${maskPassword(options.password)}`,
                            );
                            this.log.info(`Error ${String(failure.err)}`);
                            this.log.debug(`${failure.err?.stack}`);
                            if ('data' in failure) {
                                this.log.info(`Data: ${JSON.stringify(failure.data)} xml: ${failure.xml}`);
                            }
                            return undefined;
                        });

                    if (deviceName) {
                        devices.push(deviceName);
                    }
                }
            }
            return devices;
        } catch (e) {
            this.log.error(`Error searching for devices: ${e}`);
            return;
        }
    }

    /**
     * Search the cameras with WS-Discovery and log in to the new ones (the replies are handled by the listener that
     * `discovery()` registered at the start).
     *
     * @param login user and password (or credential) for the new cameras; without, those of the settings
     * @returns the names of the added cameras
     */
    public async discoverCameras(login?: Login): Promise<string[]> {
        if (login) {
            const resolved = await this.resolveLogin(login);
            this.config.user = resolved.user || '';
            this.config.pass = resolved.password || '';
            this.config.credentialId = login.credentialId || '';
        }
        this.discoveredDevices = [];
        this.log.info('Starting discovery');
        await onvifRequest(callback => Discovery.probe(callback));
        // the logins of the cameras that answered run in the listener
        await this.sleep(5000);
        this.log.info('Discovery finished');
        this.log.info(
            `Added ${this.discoveredDevices.length} cameras: ${JSON.stringify(this.discoveredDevices, null, 2)}`,
        );
        return this.discoveredDevices;
    }

    /**
     * Log in to a camera at a known address and create its device.
     *
     * @param ip IP or host name of the camera
     * @param port ONVIF port
     * @param login user and password, or a credential
     */
    public async addCamera(ip: string, port: number | string, login: Login): Promise<DeviceNative> {
        const resolved = await this.resolveLogin(login);
        const cam = await this.initDevice({
            ip,
            port,
            username: resolved.user,
            password: resolved.password,
            credentialId: login.credentialId || undefined,
        }).catch((error: InitDeviceError) => {
            throw error?.err instanceof Error ? error.err : new Error(String(error?.err ?? error));
        });
        this.log.info(`Device successful initialized: ${cam.hostname}:${cam.port}`);
        return this.addConnectedCamera(cam, ip);
    }

    /**
     * Change user and password (or the credential) of a camera and connect it again with them.
     *
     * @param id device id
     * @param login the new user and password: an empty password keeps the current one. Or a credential.
     */
    public async changeLogin(id: string, login: Login): Promise<boolean> {
        let native = this.deviceNatives[id];
        if (!native) {
            const obj = await this.getObjectAsync(id);
            if (!obj) {
                throw new Error(`Camera ${id} not found`);
            }
            native = await this.readDeviceNative(obj);
        }
        const changed: DeviceNative = {
            ...native,
            user: login.user || '',
            password: login.credentialId ? '' : login.password || native.password || '',
            credentialId: login.credentialId || undefined,
        };
        if (changed.password || changed.credentialId) {
            delete changed.undecryptable;
        }
        await this.extendObject(id, { native: this.storedNative(changed) });
        const resolved = await this.resolveLogin(changed);
        // a new object: the cached snapshot of the old login is not reused
        this.deviceNatives[id] = { ...changed, user: resolved.user, password: resolved.password };
        this.log.info(`Changed the login of the camera ${id}`);
        // a new login is tried at once, also while the old one waits after a refusal
        this.loginBlocked.delete(id);
        return this.rebuildCamera(id);
    }

    /**
     * Read the infos of a connected camera again (like remote.Refresh).
     *
     * @param id device id
     * @returns false if the camera is not connected
     */
    public async refreshCamera(id: string): Promise<boolean> {
        const native = this.deviceNatives[id];
        const cam = native && (this.devices[native.ip] || this.devices[native.hostname]);
        if (!cam) {
            return false;
        }
        const fetched = await this.fetchCameraInfos(cam, { address: native.ip });
        if (!fetched) {
            this.loginRejected(id, cam.username, !!cam.password, cam.loginError);
            return false;
        }
        this.deviceNatives[id] = fetched;
        return true;
    }

    /**
     * Stop watching a camera and delete its device with all states.
     *
     * @param id device id
     */
    public async removeCamera(id: string): Promise<void> {
        const native = this.deviceNatives[id];
        if (native) {
            for (const key of [native.ip, native.hostname]) {
                const cam = this.devices[key];
                if (cam) {
                    // lets the pull loop of the camera stop itself
                    cam.removeAllListeners('event');
                    cam.removeAllListeners('eventsError');
                    delete this.devices[key];
                }
            }
            delete this.deviceNatives[id];
        }
        await this.delObjectAsync(id, { recursive: true });
        this.log.info(`Deleted the camera ${id}`);
    }

    private async cleanOldVersion(): Promise<true | undefined> {
        const cleanOldVersion = await this.getObjectAsync('oldVersionCleaned');
        if (!cleanOldVersion) {
            this.log.info('Clean old version devices');
            try {
                await this.delObjectAsync('', { recursive: true });
            } catch (error) {
                this.log.error(`Error cleaning old version devices: ${error}`);
                this.log.info('Please update node and js-controller to latest version');
            }
            await this.setObjectNotExistsAsync('oldVersionCleaned', {
                type: 'state',
                common: {
                    name: 'oldVersionCleaned',
                    type: 'boolean',
                    role: 'indicator',
                    write: false,
                    read: true,
                },
                native: {},
            });
            this.log.info('Done with cleaning');
            return true;
        }
    }

    private async sleep(ms: number): Promise<void> {
        return new Promise(resolve => {
            this.setTimeout(() => resolve(), ms);
        });
    }

    /**
     * Is called when adapter shuts down - callback has to be called under any circumstances!
     */
    private onUnload(callback: () => void): void {
        try {
            // Signals any in-flight watchdog/rebuild to abort instead of resurrecting a camera.
            this.unloaded = true;
            if (this.watchdogInterval) {
                this.clearInterval(this.watchdogInterval);
            }
            // a camera that is moving now stops
            for (const id of [...this.ptzMoves.keys()]) {
                const cam = this.ptzCam(id);
                this.clearPtzMove(id);
                if (cam) {
                    cam.stop({}, () => {});
                }
            }
            // Drop the 'event' listeners so the onvif pull loops stop themselves.
            for (const hostname in this.devices) {
                const cam = this.devices[hostname];
                if (cam && cam.removeAllListeners) {
                    cam.removeAllListeners('event');
                    cam.removeAllListeners('eventsError');
                }
            }
            if (this.server) {
                this.server.close();
            }
            callback();
        } catch {
            callback();
        }
    }

    private async onMessage(obj: ioBroker.Message): Promise<void> {
        if (typeof obj === 'object' && obj.command === 'help') {
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, { help: HELP, commands: COMMANDS }, obj.callback);
            }
            return;
        }
        if (typeof obj === 'object' && obj.message) {
            if (obj.command === 'send') {
                // left over from the adapter template: answers nothing
                console.log('send command');
            }
            if (obj.command === 'discover') {
                const message = obj.message as DiscoverMessage;
                this.log.debug(`discover for ${message.user}`);
                let added: string[];
                try {
                    added = await this.discoverCameras({
                        user: message.user,
                        password: message.password,
                        credentialId: message.credentialId,
                    });
                } catch (err) {
                    this.log.error(`Error during discovery: ${err}`);
                    if (obj.callback) {
                        this.sendTo(obj.from, obj.command, { error: `Discovery failed` }, obj.callback);
                    }
                    return;
                }
                if (obj.callback) {
                    this.sendTo(
                        obj.from,
                        obj.command,
                        {
                            result: `Added ${added.length} cameras: ${JSON.stringify(added, null, 2)}. See log for details`,
                        },
                        obj.callback,
                    );
                }
            }
            if (obj.command === 'manualSearch') {
                this.log.debug(`manualSearch for ${JSON.stringify(obj.message)}`);
                this.log.info('Starting manual search');
                const deviceArray = (await this.manualSearch(obj.message as ManualSearchMessage)) || [];
                this.log.info('Manual search finished');
                this.log.info(`Found devices: ${deviceArray.join(',')}`);
                if (obj.callback) {
                    this.sendTo(
                        obj.from,
                        obj.command,
                        { result: `Found ${deviceArray.length} cameras: ${JSON.stringify(deviceArray, null, 2)}` },
                        obj.callback,
                    );
                }
            }
            if (obj.command === 'snapshot') {
                this.log.debug(`snapshot for ${obj.message}`);
                const snapshot = await this.getSnapshot(obj.message as string);
                if (snapshot) {
                    this.sendTo(obj.from, obj.command, snapshot, obj.callback);
                }
            }
            if (obj.command === 'getSnapshotDataUrl') {
                // for the settings and the device manager (imageSendTo, live view): always answers
                const message = obj.message as GetSnapshotMessage;
                const id = typeof obj.message === 'string' ? obj.message : message.id;
                const url = id ? await this.getSnapshotDataUrl(id) : '';
                if (obj.callback) {
                    this.sendTo(obj.from, obj.command, url, obj.callback);
                }
            }
            if (obj.command === 'ptz') {
                // always answers: the live view waits for it
                const answer = await this.ptz(obj.message as PtzMessage);
                if (obj.callback) {
                    this.sendTo(obj.from, obj.command, answer, obj.callback);
                }
            }
            if (obj.command === 'getSnapshot') {
                const message = obj.message as GetSnapshotMessage;
                this.log.debug(`getSnapshot for ${obj.message}`);
                if (!message.id) {
                    this.log.error('No id found for getSnapshot');
                    return;
                }
                const snapshot = await this.getSnapshot(message.id);
                if (snapshot) {
                    // a Buffer arrives as {type: 'Buffer', data: [...]}: base64 on request is easier to use
                    const img = message.base64
                        ? { base64: Buffer.from(snapshot).toString('base64') }
                        : { rawImage: snapshot };
                    this.sendTo(obj.from, obj.command, { img }, obj.callback);
                }
            }
        }
    }

    /**
     * Is called if a subscribed state changes
     */
    private async onStateChange(id: string, state: ioBroker.State | null | undefined): Promise<void> {
        if (state) {
            if (!state.ack) {
                const deviceId = id.split('.')[2];
                const folder = id.split('.')[3];
                if (folder != 'remote') {
                    return;
                }
                const command = id.split('.')[4];
                const deviceObject = await this.getObjectAsync(deviceId);
                if (!deviceObject || !deviceObject.native || !deviceObject.native.ip) {
                    this.log.warn(`No ip found for ${deviceId}`);
                    return;
                }
                const cam = this.devices[deviceObject.native.ip];
                if (command === 'ptzSpeed' || command === 'ptzStep') {
                    // settings of the steps: confirmed within their range
                    const value =
                        command === 'ptzSpeed'
                            ? Math.min(1, Math.max(0.05, Math.abs(ptzSpeed(state.val)) || 0.5))
                            : Math.min(5000, Math.max(100, Math.round(Number(state.val)) || 500));
                    await this.setState(id, value, true);
                    return;
                }
                // the state is remote.Refresh, the README called it remote.refresh: accept both
                if (command && command.toLowerCase() === 'refresh') {
                    if (!cam) {
                        this.log.warn(`No camera found for ${deviceId} with ip ${deviceObject.native.ip}`);
                        return;
                    }
                    void this.fetchCameraInfos(cam, { address: deviceObject.native.ip }).then(native => {
                        if (!native) {
                            this.loginRejected(deviceId, cam.username, !!cam.password, cam.loginError);
                        }
                    });
                    return;
                }
                if (command === 'snapshot') {
                    const snapshot = await this.getSnapshot(deviceId);
                    if (snapshot) {
                        await this.setObjectNotExistsAsync(`${deviceId}.snapshot`, {
                            type: 'state',
                            common: {
                                name: 'Snapshot',
                                type: 'string',
                                role: 'image',
                                read: true,
                                write: false,
                            },
                            native: {},
                        });
                        await this.setState(
                            `${deviceId}.snapshot`,
                            `data:image/jpg;base64,${Buffer.from(snapshot).toString('base64')}`,
                            true,
                        );
                        this.log.info(`Snapshot saved in state ${deviceId}.snapshot`);
                    }
                    return;
                }

                if (!cam) {
                    this.log.warn(`No camera found for ${deviceId} with ip ${deviceObject.native.ip}`);
                    return;
                }
                const ptzMessage = await this.ptzMessageOfState(deviceId, command, state.val);
                if (ptzMessage) {
                    const answer = await this.ptz(ptzMessage);
                    if (answer.error) {
                        this.log.error(
                            `Error while executing command ${command} on device ${deviceId}: ${answer.error}`,
                        );
                    } else {
                        this.log.debug(
                            `Result of command ${command} on device ${deviceId}: ${JSON.stringify(answer.result)}`,
                        );
                    }
                    if (command === 'ptzSetPreset' && !answer.error) {
                        await this.setState(id, state.val, true);
                    }
                    return;
                }
                // any other method of the Cam, called with empty options: no state of this version comes here
                const method = (cam as unknown as Record<string, unknown>)[command];
                if (method) {
                    await onvifRequest(callback =>
                        (method as (options: object, callback: (err: unknown, data?: unknown) => void) => void).call(
                            cam,
                            {},
                            callback,
                        ),
                    )
                        .then(res => {
                            this.log.info(`Result of command ${command} on device ${deviceId}: ${JSON.stringify(res)}`);
                        })
                        .catch(e => {
                            this.log.error(`Error while executing command ${command} on device ${deviceId}: ${e}`);
                        });
                } else {
                    this.log.error(`Command ${command} not found on device ${deviceId}`);
                }
            }
        }
    }
}

if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new Onvif(options);
} else {
    // otherwise start the instance directly
    (() => new Onvif())();
}
