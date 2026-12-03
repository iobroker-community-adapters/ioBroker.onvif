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

import type {
    CamProfileData,
    CameraDevice,
    DeviceNative,
    DiscoverMessage,
    GetSnapshotMessage,
    InitDeviceError,
    InitDeviceOptions,
    ManualSearchMessage,
    MediaUri,
    OnvifCam,
    OnvifEvent,
    ProfileStreamUris,
    ScopeObject,
    SnapshotRequest,
} from './lib/types';
import { generateRange, maskPassword } from './lib/utils';

/**
 * The commands onMessage answers, for the answer of `help`; `write`: the command has an effect beyond returning
 * information. Keep it in sync with onMessage and HELP.
 */
const COMMANDS = [
    { command: 'help', write: false },
    { command: 'snapshot', write: false },
    { command: 'getSnapshot', write: false },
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
- help: this text and the list of commands with their write flag.
- discover {user, password}, manualSearch {startIp, endIp, port, user, password}: for the settings, not for
  agents (they log in to the cameras they find and create their devices).

States (onvif.0.<id>.*):
- events.<topic>: the events of the camera as it sends them, e.g. events.RuleEngine/CellMotionDetector/Motion
  (true while there is motion), events.VideoSource/MotionAlarm; a state appears when the event came once.
- connection: the camera answers.
- infos.*: device information, profiles, presets (infos.presets), stream URIs (infos.streamUris.<profile>.
  snapshotUrl.uri / live_stream_tcp.uri), read at the start or with remote.Refresh.
- remote.gotoPreset (string: the token of a preset, e.g. "1" or "001"; infos.presets.<name> holds the tokens):
  moves a PTZ camera to that preset.
  remote.gotoHomePosition (true): moves it to its home position. remote.Refresh (true): reads the infos again.
  remote.snapshot (true): takes a snapshot into onvif.0.<id>.snapshot as "data:image/jpg;base64,...".

How to talk to the user:
- Name a camera by the name of its device (or the room it is in), not by its ID; if the user's words fit several
  cameras or none, ask which one.
- Look at a snapshot and say what it shows: people, vehicles, animals, an open door or gate, packages, light and
  weather; say when it is too dark or blurred to tell. Get a new one for a question about now.
- Pictures of cameras are private: do not send them to other people (messenger, e-mail) or to another adapter
  unless the user asked for exactly that.
- Moving a PTZ camera (gotoPreset, gotoHomePosition): only on the user's request; say where it points afterwards.`;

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
function onvifRequest<T = unknown>(call: (callback: (err: unknown, data?: T) => void) => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        // like promisify: reject with whatever the library passes as error (Discovery.probe passes an array)
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        call((err, data) => (err ? reject(err) : resolve(data as T)));
    });
}

class Onvif extends utils.Adapter {
    private deviceNatives: Record<string, DeviceNative> = {};
    private readonly snapshotRequests = new WeakMap<DeviceNative, SnapshotRequest>();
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
    }

    /**
     * Is called when databases are connected and adapter received configuration.
     */
    private async onReady(): Promise<void> {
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
            const native = device.native as DeviceNative;
            this.log.info(`Found Adapter Device: ${device._id} ${device.common.name as string}`);
            this.log.debug(`Device: ${JSON.stringify(device)}`);
            if (!native.ip) {
                this.log.error(
                    `Device ${device.common.name as string} has no ip address, please delete device and rediscover the camera`,
                );
                native.ip = native.hostname;
            }
            if (this.isIgnored(native.ip) || this.isIgnored(native.hostname)) {
                this.log.info(`Skip device ${native.ip} because it is in the ignore list`);
                const connectionObj = await this.getObjectAsync(`${native.id}.connection`);
                if (connectionObj) {
                    await this.setState(`${native.id}.connection`, false, true);
                }
                continue;
            }
            const camObj = await this.initDevice({
                ip: native.ip,
                port: native.port,
                username: native.user,
                password: native.password,
            })
                .then(cam => {
                    this.log.info(`Device successful initialized: ${cam.hostname}:${cam.port}`);
                    return cam;
                })
                .catch((error: InitDeviceError) => {
                    const err = (error?.err || error) as NodeJS.ErrnoException;
                    const code = err?.code || '';
                    const networkErrors = ['EHOSTUNREACH', 'ECONNREFUSED', 'ETIMEDOUT', 'ENETUNREACH'];

                    if (networkErrors.includes(code)) {
                        this.log.warn(`Device ${native.ip}:${native.port} is unreachable (${code})`);
                    } else {
                        this.log.error(`Error initializing device ${native.ip}:${native.port}: ${String(err)}`);
                        this.log.debug(`Data: ${String(error?.data)} XML: ${error?.xml}`);
                        this.log.debug(err?.stack || String(err));
                    }
                    return null;
                });
            if (camObj) {
                this.devices[camObj.hostname] = camObj;
                await this.setObjectNotExistsAsync(`${native.id}.events`, {
                    type: 'channel',
                    common: {
                        name: 'Camera Events',
                    },
                    native: {},
                });
                await this.attachCamEvents({ native }, camObj);

                this.devices[camObj.hostname] = camObj;
                const cameraNative = await this.fetchCameraInfos(camObj, { address: native.ip });
                this.deviceNatives[native.id] = cameraNative;
            }
        }

        this.log.info('Start onvif discovery');
        await this.discovery();
        this.log.info('Finished onvif discovery');
        if (this.config.activateServer) {
            this.log.info('Starting snapshot server');
            this.startServer();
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
        cam.on('rawResponse', () => {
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
            if (now - (cam.lastErrorLog as number) > CAM_ERROR_LOG_THROTTLE_MS) {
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
    private async rebuildCamera(deviceId: string): Promise<void> {
        const camNative = this.deviceNatives[deviceId];
        if (!camNative || this.isIgnored(camNative.ip)) {
            return;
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
        }).catch((error: InitDeviceError) => {
            this.log.warn(`Reconnect to ${deviceId} failed: ${String(error.err)}`);
            return null;
        });
        // Adapter may have been unloaded while initDevice was awaiting. Do not resurrect it.
        if (this.unloaded) {
            if (newCam) {
                newCam.removeAllListeners();
            }
            return;
        }
        if (!newCam) {
            void this.setState(`${deviceId}.connection`, false, true);
            return;
        }
        // Drop any stale alias still pointing at the old Cam (hostname differing from ip).
        if (oldCam && oldCam.hostname && oldCam.hostname !== newCam.hostname) {
            delete this.devices[oldCam.hostname];
        }
        this.devices[newCam.hostname] = newCam;
        this.devices[camNative.ip] = newCam;
        await this.attachCamEvents({ native: camNative }, newCam);
        void this.setState(`${deviceId}.connection`, true, true);
        this.log.info(`Reconnected to ${deviceId}`);
    }

    private startServer(): void {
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
        try {
            // the settings save the port as text: listen() takes a numeric string as a port, too
            this.server.listen(this.config.serverPort as number);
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
                await this.setEventState(device, id, sourceName, sourceValue);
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

    private async setEventState(device: CameraDevice, id: string, name: string, value: unknown): Promise<void> {
        // the values come from the XML of the camera: string, number or boolean
        let type = typeof value as ioBroker.CommonType;
        const eventState = await this.getObjectAsync(`${device.native.id}.events.${id}`);
        if (eventState && eventState.common) {
            const eventStateType = (eventState.common as ioBroker.StateCommon).type;
            if (eventStateType !== type) {
                type = 'mixed';
            }
        }

        await this.extendObject(`${device.native.id}.events.${id}`, {
            type: 'state',
            common: {
                name: name,
                type: type,
                role: 'state',
                read: true,
                write: false,
            },
            native: {},
        });
        await this.setState(`${device.native.id}.events.${id}`, value as ioBroker.StateValue, true);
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
                    `Try to login to ${rinfo.address}:${port} with ${this.config.user}:${maskPassword(this.config.password)}`,
                );
                await this.initDevice({
                    ip: rinfo.address,
                    port,
                    username: this.config.user,
                    password: this.config.password,
                })
                    .then(async newCam => {
                        this.log.info(`Device successful initialized: ${newCam.hostname}:${newCam.port}`);
                        const native = await this.fetchCameraInfos(newCam, rinfo);
                        this.deviceNatives[native.id] = native;
                        this.discoveredDevices.push(native.name);
                        this.devices[newCam.hostname] = newCam;
                        await this.attachCamEvents({ native: native }, newCam);
                    })
                    .catch((error: InitDeviceError) => {
                        this.log.error(
                            `Failed to login to ${rinfo.address}:${port} with ${this.config.user}:${maskPassword(this.config.password)}`,
                        );
                        this.log.error(`Error ${String(error.err)}`);
                        this.log.debug(`${error.err.stack}`);
                        this.log.info(`Data: ${JSON.stringify(error.data)} xml: ${error.xml}`);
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

    private async fetchCameraInfos(cam: OnvifCam, rinfo: { address: string }): Promise<DeviceNative> {
        this.log.debug(`Fetch camera infos for ${cam.hostname}:${cam.port}`);
        const timeDate = await onvifRequest<Date>(callback => cam.getSystemDateAndTime(callback)).catch(e => {
            this.log.error('Failed to get SystemDateAndTime');
            this.log.error(e);
        });
        const deviceInformation = await onvifRequest<DeviceInformation>(callback =>
            cam.getDeviceInformation(callback),
        ).catch(e => {
            this.log.error('Failed to get DeviceInformation');
            this.log.error(e);
        });
        const deviceProfiles = await onvifRequest<CamProfileData[]>(callback => cam.getProfiles(callback)).catch(e => {
            this.log.error('Failed to get Profiles');
            this.log.error(e);
        });
        const deviceCapabilities = await onvifRequest(callback => cam.getCapabilities(callback)).catch(e => {
            this.log.error('Failed to get Capabilities');
            this.log.error(e);
        });
        const deviceServices = await onvifRequest(callback => cam.getServices(true, callback)).catch(e => {
            this.log.error('Failed to get Services');
            this.log.error(e);
        });
        const deviceServicesCapabilities = await onvifRequest(callback => cam.getServiceCapabilities(callback)).catch(
            e => {
                this.log.error('Failed to get ServiceCapabilities');
                this.log.error(e);
            },
        );
        const scopes = await onvifRequest(callback => cam.getScopes(callback)).catch(e => {
            this.log.error('Failed to get Scopes');
            this.log.error(e);
        });
        const videoSources = await onvifRequest(callback => cam.getVideoSources(callback)).catch(e => {
            this.log.error('Failed to get VideoSources');
            this.log.error(e);
        });
        const status = await onvifRequest(callback => cam.getStatus(callback)).catch(e => {
            this.log.debug(`No status found for ${cam.hostname}:${cam.port} ${e}`);
        });
        const presets = await onvifRequest(callback => cam.getPresets(callback)).catch(e => {
            this.log.debug(`No presets found for ${cam.hostname}:${cam.port} ${e}`);
        });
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
                    this.log.warn(`${cam.hostname}:${cam.port} No livestream tcp url available: ${e}`);
                    return undefined;
                });
                streamUris[profile.name].live_stream_udp = await onvifRequest<MediaUri>(callback =>
                    cam.getStreamUri(
                        { protocol: 'UDP', stream: 'RTP-Unicast', profileToken: profile.$.token },
                        callback,
                    ),
                ).catch(e => {
                    this.log.warn(`${cam.hostname}:${cam.port} No livestream udp url available: ${e}`);
                    return undefined;
                });
                streamUris[profile.name].live_stream_multicast = await onvifRequest<MediaUri>(callback =>
                    cam.getStreamUri(
                        { protocol: 'UDP', stream: 'RTP-Multicast', profileToken: profile.$.token },
                        callback,
                    ),
                ).catch(e => {
                    this.log.warn(`${cam.hostname}:${cam.port} No livestream udp multi url available: ${e}`);
                    return undefined;
                });
                streamUris[profile.name].http_stream = await onvifRequest<MediaUri>(callback =>
                    cam.getStreamUri(
                        { protocol: 'HTTP', stream: 'RTP-Unicast', profileToken: profile.$.token },
                        callback,
                    ),
                ).catch(e => {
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
        };

        if (snapshotUrl) {
            native.snapshotUrl = snapshotUrl;
        }
        if (majorStreamUrl) {
            native.majorStreamUrl = majorStreamUrl.replace('rtsp://', `rtsp://${cam.username}:${cam.password}@`);
        }
        if (minorStreamUrl) {
            native.minorStreamUrl = minorStreamUrl.replace('rtsp://', `rtsp://${cam.username}:${cam.password}@`);
        }
        this.log.debug(
            `Creating camera ${id} with native ${JSON.stringify(native)} and rinfo ${JSON.stringify(rinfo)}`,
        );
        await this.extendObject(id, {
            type: 'device',
            common: {
                name: name,
            },
            native: native,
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
        }[] = [
            { command: 'Refresh', name: 'True = Refresh' },
            { command: 'snapshot', name: 'True = Switch On, False = Switch Off' },
            { command: 'gotoPreset', name: 'PTZ preset (1 or 001)', type: 'string', role: 'text', def: '0' },
            { command: 'gotoHomePosition', name: 'Goto Home Position' },
        ];
        remoteArray.forEach(remote => {
            void this.extendObject(`${id}.remote.${remote.command}`, {
                type: 'state',
                common: {
                    name: remote.name || '',
                    type: remote.type || 'boolean',
                    role: remote.role || 'button',
                    def: remote.def != null ? remote.def : false,
                    write: true,
                    read: true,
                },
                native: {},
            });
        });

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
                    if (err) {
                        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the callers read err, data and xml
                        reject({ err, data, xml });
                    }
                    resolve(this);
                },
            );
            cam.on('rawResponse', (data: string) => {
                // Every successful pull/renew response marks the camera as alive for the watchdog.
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

    private async getSnapshot(id: string): Promise<Buffer | undefined> {
        const native = this.deviceNatives[id];
        if (!native) {
            this.log.error(`No native found for cam ${id} cannot get snapshot`);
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
                const url = this.config.useHighRes
                    ? native.majorStreamUrl
                    : native.minorStreamUrl || native.majorStreamUrl;
                if (!url) {
                    this.log.error(
                        `No stream url found for ${id} cannot get snapshot. Delete cam under objects and restart adapter`,
                    );
                    resolve(null);
                    return;
                }

                // set below; the handlers that clear it only run after the timer exists
                let timer: ioBroker.Timeout | undefined = undefined;
                const command = ffmpeg(url)
                    .inputOptions(['-rtsp_transport tcp'])
                    .addOptions(['-f', 'image2', '-vframes', '1'])
                    .on('error', (err: Error) => {
                        this.clearTimeout(timer);
                        this.log.error(`An ffmpeg error occurred: ${err.message}`);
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
                            if (response.status >= 400) {
                                this.log.error(`Error getting snapshot via digest: ${JSON.stringify(response)}`);
                                this.log.error(Buffer.from(response.data).toString());
                                return undefined;
                            }
                            return response.data as Buffer;
                        })
                        .catch(e => {
                            this.log.error(`Error getting snapshot via basic: ${JSON.stringify(e)}`);
                            return undefined;
                        });
                }
                if (response.status >= 400) {
                    this.log.error(`Error getting snapshot basic: ${JSON.stringify(response)}`);
                    return undefined;
                }
                return response.data as Buffer;
            })
            .catch(e => {
                this.log.error(`Error getting snapshot: ${JSON.stringify(e)}`);
                return undefined;
            });
        return response;
    }

    private async manualSearch(options: ManualSearchMessage): Promise<string[] | undefined> {
        try {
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
                    })
                        .then(async cam => {
                            this.log.info(
                                `Device successful initialized via manual search: ${cam.hostname}:${cam.port} with IP ${cam.ip}`,
                            );
                            if (!cam.ip) {
                                this.log.info('No IP found, using hostname instead');
                                this.log.debug(JSON.stringify(cam));
                                cam.ip = cam.hostname;
                            }
                            const native = await this.fetchCameraInfos(cam, { address: cam.ip });
                            this.deviceNatives[native.id] = native;
                            this.devices[cam.hostname] = cam;
                            await this.attachCamEvents({ native: native }, cam);

                            return native.name;
                        })
                        .catch((error: InitDeviceError) => {
                            this.log.error(
                                `Failed to login to ${ip}:${port} with ${options.user}:${maskPassword(options.password)}`,
                            );
                            this.log.info(`Error ${String(error.err)}`);
                            this.log.debug(`${error.err.stack}`);

                            this.log.info(`Data: ${JSON.stringify(error.data)} xml: ${error.xml}`);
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
                this.log.debug(`discover for ${obj.message}`);
                this.config.user = message.user;
                this.config.password = message.password;
                this.discoveredDevices = [];
                this.log.info('Starting discovery');
                await onvifRequest(callback => Discovery.probe(callback)).catch(err => {
                    this.log.error(`Error during discovery: ${err}`);
                    this.sendTo(obj.from, obj.command, { error: `Discovery failed` }, obj.callback);
                    return;
                });
                await this.sleep(5000);
                this.log.info('Discovery finished');
                this.log.info(
                    `Added ${this.discoveredDevices.length} cameras: ${JSON.stringify(this.discoveredDevices, null, 2)}`,
                );
                if (obj.callback) {
                    this.sendTo(
                        obj.from,
                        obj.command,
                        {
                            result: `Added ${this.discoveredDevices.length} cameras: ${JSON.stringify(
                                this.discoveredDevices,
                                null,
                                2,
                            )}. See log for details`,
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
                // the state is remote.Refresh, the README called it remote.refresh: accept both
                if (command && command.toLowerCase() === 'refresh') {
                    if (!cam) {
                        this.log.warn(`No camera found for ${deviceId} with ip ${deviceObject.native.ip}`);
                        return;
                    }
                    void this.fetchCameraInfos(cam, { address: deviceObject.native.ip });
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
                if (command === 'gotoPreset') {
                    await onvifRequest(callback => cam.gotoPreset({ preset: state.val as string }, callback))
                        .then(res => {
                            this.log.info(`Result of command ${command} on device ${deviceId}: ${JSON.stringify(res)}`);
                        })
                        .catch(e => {
                            this.log.error(`Error while executing command ${command} on device ${deviceId}: ${e}`);
                        });
                    return;
                }
                // any other method of the Cam, called with empty options (remote.gotoHomePosition)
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
