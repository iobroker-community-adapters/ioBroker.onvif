/**
 * The styles of the shadow roots. The element fills the box of the host, has a transparent background and inherits
 * `color` and `font`; what it colors itself comes from the theme variables of the host (`--iob-*`). Sizes follow
 * the box through container queries, nothing is measured.
 */

/** The PTZ controls: round buttons over the picture, light on dark so that they show on every picture */
const PTZ_STYLES = `
.ptz {
    position: absolute;
    right: 6px;
    bottom: 6px;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    gap: 4px;
    opacity: 0.75;
    transition: opacity 0.2s;
    user-select: none;
    -webkit-user-select: none;
}
.ptz:hover,
.ptz:focus-within,
.ptz.moving {
    opacity: 1;
}
.ptz[hidden] {
    display: none;
}
.pad {
    display: grid;
    grid-template-columns: repeat(3, var(--ptz-button));
    grid-template-rows: repeat(3, var(--ptz-button));
    gap: 2px;
}
.zoom,
.extra {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.ptz button {
    box-sizing: border-box;
    width: var(--ptz-button);
    height: var(--ptz-button);
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.5);
    /* a ring: the button shows on a dark picture too */
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35);
    color: #fff;
    cursor: pointer;
    touch-action: none;
    -webkit-tap-highlight-color: transparent;
}
.ptz button:hover {
    background: rgba(0, 0, 0, 0.7);
}
.ptz button.active {
    background: var(--iob-primary, #1976d2);
    color: var(--iob-primary-contrast, #fff);
}
.ptz button:focus-visible,
.ptz select:focus-visible {
    outline: 2px solid var(--iob-primary, #1976d2);
    outline-offset: 1px;
}
.ptz button svg {
    width: 70%;
    height: 70%;
    fill: currentColor;
}
.ptz select,
.ptz input {
    box-sizing: border-box;
    max-width: 9em;
    font: inherit;
    font-size: 12px;
}
.ptz select {
    height: 26px;
    padding: 0 4px;
    border: none;
    border-radius: var(--iob-border-radius, 4px);
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
}
.ptz select option {
    background: var(--iob-paper, #fff);
    color: var(--iob-text, #000);
}
.ptz select[hidden] {
    display: none;
}
.ptz input {
    width: 7em;
    accent-color: var(--iob-primary, #1976d2);
}
`;

export const STYLES = `
:host {
    display: block;
    width: 100%;
    height: 100%;
}
.box {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    /* the size of the box does not depend on what is in it */
    container-type: size;
    --ptz-button: clamp(20px, 10cqmin, 34px);
}
.title {
    flex: none;
    padding: 0 0.4em 0.3em;
    font-size: clamp(11px, 7cqmin, 18px);
    font-weight: 600;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.title[hidden] {
    display: none;
}
.picture {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    border-radius: calc(var(--iob-border-radius, 4px) * 2);
    background: color-mix(in srgb, currentColor 6%, transparent);
    -webkit-tap-highlight-color: transparent;
}
.picture.has-picture {
    background: transparent;
}
.picture.clickable {
    cursor: zoom-in;
}
.picture.edit {
    pointer-events: none;
}
.picture:focus-visible {
    outline: 2px solid var(--iob-primary, currentColor);
    outline-offset: -2px;
}
img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
}
img[hidden] {
    display: none;
}
.hint {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.4em;
    padding: 0.6em;
    text-align: center;
    font-size: clamp(11px, 5.5cqmin, 15px);
    color: var(--iob-text-secondary, inherit);
    overflow: hidden;
    overflow-wrap: anywhere;
}
.hint[hidden] {
    display: none;
}
/* over a picture that is not current any more */
.hint.over {
    background: color-mix(in srgb, var(--iob-paper, #fff) 72%, transparent);
    color: var(--iob-text, inherit);
}
.hint.error {
    color: var(--iob-error, #f44336);
}
.hint svg {
    width: clamp(20px, 14cqmin, 44px);
    height: clamp(20px, 14cqmin, 44px);
    fill: currentColor;
    opacity: 0.6;
    flex: none;
}
${PTZ_STYLES}
/* a small box: no room for the controls, the dialog has them */
@container (max-width: 159px) {
    .ptz {
        display: none;
    }
}
@container (max-height: 119px) {
    .ptz {
        display: none;
    }
}
@container (max-width: 279px) {
    .ptz .extra {
        display: none;
    }
}
`;

/** The content of the dialog: the host frames it, so it brings its own styles */
export const DIALOG_STYLES = `
:host {
    display: block;
    outline: none;
}
.full {
    position: relative;
    min-height: 120px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--iob-text, inherit);
    --ptz-button: 40px;
}
img {
    display: block;
    max-width: 100%;
    max-height: 75vh;
    margin: 0 auto;
    object-fit: contain;
}
img[hidden] {
    display: none;
}
.hint {
    padding: 1em;
    text-align: center;
    color: var(--iob-text-secondary, inherit);
}
.hint[hidden] {
    display: none;
}
.hint.over {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    background: color-mix(in srgb, var(--iob-paper, #fff) 72%, transparent);
    color: var(--iob-text, inherit);
}
.hint.error {
    color: var(--iob-error, #f44336);
}
${PTZ_STYLES}
.ptz {
    right: 10px;
    bottom: 10px;
}
`;

/**
 * Icons of the Material icons (Apache License 2.0)
 *
 * @param path the path of the icon in a 24 x 24 box
 */
function icon(path: string): string {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
}

/** Videocam */
export const CAMERA_ICON = icon(
    'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
);

/** The PTZ buttons: chevrons, home, add and remove */
export const PTZ_ICONS = {
    up: icon('M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z'),
    down: icon('M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z'),
    left: icon('M15.41 16.59 10.83 12l4.58-4.59L14 6l-6 6 6 6z'),
    right: icon('M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z'),
    home: icon('M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z'),
    zoomIn: icon('M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z'),
    zoomOut: icon('M19 13H5v-2h14v2z'),
};
