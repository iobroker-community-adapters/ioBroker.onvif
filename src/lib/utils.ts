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
