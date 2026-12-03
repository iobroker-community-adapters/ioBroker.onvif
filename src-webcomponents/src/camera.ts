/**
 * The picture of an ONVIF camera as a web component: `<iob-onvif-camera>`. One module for every host - vis-2,
 * devices, Aura, admin (`@iobroker/web-components`); its manifest `onvif-camera.json` is written by the build from
 * `manifest.ts`, so a host loads this module only when it shows the element.
 *
 * The picture comes from the message `getSnapshotDataUrl` of the adapter, one after the other: the next request
 * goes out `pollingInterval` ms after the answer to the last one. A click opens it big in a dialog of the host.
 *
 * A PTZ camera - the adapter created `<device>.remote.ptzLeft` for it - gets controls on the picture (setting
 * `ptz`) and always in the dialog: arrows, zoom, home position, presets; they send the message `ptz`.
 *
 * Without the socket, without settings, while the instance is not running or the camera is not connected, the
 * element shows a hint. It asks for pictures only while it is on the page, visible and not covered by its own
 * dialog. In the edit mode of the host it shows the picture, but takes no clicks and moves nothing.
 */
import { DIALOG_CLOSE_EVENT, type WebComponentSocket } from '@iobroker/web-components';
import { defineWebComponent, getThemeCssVariables, IobWebComponent } from '@iobroker/web-components/element';

import {
    COMPONENT,
    MIN_INTERVAL,
    parseCameraId,
    POLLING_INTERVAL,
    POLLING_INTERVAL_FULL,
    type CameraRef,
    type OnvifCameraSettings,
    type PtzAnswer,
    type PtzPreset,
} from './constants';
import { create } from './dom';
import { getWord, type WordKey } from './i18n';
import { PtzControls, type PtzSend } from './ptz';
import { CAMERA_ICON, DIALOG_STYLES, STYLES } from './styles';

/**
 * A click on the picture, before the element opens its dialog. `detail`: `{ instance: 'onvif.0', id: '<device>' }`.
 * A host that shows the camera itself calls `preventDefault()`.
 */
export const CLICK_EVENT = 'onvif-picture-click';

/** An answer later than this counts as lost, and the next picture is asked for; ffmpeg gives up after 15 s */
const ANSWER_TIMEOUT = 20000;

/** How long a refused PTZ command is shown, in ms */
const PTZ_ERROR_TIME = 4000;

/** Width of the dialog in px; the host gives less on a small screen */
const DIALOG_WIDTH = 1000;

/** A picture as a data URL, or the reason why there is none (empty: no reason given) */
type PictureAnswer = { picture: string; error?: undefined } | { picture?: undefined; error: string };

/**
 * One picture of a camera
 *
 * @param socket the connection of the host
 * @param camera the camera
 * @returns the picture as a data URL
 */
async function requestPicture(socket: WebComponentSocket, camera: CameraRef): Promise<string> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('')), ANSWER_TIMEOUT);
    });
    try {
        const answer = await Promise.race([
            socket.sendTo<unknown>(camera.instance, 'getSnapshotDataUrl', { id: camera.id }),
            timeout,
        ]);
        if (typeof answer === 'string' && answer.startsWith('data:image/')) {
            return answer;
        }
        // '': the adapter has no picture of the camera
        throw new Error('');
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Asks for one picture after the other while it runs: a slow camera lowers the rate instead of piling up requests.
 */
class PicturePoller {
    readonly #socket: WebComponentSocket;

    readonly #camera: CameraRef;

    readonly #interval: number;

    readonly #onAnswer: (answer: PictureAnswer) => void;

    #timer: ReturnType<typeof setTimeout> | undefined;

    #stopped = false;

    constructor(
        socket: WebComponentSocket,
        camera: CameraRef,
        interval: number,
        onAnswer: (answer: PictureAnswer) => void,
    ) {
        this.#socket = socket;
        this.#camera = camera;
        this.#interval = interval;
        this.#onAnswer = onAnswer;
        void this.#poll();
    }

    stop(): void {
        this.#stopped = true;
        clearTimeout(this.#timer);
    }

    async #poll(): Promise<void> {
        let answer: PictureAnswer;
        try {
            answer = { picture: await requestPicture(this.#socket, this.#camera) };
        } catch (e) {
            answer = { error: e instanceof Error ? e.message : String(e) };
        }
        if (!this.#stopped) {
            this.#onAnswer(answer);
        }
        // the answer may have stopped it
        if (!this.#stopped) {
            this.#timer = setTimeout(() => void this.#poll(), this.#interval);
        }
    }
}

/** The state that tells whether the instance runs */
function getAliveId(camera: CameraRef): string {
    return `system.adapter.${camera.instance}.alive`;
}

function getConnectionId(camera: CameraRef): string {
    return `${camera.instance}.${camera.id}.connection`;
}

/** The adapter creates it for a PTZ camera only */
function getPtzId(camera: CameraRef): string {
    return `${camera.instance}.${camera.id}.remote.ptzLeft`;
}

function getInterval(value: number | undefined, def: number): number {
    return Math.max(MIN_INTERVAL, Number(value) || def);
}

class OnvifCamera extends IobWebComponent<OnvifCameraSettings> {
    readonly #title: HTMLDivElement;

    readonly #view: HTMLDivElement;

    readonly #image: HTMLImageElement;

    readonly #hint: HTMLDivElement;

    readonly #hintText: HTMLSpanElement;

    #poller: PicturePoller | null = null;

    /** What the running poller asks for: it is started anew only when that changes */
    #pollerKey = '';

    #pollerSocket: WebComponentSocket | null = null;

    /** The newest picture as a data URL, and the camera it shows */
    #picture = '';

    #pictureOf = '';

    /** The picture the `<img>` shows */
    #shown = '';

    /** Why the last request brought no picture */
    #error = '';

    /** Why the camera refused a PTZ command: shown for `PTZ_ERROR_TIME`, the pictures do not take it away */
    #ptzError = '';

    #ptzErrorTimer: ReturnType<typeof setTimeout> | undefined;

    /** The PTZ controls on the picture, and the camera they move */
    #ptz: PtzControls | null = null;

    #ptzOf = '';

    /** The presets of the camera, read once */
    #presets: PtzPreset[] = [];

    #presetsOf = '';

    /** The camera has a home position: false when the adapter says so with the presets */
    #hasHome = true;

    /** The content of the open dialog, and its PTZ controls */
    #dialog: HTMLElement | null = null;

    #dialogPtz: PtzControls | null = null;

    #onScreen = true;

    #observer: IntersectionObserver | null = null;

    constructor() {
        super();
        const shadow = this.attachShadow({ mode: 'open' });
        create('style', '', shadow).textContent = STYLES;
        const box = create('div', 'box', shadow);
        this.#title = create('div', 'title', box);
        this.#title.hidden = true;
        this.#view = create('div', 'picture', box);
        this.#image = create('img', '', this.#view);
        this.#image.alt = '';
        this.#image.hidden = true;
        this.#hint = create('div', 'hint', this.#view);
        this.#hint.hidden = true;
        create('span', '', this.#hint).innerHTML = CAMERA_ICON;
        this.#hintText = create('span', '', this.#hint);

        this.#view.addEventListener('click', () => this.#openFullView());
        this.#view.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                this.#openFullView();
            } else {
                this.#ptz?.handleKey(event, true);
            }
        });
        this.#view.addEventListener('keyup', event => this.#ptz?.handleKey(event, false));
        this.#view.addEventListener('blur', () => this.#ptz?.stop());
    }

    override connectedCallback(): void {
        super.connectedCallback();
        document.addEventListener('visibilitychange', this.#onVisibilityChange);
        window.addEventListener('blur', this.#onWindowBlur);
        // a picture scrolled out of view or on a hidden page of the host is not asked for
        if (typeof IntersectionObserver !== 'undefined') {
            this.#observer = new IntersectionObserver(entries => {
                const onScreen = entries.some(entry => entry.isIntersecting);
                if (onScreen !== this.#onScreen) {
                    this.#onScreen = onScreen;
                    this.render();
                }
            });
            this.#observer.observe(this);
        }
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        document.removeEventListener('visibilitychange', this.#onVisibilityChange);
        window.removeEventListener('blur', this.#onWindowBlur);
        this.#observer?.disconnect();
        this.#observer = null;
        this.#onScreen = true;
        this.#stopPoller();
        this.#ptz?.stop();
        clearTimeout(this.#ptzErrorTimer);
        this.#ptzError = '';
        // a host that only moves the element connects it again in the same task: the dialog stays open then
        queueMicrotask(() => {
            if (!this.isConnected && this.#dialog) {
                this.#dialog.dispatchEvent(
                    new CustomEvent(DIALOG_CLOSE_EVENT, { detail: null, bubbles: true, composed: true }),
                );
            }
        });
    }

    protected override getStateIds(settings: OnvifCameraSettings): string[] {
        const camera = parseCameraId(settings.camera);
        return camera ? [getAliveId(camera), getConnectionId(camera)] : [];
    }

    protected override getObjectIds(settings: OnvifCameraSettings): string[] {
        const camera = parseCameraId(settings.camera);
        return camera ? [getPtzId(camera)] : [];
    }

    protected override render(): void {
        if (!this.isConnected) {
            return;
        }
        const settings = this.settings;
        const camera = parseCameraId(settings.camera);
        const word = (key: WordKey): string => getWord(this.systemLang, key);

        // the picture of another camera is not shown, not even for a moment
        const cameraKey = camera ? `${camera.instance}.${camera.id}` : '';
        if (cameraKey !== this.#pictureOf) {
            this.#picture = '';
            this.#error = '';
            this.#pictureOf = cameraKey;
        }

        // undefined until they arrive; a host that does not deliver them does not stop the picture
        const alive = camera ? this.states[getAliveId(camera)] : undefined;
        const connection = camera ? this.states[getConnectionId(camera)] : undefined;

        let hint = '';
        let isError = false;
        let running = false;
        if (!settings.camera) {
            hint = word('chooseCamera');
        } else if (!camera) {
            hint = word('notCamera');
        } else if (alive !== undefined && !alive?.val) {
            // a stopped instance answers no message
            hint = word('inactive');
        } else if (connection?.val === false) {
            hint = word('notConnected');
        } else {
            running = true;
            if (this.#ptzError || this.#error) {
                hint = this.#ptzError || this.#error;
                isError = true;
            } else if (!this.#picture) {
                hint = word('loading');
            }
        }
        this.#syncPoller(running ? camera : null, getInterval(settings.pollingInterval, POLLING_INTERVAL));

        this.#title.textContent = settings.title || '';
        this.#title.hidden = !settings.title;

        const clickable = !!camera && !this.editMode;
        this.#view.classList.toggle('clickable', clickable);
        this.#view.classList.toggle('edit', this.editMode);
        this.#view.classList.toggle('has-picture', !!this.#picture);
        if (clickable) {
            this.#view.setAttribute('role', 'button');
            this.#view.tabIndex = 0;
            this.#view.setAttribute('aria-label', settings.title || camera.id);
        } else {
            this.#view.removeAttribute('role');
            this.#view.removeAttribute('tabindex');
            this.#view.removeAttribute('aria-label');
        }

        if (this.#picture !== this.#shown) {
            this.#shown = this.#picture;
            if (this.#picture) {
                this.#image.src = this.#picture;
            } else {
                this.#image.removeAttribute('src');
            }
        }
        this.#image.hidden = !this.#picture;
        this.#image.alt = settings.title || camera?.id || '';

        this.#hint.hidden = !hint;
        this.#hintText.textContent = hint;
        this.#hint.classList.toggle('over', !!hint && !!this.#picture);
        this.#hint.classList.toggle('error', isError);

        this.#syncPtz(camera, running, settings.ptz !== false);
    }

    #onVisibilityChange = (): void => {
        if (document.visibilityState === 'hidden') {
            this.#ptz?.stop();
        }
        this.render();
    };

    #onWindowBlur = (): void => this.#ptz?.stop();

    /** Whether the adapter has PTZ states for the camera: it creates them for a PTZ camera only */
    #isPtzCamera(camera: CameraRef | null): camera is CameraRef {
        return !!camera && !!this.objects[getPtzId(camera)];
    }

    /** The controls on the picture: created for a PTZ camera, shown while the picture runs */
    #syncPtz(camera: CameraRef | null, running: boolean, wanted: boolean): void {
        const ptzCamera = this.#isPtzCamera(camera) ? camera : null;
        const key = ptzCamera ? `${ptzCamera.instance}.${ptzCamera.id}` : '';
        if (key !== this.#ptzOf) {
            // another camera: the controls of the old one stop it and go
            this.#ptz?.destroy();
            this.#ptz = null;
            this.#ptzOf = key;
            if (ptzCamera) {
                this.#ptz = this.#createPtz(this.#view, ptzCamera, false);
            }
        }
        if (this.#ptz) {
            const show = running && wanted;
            if (!show) {
                this.#ptz.stop();
            }
            this.#ptz.element.hidden = !show;
        }
        // read again after the instance or the camera was away
        this.#loadPresets(running ? ptzCamera : null);
    }

    #createPtz(parent: Node, camera: CameraRef, full: boolean, onError?: (text: string) => void): PtzControls {
        const controls = new PtzControls(parent, {
            full,
            word: key => getWord(this.systemLang, key),
            send: this.#ptzSender(camera),
            onError:
                onError ||
                (text => {
                    clearTimeout(this.#ptzErrorTimer);
                    this.#ptzError = text;
                    this.#ptzErrorTimer = setTimeout(() => {
                        this.#ptzError = '';
                        this.render();
                    }, PTZ_ERROR_TIME);
                    this.render();
                }),
        });
        controls.setPresets(this.#presets);
        controls.setHome(this.#hasHome);
        return controls;
    }

    /** Sends the message `ptz` to the instance of the camera; nothing in edit mode */
    #ptzSender(camera: CameraRef): PtzSend {
        return async command => {
            const socket = this.socket;
            if (!socket || this.editMode) {
                return null;
            }
            try {
                return await socket.sendTo<PtzAnswer>(camera.instance, 'ptz', { ...command, id: camera.id });
            } catch (e) {
                return { error: e instanceof Error ? e.message : String(e) };
            }
        };
    }

    /** The presets of a PTZ camera, read once: `presets` changes nothing, so also in edit mode */
    #loadPresets(camera: CameraRef | null): void {
        const key = camera ? `${camera.instance}.${camera.id}` : '';
        const socket = this.socket;
        if (key === this.#presetsOf || (camera && !socket)) {
            return;
        }
        this.#presetsOf = key;
        this.#presets = [];
        this.#hasHome = true;
        for (const controls of [this.#ptz, this.#dialogPtz]) {
            controls?.setPresets([]);
            controls?.setHome(true);
        }
        if (!camera || !socket) {
            return;
        }
        socket.sendTo<PtzAnswer>(camera.instance, 'ptz', { action: 'presets', id: camera.id }).then(
            answer => {
                if (this.#presetsOf === key && Array.isArray(answer?.result)) {
                    this.#presets = answer.result;
                    this.#hasHome = answer.home !== false;
                    for (const controls of [this.#ptz, this.#dialogPtz]) {
                        controls?.setPresets(this.#presets);
                        controls?.setHome(this.#hasHome);
                    }
                }
            },
            // no list: the arrows work without it
            () => undefined,
        );
    }

    /** Starts the poller for this camera, or stops it - only if something changed */
    #syncPoller(camera: CameraRef | null, interval: number): void {
        const socket = this.socket;
        const run =
            !!camera &&
            !!socket &&
            this.#onScreen &&
            document.visibilityState !== 'hidden' &&
            // the dialog asks for the big picture meanwhile
            !this.#dialog;
        const key = run ? JSON.stringify({ camera, interval }) : '';
        if (key === this.#pollerKey && (!key || socket === this.#pollerSocket)) {
            return;
        }
        this.#stopPoller();
        if (run && camera && socket) {
            this.#pollerKey = key;
            this.#pollerSocket = socket;
            this.#poller = new PicturePoller(socket, camera, interval, answer => {
                if (answer.picture !== undefined) {
                    this.#picture = answer.picture;
                    this.#error = '';
                } else {
                    this.#error = answer.error || getWord(this.systemLang, 'noPicture');
                }
                this.render();
            });
        }
    }

    #stopPoller(): void {
        this.#poller?.stop();
        this.#poller = null;
        this.#pollerKey = '';
        this.#pollerSocket = null;
    }

    /** The picture big, in a dialog of the host - or of the browser, if the host has none; with PTZ controls */
    #openFullView(): void {
        const settings = this.settings;
        const camera = parseCameraId(settings.camera);
        const socket = this.socket;
        if (!camera || !socket || this.editMode || this.#dialog) {
            return;
        }
        if (!this.emit(CLICK_EVENT, { instance: camera.instance, id: camera.id })) {
            return;
        }
        this.#ptz?.stop();

        const content = document.createElement('div');
        // the host moves the content into its dialog, away from the theme variables of this element
        for (const [name, value] of Object.entries(getThemeCssVariables(this.theme))) {
            content.style.setProperty(name, value);
        }
        // the keys move the camera while the dialog has the focus
        content.tabIndex = 0;
        const shadow = content.attachShadow({ mode: 'open' });
        create('style', '', shadow).textContent = DIALOG_STYLES;
        const full = create('div', 'full', shadow);
        const image = create('img', '', full);
        image.alt = settings.title || camera.id;
        const hint = create('div', 'hint', full);
        // until the first big picture arrives: the one of the box
        let picture = this.#picture;
        let pictureError = '';
        let ptzError = '';
        let ptzErrorTimer: ReturnType<typeof setTimeout> | undefined;
        const update = (): void => {
            if (picture && image.getAttribute('src') !== picture) {
                image.src = picture;
            }
            image.hidden = !picture;
            const error = ptzError || pictureError;
            const text = error || (picture ? '' : getWord(this.systemLang, 'loading'));
            hint.textContent = text;
            hint.hidden = !text;
            hint.classList.toggle('over', !!text && !!picture);
            hint.classList.toggle('error', !!error);
        };
        update();

        const ptz = this.#isPtzCamera(camera)
            ? this.#createPtz(full, camera, true, text => {
                  clearTimeout(ptzErrorTimer);
                  ptzError = text;
                  ptzErrorTimer = setTimeout(() => {
                      ptzError = '';
                      update();
                  }, PTZ_ERROR_TIME);
                  update();
              })
            : null;
        if (ptz) {
            content.addEventListener('keydown', event => ptz.handleKey(event, true));
            content.addEventListener('keyup', event => ptz.handleKey(event, false));
            content.addEventListener('focusout', event => {
                if (!content.contains(event.relatedTarget as Node | null)) {
                    ptz.stop();
                }
            });
            setTimeout(() => content.focus({ preventScroll: true }), 0);
        }

        this.#dialog = content;
        this.#dialogPtz = ptz;
        // stops the poller of the box
        this.render();

        const poller = new PicturePoller(
            socket,
            camera,
            getInterval(settings.pollingIntervalFull, POLLING_INTERVAL_FULL),
            answer => {
                if (answer.picture !== undefined) {
                    picture = answer.picture;
                    // the box shows it too when the dialog is closed, until its own next picture
                    this.#picture = answer.picture;
                    this.#error = '';
                    pictureError = '';
                } else {
                    pictureError = answer.error || getWord(this.systemLang, 'noPicture');
                }
                update();
            },
        );

        this.openDialog({ title: settings.title || camera.id, element: content, width: DIALOG_WIDTH })
            .catch(() => null)
            .finally(() => {
                poller.stop();
                ptz?.destroy();
                clearTimeout(ptzErrorTimer);
                if (this.#dialog === content) {
                    this.#dialog = null;
                    this.#dialogPtz = null;
                }
                this.render();
            });
    }
}

defineWebComponent(COMPONENT.tag, OnvifCamera);
