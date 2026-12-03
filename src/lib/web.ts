/**
 * Web extension of onvif. It runs in the process of ioBroker.web, not in the one of onvif, and serves the snapshots
 * of the cameras under `/<onvif instance>/<device id>` of web, e.g. `https://iobroker:8082/onvif.0/192_168_0_1_80`,
 * with the HTTPS and the login of web. web loads it if `native.webInstance` names the web instance or is `*`.
 *
 * The picture comes from the onvif instance with the message `getSnapshotDataUrl`: that needs no port and works also
 * if onvif runs on another host. Only the onvif instance talks to the cameras and knows their passwords.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

/** what this extension uses of the express app of web */
interface ExtensionApp {
    use(path: string, handler: (req: IncomingMessage, res: ServerResponse) => void): unknown;
}

/** a request to the onvif instance that is waiting for its answer */
interface PendingRequest {
    timer: ReturnType<typeof setTimeout>;
    fail: (error: Error) => void;
}

/** an answer that says why there is no picture */
class HttpError extends Error {
    constructor(
        public readonly status: number,
        message: string,
    ) {
        super(message);
    }
}

export default class OnvifWebExtension {
    /** ms to wait for the onvif instance: a browser waits on the other end, and ffmpeg itself gives up after 15 s */
    public static messageTimeout = 20_000;

    /**
     * web may stop this object and start a new one when the settings of onvif change, instead of restarting
     * itself: `unload()` gives back every timer, and web drops the route by itself.
     */
    public readonly supportsHotReload = true;

    private readonly adapter: ioBroker.Adapter;
    /** the onvif instance, e.g. "onvif.0" */
    private readonly namespace: string;
    private readonly pending = new Set<PendingRequest>();
    private unloaded = false;

    /**
     * @param _server the http(s) server of web
     * @param _webSettings secure, port, ... of web
     * @param adapter the web instance (not onvif!)
     * @param instanceSettings the instance object of onvif
     * @param app the express app of web
     */
    constructor(
        _server: unknown,
        _webSettings: unknown,
        adapter: ioBroker.Adapter,
        instanceSettings: ioBroker.InstanceObject | undefined,
        app: ExtensionApp,
    ) {
        this.adapter = adapter;
        this.namespace = instanceSettings?._id ? instanceSettings._id.substring('system.adapter.'.length) : 'onvif.0';
        adapter.log.info(`Install extension on /${this.namespace}/<camera>`);
        app.use(`/${this.namespace}`, (req, res) => void this.answer(req, res));
    }

    unload(): Promise<void> {
        this.unloaded = true;
        for (const request of [...this.pending]) {
            request.fail(new HttpError(503, 'The extension was stopped'));
        }
        return Promise.resolve();
    }

    private async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
        try {
            const id = this.cameraId(req.url || '');
            const alive = await this.adapter.getForeignStateAsync(`system.adapter.${this.namespace}.alive`);
            // a message to a stopped instance is never answered, and it would be handled at its next start
            if (!alive?.val) {
                throw new HttpError(503, `${this.namespace} is not running`);
            }
            const url = await this.request(id);
            const comma = typeof url === 'string' && url.startsWith('data:image/') ? url.indexOf(',') : -1;
            if (comma === -1) {
                // no picture: an unknown camera, or one that is not connected or did not answer
                const obj = await this.adapter.getForeignObjectAsync(`${this.namespace}.${id}`);
                throw obj?.type === 'device'
                    ? new HttpError(502, 'No picture from the camera')
                    : new HttpError(404, 'No camera found');
            }
            const dataUrl = url as string;
            res.writeHead(200, {
                'Content-Type': dataUrl.substring('data:'.length, comma).split(';')[0],
                // vis and the browsers shall ask again for every picture
                'Cache-Control': 'no-store',
            });
            res.end(Buffer.from(dataUrl.substring(comma + 1), 'base64'));
        } catch (error) {
            const status = error instanceof HttpError ? error.status : 500;
            if (status === 500) {
                this.adapter.log.warn(`${this.namespace}: cannot answer ${req.url}: ${(error as Error).message}`);
            }
            if (!res.headersSent) {
                res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
            }
            res.end((error as Error).message);
        }
    }

    /**
     * The device id from the path below `/<onvif instance>`, e.g. "/192_168_0_1_80?ts=1" (vis adds a query)
     *
     * @param url the URL below the mount point
     */
    private cameraId(url: string): string {
        let id: string;
        try {
            id = decodeURIComponent(url.split('?')[0].replace(/^\/+|\/+$/g, ''));
        } catch {
            throw new HttpError(400, 'Invalid camera');
        }
        if (!id) {
            throw new HttpError(404, `Use /${this.namespace}/<camera>, e.g. /${this.namespace}/192_168_0_1_80`);
        }
        // a device id has no dots: nothing below the camera and no other object
        if (/[./\\*?\s]/.test(id)) {
            throw new HttpError(400, 'Invalid camera');
        }
        return id;
    }

    /**
     * The answer of `getSnapshotDataUrl`: a data URL, or '' if there is no picture
     *
     * @param id the device id
     */
    private request(id: string): Promise<unknown> {
        return new Promise((resolve, reject) => {
            if (this.unloaded) {
                reject(new HttpError(503, 'The extension was stopped'));
                return;
            }
            // filled below: finish() needs it, and it needs finish()
            const request = {} as PendingRequest;
            const finish = (error: Error | null, answer?: unknown): void => {
                if (!this.pending.delete(request)) {
                    return;
                }
                clearTimeout(request.timer);
                if (error) {
                    reject(error);
                } else {
                    resolve(answer);
                }
            };
            request.fail = error => finish(error);
            request.timer = setTimeout(
                () => finish(new HttpError(504, `No answer from ${this.namespace}`)),
                OnvifWebExtension.messageTimeout,
            );
            this.pending.add(request);
            try {
                this.adapter.sendTo(this.namespace, 'getSnapshotDataUrl', { id }, answer => finish(null, answer));
            } catch (error) {
                finish(error as Error);
            }
        });
    }
}
