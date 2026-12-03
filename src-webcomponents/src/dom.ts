/**
 * Creates an element and appends it
 *
 * @param tag the tag
 * @param className its class, if any
 * @param parent where it goes
 */
export function create<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    parent: Node,
): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (className) {
        element.className = className;
    }
    parent.appendChild(element);
    return element;
}
