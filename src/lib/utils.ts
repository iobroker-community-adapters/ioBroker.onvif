/** Replaces all characters of a password but the first and the last one with "*" for the log */
export function maskPassword(password: string | undefined): string | undefined {
    if (!password) {
        return password;
    }
    let replaced = password.replace(/./g, '*');
    // use first and last character of password
    replaced = password.charAt(0) + replaced.substring(1, replaced.length - 1) + password.charAt(password.length - 1);
    return replaced;
}

/**
 * The camera refused user and password, or it is locked because of too many wrong logins (Reolink: "The device is
 * locked because of entering wrong username/password many times"). Every further request is one more wrong login.
 *
 * @param error an error of the onvif library, or the text of its "warning" event
 */
export function isLoginError(error: unknown): boolean {
    return /\b401\b|not ?authori[sz]ed|authenticat|wrong user ?name|password|device is locked/i.test(errorText(error));
}

/**
 * Some cameras refuse a login with an HTML page ("Access Error: 401 -- Unauthorized"), which the onvif library reports
 * only as "Wrong ONVIF SOAP response": the 401 is added to the message, so that `isLoginError` knows it.
 *
 * @param error the error the library passed to the callback
 * @param xml the answer of the camera, the third argument of the callback
 */
export function withLoginHint<T>(error: T, xml: unknown): T {
    if (
        error &&
        typeof error === 'object' &&
        'message' in error &&
        typeof xml === 'string' &&
        !isLoginError(error) &&
        /\b401\b|unauthori[sz]ed/i.test(xml)
    ) {
        error.message = `${String(error.message)} (401 Unauthorized)`;
    }
    return error;
}

/**
 * Whether a PTZ camera has a home position, from its PTZ nodes (GetNodes): one node with HomeSupported is enough.
 * `undefined` when the nodes do not say: then the home position is offered and the camera decides.
 *
 * @param nodes the nodes by token, as the onvif library gives them
 */
export function ptzHomeSupported(nodes: unknown): boolean | undefined {
    if (!nodes || typeof nodes !== 'object') {
        return undefined;
    }
    let supported: boolean | undefined;
    for (const node of Object.values(nodes)) {
        const home = node && typeof node === 'object' ? (node as { homeSupported?: unknown }).homeSupported : undefined;
        if (home === true) {
            return true;
        }
        if (home === false) {
            supported = false;
        }
    }
    return supported;
}

/**
 * The message of an error (also of one from another realm, where `instanceof Error` fails), or the text itself;
 * '' for anything else.
 *
 * @param error an error, a text or nothing
 */
export function errorText(error: unknown): string {
    if (typeof error === 'string') {
        return error;
    }
    if (error && typeof error === 'object' && 'message' in error) {
        return String(error.message);
    }
    return '';
}

/**
 * A text for an XML element: the onvif library puts preset names and tokens into its requests as they are.
 *
 * @param text the text
 */
export function xmlEscape(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// toLong taken from NPM package 'ip'
export function toLong(ip: string): number {
    let ipl = 0;
    ip.split('.').forEach(octet => {
        ipl <<= 8;
        ipl += parseInt(octet);
    });
    return ipl >>> 0;
}

// fromLong taken from NPM package 'ip'
export function fromLong(ipl: number): string {
    return `${ipl >>> 24}.${(ipl >> 16) & 255}.${(ipl >> 8) & 255}.${ipl & 255}`;
}

/** All IPv4 addresses from startIp to endIp (in either order), both included */
export function generateRange(startIp: string, endIp: string): string[] {
    let startLong = toLong(startIp);
    let endLong = toLong(endIp);
    if (startLong > endLong) {
        const tmp = startLong;
        startLong = endLong;
        endLong = tmp;
    }
    const rangeArray: string[] = [];
    for (let i = startLong; i <= endLong; i++) {
        rangeArray.push(fromLong(i));
    }
    return rangeArray;
}
