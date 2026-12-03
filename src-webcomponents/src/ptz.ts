/**
 * The controls of a PTZ camera: arrows, zoom and home position, in the dialog also the speed, and the presets of
 * the camera. They send the message `ptz` of the adapter.
 *
 * A held arrow sends a move that lasts `MOVE_TIME` on the instance and renews it every `MOVE_REPEAT` ms; letting go
 * sends a stop. When the page is closed or the connection is lost, the camera stops by itself.
 */
import { DEFAULT_SPEED, MOVE_REPEAT, MOVE_TIME, type PtzAnswer, type PtzCommand, type PtzPreset } from './constants';
import type { WordKey } from './i18n';
import { create } from './dom';
import { PTZ_ICONS } from './styles';

/** Sends a command to the camera; `null` when it was not sent (no socket, edit mode) */
export type PtzSend = (command: PtzCommand) => Promise<PtzAnswer | null>;

/** The speeds of each arrow: pan (> 0 right), tilt (> 0 up) and zoom (> 0 in), multiplied by the speed */
const MOVES = {
    up: [0, 1, 0],
    down: [0, -1, 0],
    left: [-1, 0, 0],
    right: [1, 0, 0],
    zoomIn: [0, 0, 1],
    zoomOut: [0, 0, -1],
} as const;

type MoveKey = keyof typeof MOVES;

/** The keys of the keyboard that move the camera */
const KEYS: Record<string, MoveKey> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    '+': 'zoomIn',
    '-': 'zoomOut',
};

export interface PtzOptions {
    /** In the dialog: with the speed */
    full: boolean;
    word: (key: WordKey) => string;
    send: PtzSend;
    /** A command was refused, e.g. the camera does not answer */
    onError: (text: string) => void;
}

/**
 * A round button with an icon
 *
 * @param parent where it goes
 * @param key its icon
 * @param title its tooltip and its name for a screen reader
 */
function createButton(parent: Node, key: keyof typeof PTZ_ICONS, title: string): HTMLButtonElement {
    const button = create('button', '', parent);
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-label', title);
    button.innerHTML = PTZ_ICONS[key];
    // a long touch opens no menu
    button.addEventListener('contextmenu', event => event.preventDefault());
    return button;
}

export class PtzControls {
    readonly element: HTMLDivElement;

    readonly #options: PtzOptions;

    readonly #presets: HTMLSelectElement;

    readonly #speed: HTMLInputElement | null = null;

    #repeat: ReturnType<typeof setInterval> | undefined;

    #active: HTMLButtonElement | null = null;

    readonly #home: HTMLButtonElement;

    /** The camera has a home position: until the adapter says otherwise */
    #hasHome = true;

    constructor(parent: Node, options: PtzOptions) {
        this.#options = options;
        const word = options.word;
        this.element = create('div', 'ptz', parent);
        // a click on a control does not open the dialog, and its keys do not move the picture of the host
        for (const type of ['click', 'dblclick', 'keydown', 'keyup', 'pointerdown']) {
            this.element.addEventListener(type, event => event.stopPropagation());
        }

        const pad = create('div', 'pad', this.element);
        let home: HTMLButtonElement | undefined;
        for (const cell of ['', 'up', '', 'left', 'home', 'right', '', 'down', ''] as const) {
            if (!cell) {
                create('span', '', pad);
            } else if (cell === 'home') {
                home = createButton(pad, cell, word('home'));
                home.addEventListener('click', () => this.#goHome());
            } else {
                this.#moveButton(pad, cell, word(cell));
            }
        }
        this.#home = home!;

        const zoom = create('div', 'zoom', this.element);
        this.#moveButton(zoom, 'zoomIn', word('zoomIn'));
        this.#moveButton(zoom, 'zoomOut', word('zoomOut'));

        const extra = create('div', 'extra', this.element);
        if (options.full) {
            const speed = create('input', '', extra);
            speed.type = 'range';
            speed.min = '0.1';
            speed.max = '1';
            speed.step = '0.1';
            speed.value = String(DEFAULT_SPEED);
            speed.title = word('speed');
            speed.setAttribute('aria-label', word('speed'));
            this.#speed = speed;
        }
        this.#presets = create('select', '', extra);
        this.#presets.title = word('presets');
        this.#presets.setAttribute('aria-label', word('presets'));
        this.#presets.hidden = true;
        // the value '': it is shown again after a choice, and sends nothing
        const placeholder = create('option', '', this.#presets);
        placeholder.value = '';
        placeholder.textContent = word('presets');
        this.#presets.addEventListener('change', () => {
            const preset = this.#presets.value;
            this.#presets.value = '';
            if (preset) {
                void this.#command({ action: 'preset', preset });
            }
        });
    }

    /** A move is running */
    get moving(): boolean {
        return this.#repeat !== undefined;
    }

    /**
     * The presets of the camera in the list; none: no list
     *
     * @param presets token and name of each
     */
    setPresets(presets: PtzPreset[]): void {
        this.#presets.length = 1;
        for (const preset of presets) {
            const option = create('option', '', this.#presets);
            option.value = preset.token;
            option.textContent = preset.name;
        }
        this.#presets.hidden = !presets.length;
    }

    /**
     * Whether the camera has a home position: without one the button keeps its place in the pad, invisible
     *
     * @param hasHome false if the adapter says it has none
     */
    setHome(hasHome: boolean): void {
        this.#hasHome = hasHome;
        this.#home.style.visibility = hasHome ? '' : 'hidden';
    }

    /**
     * Stops a running move
     *
     * @param send tell the camera; not when the next move follows at once
     */
    stop(send = true): void {
        if (this.#repeat === undefined) {
            return;
        }
        clearInterval(this.#repeat);
        this.#repeat = undefined;
        this.#active?.classList.remove('active');
        this.#active = null;
        this.element.classList.remove('moving');
        if (send) {
            void this.#command({ action: 'stop' });
        }
    }

    /**
     * Moves with the arrow keys, + and -, and Home: for the element the keys go to
     *
     * @param event the event of the key
     * @param down keydown, else keyup
     * @returns the key was one of the controls
     */
    handleKey(event: KeyboardEvent, down: boolean): boolean {
        const key = KEYS[event.key];
        if (key) {
            event.preventDefault();
            if (!down) {
                this.stop();
            } else if (!event.repeat) {
                this.#start(key, null);
            }
            return true;
        }
        if (down && event.key === 'Home' && this.#hasHome) {
            event.preventDefault();
            this.#goHome();
            return true;
        }
        return false;
    }

    /** Stops a running move and takes the controls away */
    destroy(): void {
        this.stop();
        this.element.remove();
    }

    #moveButton(parent: Node, key: MoveKey, title: string): void {
        const button = createButton(parent, key, title);
        button.addEventListener('pointerdown', event => {
            if (event.button !== 0) {
                return;
            }
            event.preventDefault();
            this.#start(key, button);
            // the release comes to the button even when the pointer left it meanwhile
            try {
                button.setPointerCapture?.(event.pointerId);
            } catch {
                // a pointer the browser does not know (a synthetic event): pointerup ends the move
            }
        });
        const end = (): void => this.stop();
        button.addEventListener('pointerup', end);
        button.addEventListener('pointercancel', end);
        button.addEventListener('lostpointercapture', end);
        button.addEventListener('keydown', event => {
            if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
                event.preventDefault();
                this.#start(key, button);
            }
        });
        button.addEventListener('keyup', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                this.stop();
            }
        });
        button.addEventListener('blur', end);
    }

    #start(key: MoveKey, button: HTMLButtonElement | null): void {
        this.stop(false);
        const speed = Number(this.#speed?.value) || DEFAULT_SPEED;
        const [x, y, zoom] = MOVES[key].map(value => Math.round(value * speed * 100) / 100);
        const move = (): void => void this.#command({ action: 'move', x, y, zoom, time: MOVE_TIME });
        move();
        this.#repeat = setInterval(move, MOVE_REPEAT);
        this.#active = button;
        button?.classList.add('active');
        this.element.classList.add('moving');
    }

    #goHome(): void {
        if (this.#hasHome) {
            void this.#command({ action: 'home' });
        }
    }

    async #command(command: PtzCommand): Promise<void> {
        const answer = await this.#options.send(command);
        if (answer?.error) {
            this.#options.onError(answer.error);
        }
    }
}
