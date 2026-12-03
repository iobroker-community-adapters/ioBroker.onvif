// Augments the globally declared ioBroker types with everything this adapter adds.
// Keep in sync with `native` in io-package.json and with admin/jsonConfig.json.
declare global {
    namespace ioBroker {
        interface AdapterConfig {
            /** ONVIF user for the discovery at the start (each camera keeps its own in the native of its device) */
            user: string;
            /** ONVIF password for the discovery at the start (encryptedNative) */
            pass: string;
            /** ID of a credential (`system.credentials.<name>`): its login and password (or key) replace user and pass */
            credentialId: string;
            /** 1.x: the password as plain text. Moved into `pass` at the first start, empty afterwards (protectedNative) */
            password?: string;
            /** Serve the snapshots without password on `serverPort` */
            activateServer: boolean;
            /** Take the ffmpeg snapshot from the main stream instead of the sub stream, even if a snapshot URL exists */
            useHighRes: boolean;
            /** Replace the port of the snapshot URL with the port of the camera (or `overwritePort`) */
            overwriteSnapshotPort: boolean;
            /** Port of the snapshot server: a number; settings saved before 1.2 have it as text */
            serverPort: number | string;
            /** Address the snapshot server listens on: "0.0.0.0" all IPv4 addresses */
            serverBind: string;
            /** web instance (e.g. "web.0", "*" all) that serves the snapshots as web extension (build/lib/web.js); "" none */
            webInstance: string;
            /** Port for the snapshot URL when `overwriteSnapshotPort` is set */
            overwritePort: number | null;
            /** URL that replaces the snapshot URL when `overwriteSnapshotPort` is set */
            overwriteUrl: string | null;
            /** IPs of cameras to ignore, separated by comma, semicolon or white space */
            ignoreIps: string;
            /** Manual search: first IP; only the settings use it, they send it with the message `manualSearch` */
            startIp: string;
            /** Manual search: last IP */
            endIp: string;
            /** Manual search: the ports to try, separated by comma */
            port: string;
        }
    }
}

// this is required so the above AdapterConfig is found by TypeScript / type checking
export {};
