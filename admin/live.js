/* global io */
'use strict';

// Live view of a camera for the device manager (details of a camera): asks the instance for one snapshot after the
// other (message getSnapshotDataUrl) via the socket of admin and shows them. Parameters: instance, id and pause (ms
// between two pictures, default 200). The page stops while it is not visible.
(function () {
    const params = new URLSearchParams(window.location.search);
    const instance = params.get('instance') || 'onvif.0';
    const id = params.get('id') || '';
    const pause = Math.max(0, parseInt(params.get('pause') || '', 10) || 200);
    const picture = document.getElementById('picture');
    const status = document.getElementById('status');

    // like the settings pages of admin: the socket is at the root of admin, also behind a reverse proxy
    const parts = window.location.pathname.split('/');
    parts.splice(-3);
    const socket = io.connect('/', { path: `${parts.join('/')}/socket.io` });

    /** a request or the pause after it is running */
    let busy = false;
    let frames = 0;
    let since = Date.now();

    function request() {
        if (document.hidden) {
            busy = false;
            return;
        }
        busy = true;
        let answered = false;
        // no answer at all: the instance is not running or the connection was lost
        const timer = setTimeout(() => done(''), 20000);

        function done(result) {
            if (answered) {
                return;
            }
            answered = true;
            clearTimeout(timer);
            if (typeof result === 'string' && result.startsWith('data:image/')) {
                picture.src = result;
                frames++;
                const seconds = (Date.now() - since) / 1000;
                if (seconds >= 3) {
                    status.textContent = `${(frames / seconds).toFixed(1)} fps`;
                    frames = 0;
                    since = Date.now();
                } else if (status.textContent.startsWith('⚠') || status.textContent === '…') {
                    status.textContent = '';
                }
                setTimeout(request, pause);
            } else {
                status.textContent = '⚠ no picture';
                setTimeout(request, 3000);
            }
        }

        socket.emit('sendTo', instance, 'getSnapshotDataUrl', { id }, done);
    }

    function start() {
        if (!busy) {
            request();
        }
    }

    // a message sent before the connection is established is queued by the socket
    socket.on('connect', start);
    document.addEventListener('visibilitychange', start);
    picture.addEventListener('click', () => {
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
        } else if (picture.requestFullscreen) {
            picture.requestFullscreen().catch(() => {});
        }
    });
    start();
})();
