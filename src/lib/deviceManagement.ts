import {
    type ActionContext,
    type ConfigItemAny,
    type ControlRole,
    type DeviceControl,
    type DeviceDetails,
    type DeviceInfo,
    type DeviceLoadContext,
    DeviceManagement,
    type ErrorResponse,
    type InstanceDetails,
    type JsonFormSchema,
} from '@iobroker/dm-utils';

import type { Onvif } from '../main';
import { t } from './i18n';
import type { DeviceNative, Login, PtzAnswer } from './types';

/**
 * The events of a camera the device manager shows, by their topic (the state events.<topic>), the most special first.
 * Reolink e.g. sends RuleEngine/MyRuleDetector/PeopleDetect, .../VehicleDetect, .../DogCatDetect, .../FaceDetect,
 * .../Package, .../Visitor (the doorbell) and RuleEngine/CellMotionDetector/Motion.
 */
const EVENTS: { role: ControlRole; label: string; topic: RegExp }[] = [
    { role: 'sensor.doorbell', label: 'Doorbell', topic: /Visitor|Doorbell/i },
    { role: 'sensor.motion.person', label: 'Person', topic: /People|Person|Human/i },
    { role: 'sensor.motion.face', label: 'Face', topic: /Face/i },
    { role: 'sensor.motion.vehicle', label: 'Vehicle', topic: /Vehicle|Car\b/i },
    { role: 'sensor.motion.animal', label: 'Animal', topic: /Animal|DogCat|Pet\b/i },
    { role: 'sensor.motion.package', label: 'Package', topic: /Package|Parcel/i },
    { role: 'sensor.motion', label: 'Motion', topic: /Motion/i },
];

/** The PTZ buttons: role, the state remote.* that does the same, label */
const PTZ_BUTTONS: { role: ControlRole; command: string; label: string }[] = [
    { role: 'button.camera.up', command: 'ptzUp', label: 'Up' },
    { role: 'button.camera.down', command: 'ptzDown', label: 'Down' },
    { role: 'button.camera.left', command: 'ptzLeft', label: 'Left' },
    { role: 'button.camera.right', command: 'ptzRight', label: 'Right' },
    { role: 'button.camera.zoomin', command: 'ptzZoomIn', label: 'Zoom in' },
    { role: 'button.camera.zoomout', command: 'ptzZoomOut', label: 'Zoom out' },
];

/** Seconds between two pictures on the card of a camera with a snapshot URL */
const CARD_PICTURE_INTERVAL = 10000;

/** what the forms "Add camera" and "Login" return */
interface LoginForm {
    ip?: string;
    port?: number | string;
    user?: string;
    password?: string;
    credentialId?: string;
}

/**
 * The cameras in the device manager of admin, also shown as a tab of the instance settings: a picture of every
 * connected camera on its card, a live view (snapshots one after the other) in its details, and the actions
 * discover, add, change the login, read the infos again and delete.
 */
export class OnvifDeviceManagement extends DeviceManagement<Onvif> {
    protected override async getInstanceInfo(): Promise<InstanceDetails> {
        const info = await super.getInstanceInfo();
        return {
            ...info,
            identifierLabel: t('IP and port'),
            actions: [
                {
                    id: 'discover',
                    icon: 'search',
                    title: t('Discover'),
                    description: t(
                        'Search the cameras in the network and add the new ones with the login of the settings',
                    ),
                    handler: async context => {
                        const progress = await context.openProgress(t('Searching cameras...'), { indeterminate: true });
                        let text: ioBroker.Translated;
                        try {
                            const added = await this.adapter.discoverCameras();
                            text = added.length ? t('Added cameras: %s', added.join(', ')) : t('No new cameras found');
                        } catch (e) {
                            text = t('Discovery failed: %s', String(e));
                        }
                        await progress.close();
                        await context.showMessage(text);
                        return { refresh: true };
                    },
                },
                {
                    id: 'add',
                    icon: 'add',
                    title: t('Add camera'),
                    description: t('Add a camera by its IP address'),
                    handler: async context => ({ refresh: await this.addCamera(context) }),
                },
            ],
        };
    }

    protected override async loadDevices(context: DeviceLoadContext<string>): Promise<void> {
        const devices = await this.adapter.getDevicesAsync();
        context.setTotalDevices(devices.length);
        for (const device of devices) {
            context.addDevice(await this.toDeviceInfo(device));
        }
    }

    protected override async getDeviceDetails(id: string): Promise<DeviceDetails<string> | null> {
        const obj = await this.adapter.getObjectAsync(id);
        if (!obj) {
            return null;
        }
        const native = obj.native as DeviceNative;
        const infos: Record<string, string> = {};
        for (const key of ['manufacturer', 'model', 'firmwareVersion', 'serialNumber']) {
            const state = await this.adapter.getStateAsync(`${id}.infos.deviceInformation.${key}`);
            infos[key] = state?.val != null ? String(state.val) : '';
        }

        const items: Record<string, ConfigItemAny> = {};
        if (this.adapter.deviceNatives[id]) {
            items._live = {
                type: 'iframe',
                // a page of the admin folder: it asks the instance for one snapshot after the other via the
                // socket of admin, so it works behind HTTPS and a reverse proxy without an extra port
                // with ptz=1 it shows the controls of a PTZ camera, which send the message ptz
                url: `adapter/${this.adapter.name}/live.html?instance=${this.adapter.namespace}&id=${encodeURIComponent(id)}${this.adapter.deviceNatives[id].ptz ? '&ptz=1' : ''}`,
                allowFullscreen: true,
                innerStyle: { height: 400 },
                xs: 12,
                sm: 12,
                md: 12,
                lg: 12,
                xl: 12,
            };
        } else {
            items._notConnected = {
                type: 'staticText',
                text: t('The camera is not connected. Pictures come only from cameras the adapter is connected to.'),
                xs: 12,
                sm: 12,
                md: 12,
                lg: 12,
                xl: 12,
            };
        }
        const text = (label: string, newLine?: boolean, copy?: boolean): ConfigItemAny => ({
            type: 'text',
            label: t(label),
            readOnly: true,
            copyToClipboard: copy,
            newLine,
            xs: 12,
            sm: copy ? 12 : 6,
            md: copy ? 12 : 6,
            lg: copy ? 12 : 6,
            xl: copy ? 12 : 6,
        });
        items.manufacturer = text('Manufacturer', true);
        items.model = text('Model');
        items.firmwareVersion = text('Firmware');
        items.serialNumber = text('Serial number');
        items.address = text('IP and port');
        items.login = text('Login');
        // without user and password, e.g. for go2rtc
        items.majorStreamUrl = text('Main stream', true, true);
        items.minorStreamUrl = text('Sub stream', true, true);
        items.snapshotUrl = text('Snapshot URL', true, true);

        return {
            id,
            schema: { type: 'panel', items },
            data: {
                ...infos,
                address: `${native.ip}:${native.port}`,
                login: native.credentialId || native.user || '',
                majorStreamUrl: native.majorStreamUrl || '',
                minorStreamUrl: native.minorStreamUrl || '',
                snapshotUrl: native.snapshotUrl || '',
            },
        };
    }

    /**
     * The card of a camera.
     *
     * @param device the device object
     */
    private async toDeviceInfo(device: ioBroker.Object): Promise<DeviceInfo<string>> {
        const fullId = device._id;
        const id = fullId.substring(this.adapter.namespace.length + 1);
        const native = device.native as DeviceNative;
        const connected = this.adapter.deviceNatives[id];
        const name = device.common.name;
        const nameText = typeof name === 'string' ? name : name?.en || id;

        const info: DeviceInfo<string> = {
            id,
            identifier: `${native.ip}:${native.port}`,
            name,
            manufacturer: { stateId: `${fullId}.infos.deviceInformation.manufacturer` },
            model: { stateId: `${fullId}.infos.deviceInformation.model` },
            connectionType: 'lan',
            status: {
                connection: {
                    stateId: `${fullId}.connection`,
                    mapping: { true: 'connected', false: 'disconnected' },
                },
            },
            hasDetails: true,
            actions: [
                {
                    id: 'login',
                    icon: 'edit',
                    description: t('Change user and password'),
                    handler: async (deviceId, context) => {
                        const changed = await this.changeLogin(deviceId, native, context);
                        return changed ? this.update(deviceId) : { refresh: 'none' };
                    },
                },
                {
                    id: 'refresh',
                    icon: 'refresh',
                    description: t('Read the infos of the camera again'),
                    handler: async (deviceId, context) => {
                        if (!(await this.adapter.refreshCamera(deviceId))) {
                            await context.showMessage(t('The camera is not connected'));
                            return { refresh: 'none' };
                        }
                        return this.update(deviceId);
                    },
                },
                {
                    id: 'delete',
                    icon: 'delete',
                    description: t('Delete the camera'),
                    confirmation: t(
                        'Delete the camera %s with all its states? The next discovery adds it again if it answers and the login of the settings fits: to avoid that, add its IP to the ignored IPs.',
                        nameText,
                    ),
                    handler: async deviceId => {
                        await this.adapter.removeCamera(deviceId);
                        return { delete: deviceId };
                    },
                },
            ],
        };
        if (connected) {
            // ffmpeg needs seconds and CPU for a picture: only on request
            const ffmpeg = !connected.snapshotUrl || this.adapter.config.useHighRes;
            info.controls = await this.cameraControls(id, fullId, connected, ffmpeg);
            // the picture for GUIs that do not know the camera roles yet; the others show the controls instead
            info.customInfo = {
                id,
                schema: {
                    type: 'panel',
                    items: {
                        _snapshot: {
                            type: 'imageSendTo',
                            command: 'getSnapshotDataUrl',
                            data: { id },
                            sendFirstByClick: ffmpeg ? t('Show picture') : undefined,
                            xs: 12,
                            sm: 12,
                            md: 12,
                            lg: 12,
                            xl: 12,
                        },
                    },
                },
            };
        }
        return info;
    }

    /**
     * The camera on the card and big in the device manager: the picture, the PTZ buttons and presets, and the events
     * the camera sent so far (a state events.<topic> appears with the first event).
     *
     * @param id device id
     * @param fullId device id with the namespace
     * @param native the native of the connected camera
     * @param ffmpeg each picture costs seconds and CPU: on the card only on request
     */
    private async cameraControls(
        id: string,
        fullId: string,
        native: DeviceNative,
        ffmpeg: boolean,
    ): Promise<DeviceControl<string>[]> {
        const controls: DeviceControl<string>[] = [
            {
                id: 'picture',
                type: 'info',
                role: 'link.camera',
                needsConnection: true,
                refreshInterval: ffmpeg ? 0 : CARD_PICTURE_INTERVAL,
                getStateHandler: async deviceId => {
                    const now = Date.now();
                    return {
                        val: await this.adapter.getSnapshotDataUrl(deviceId),
                        ack: true,
                        ts: now,
                        lc: now,
                        from: `system.adapter.${this.adapter.namespace}`,
                    };
                },
            },
        ];

        if (native.ptz) {
            for (const button of PTZ_BUTTONS) {
                controls.push(this.ptzControl(button.command, button.role, button.label));
            }
            if (native.ptzHome !== false) {
                controls.push(this.ptzControl('gotoHomePosition', 'button.camera.home', 'Home position'));
            }
            const presets = await this.adapter.getObjectAsync(`${id}.remote.gotoPreset`);
            const states = presets?.type === 'state' ? presets.common.states : undefined;
            if (states && typeof states === 'object' && !Array.isArray(states) && Object.keys(states).length) {
                controls.push({
                    ...this.ptzControl('gotoPreset', 'level.camera.ptz', 'Positions'),
                    type: 'select',
                    noTranslation: true,
                    options: Object.entries(states).map(([token, name]) => ({ value: token, label: String(name) })),
                });
            }
        }

        const events = await this.adapter.getForeignObjectsAsync(`${fullId}.events.*`, 'state');
        const prefix = `${fullId}.events.`;
        const used = new Set<ControlRole>();
        // RuleEngine/CellMotionDetector/Motion before VideoSource/MotionAlarm
        for (const stateId of Object.keys(events).sort()) {
            const topic = stateId.substring(prefix.length);
            if (events[stateId]?.common?.type !== 'boolean' || /Non_?Motor/i.test(topic)) {
                continue;
            }
            const event = EVENTS.find(e => e.topic.test(topic));
            if (event && !used.has(event.role)) {
                used.add(event.role);
                controls.push({
                    id: `event_${event.role}`,
                    type: 'info',
                    role: event.role,
                    stateId,
                    label: t(event.label),
                    showSemicolon: true,
                    textTrue: t('active'),
                });
            }
        }
        return controls;
    }

    /**
     * A PTZ button or the presets: sends what the state remote.<command> would do.
     *
     * @param command the name of the state remote.*
     * @param role the role in the device manager
     * @param label the text for GUIs that do not know the camera roles
     */
    private ptzControl(command: string, role: ControlRole, label: string): DeviceControl<string> {
        return {
            id: command,
            type: 'button',
            role,
            label: t(label),
            needsConnection: true,
            handler: async (deviceId, _controlId, value) =>
                this.ptzResult(await this.adapter.ptzButton(deviceId, command, value)),
        };
    }

    /**
     * The answer of a PTZ control for the device manager.
     *
     * @param answer what the command did
     */
    private ptzResult(answer: PtzAnswer): ErrorResponse | ioBroker.State {
        if (answer.error) {
            return { error: { code: 500, message: answer.error } };
        }
        const now = Date.now();
        return { val: true, ack: true, ts: now, lc: now, from: `system.adapter.${this.adapter.namespace}` };
    }

    /**
     * The answer of an action that changed a camera: its card anew.
     *
     * @param id device id
     */
    private async update(id: string): Promise<{ update: DeviceInfo<string> } | { refresh: 'devices' }> {
        const obj = await this.adapter.getObjectAsync(id);
        return obj ? { update: await this.toDeviceInfo(obj) } : { refresh: 'devices' };
    }

    /**
     * The form for user and password, or a credential.
     *
     * @param withAddress with IP and port (add a camera)
     */
    private loginSchema(withAddress: boolean): JsonFormSchema {
        const items: Record<string, ConfigItemAny> = {};
        if (withAddress) {
            items.ip = { type: 'text', label: t('IP address'), xs: 12, sm: 8, md: 8, lg: 8, xl: 8 };
            items.port = { type: 'number', label: t('Port'), min: 1, max: 65535, xs: 12, sm: 4, md: 4, lg: 4, xl: 4 };
        }
        items.credentialId = {
            type: 'credential',
            credentialType: 'custom',
            label: t('Credentials'),
            help: t('credentials_help'),
            newLine: true,
            xs: 12,
            sm: 12,
            md: 12,
            lg: 12,
            xl: 12,
        };
        items.user = {
            type: 'text',
            label: t('Camera username'),
            newLine: true,
            xs: 12,
            sm: 6,
            md: 6,
            lg: 6,
            xl: 6,
        };
        items.password = {
            type: 'password',
            label: t('Camera password'),
            help: withAddress ? t('Empty: the password of the settings') : t('Empty: unchanged'),
            visible: true,
            hidden: '!!data.credentialId',
            xs: 12,
            sm: 6,
            md: 6,
            lg: 6,
            xl: 6,
        };
        return { type: 'panel', items };
    }

    /**
     * The action "Add camera": asks for the address and the login, then logs in and creates the device.
     *
     * @param context the context of the action
     * @returns whether the devices must be loaded again
     */
    private async addCamera(context: ActionContext): Promise<boolean> {
        const config = this.adapter.config;
        const form = (await context.showForm(this.loginSchema(true), {
            data: { ip: '', port: 80, user: config.user, password: '', credentialId: config.credentialId || '' },
            title: t('Add camera'),
        })) as LoginForm | undefined;
        if (!form) {
            return false;
        }
        const ip = (form.ip || '').trim();
        if (!ip) {
            await context.showMessage(t('Enter the IP address of the camera'));
            return false;
        }
        const login: Login = {
            user: form.user || '',
            password: form.credentialId ? '' : form.password || config.pass,
            credentialId: form.credentialId || undefined,
        };
        const progress = await context.openProgress(t('Connecting to the camera...'), { indeterminate: true });
        let text: ioBroker.Translated;
        let added = false;
        try {
            const native = await this.adapter.addCamera(ip, form.port || 80, login);
            text = t('Added the camera %s', native.name);
            added = true;
        } catch (e) {
            text = t('Cannot connect to the camera: %s', (e as Error)?.message || String(e));
        }
        await progress.close();
        await context.showMessage(text);
        return added;
    }

    /**
     * The action "Login": asks for user and password (or a credential) and connects the camera again with them.
     *
     * @param id device id
     * @param native the native of the device object (password encrypted)
     * @param context the context of the action
     * @returns whether the login was changed
     */
    private async changeLogin(id: string, native: DeviceNative, context: ActionContext): Promise<boolean> {
        const current = this.adapter.deviceNatives[id] || native;
        const form = (await context.showForm(this.loginSchema(false), {
            // the password is not sent to the browser: empty keeps it
            data: { user: current.user || '', password: '', credentialId: current.credentialId || '' },
            title: t('Login of %s', current.name || id),
        })) as LoginForm | undefined;
        if (!form) {
            return false;
        }
        const progress = await context.openProgress(t('Connecting to the camera...'), { indeterminate: true });
        let connected: boolean;
        try {
            connected = await this.adapter.changeLogin(id, {
                user: form.user || '',
                password: form.password || '',
                credentialId: form.credentialId || undefined,
            });
        } catch (e) {
            await progress.close();
            await context.showMessage(t('Cannot change the login: %s', (e as Error)?.message || String(e)));
            return false;
        }
        await progress.close();
        if (!connected) {
            await context.showMessage(
                t('The login is saved, but the camera refuses it or does not answer. Details are in the log.'),
            );
        }
        return true;
    }
}
