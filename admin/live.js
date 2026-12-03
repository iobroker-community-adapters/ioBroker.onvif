/* global io */
'use strict';

// Live view of a camera for the device manager (details of a camera): asks the instance for one snapshot after the
// other (message getSnapshotDataUrl) via the socket of admin and shows them. Parameters: instance, id, pause (ms
// between two pictures, default 200) and ptz=1 (controls of a PTZ camera, message ptz). The page stops while it is
// not visible.
(function () {
    const params = new URLSearchParams(window.location.search);
    const instance = params.get('instance') || 'onvif.0';
    const id = params.get('id') || '';
    const pause = Math.max(0, parseInt(params.get('pause') || '', 10) || 200);
    const stage = document.getElementById('stage');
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
        } else if (stage.requestFullscreen) {
            // the stage: the controls stay visible
            stage.requestFullscreen().catch(() => {});
        }
    });
    start();

    if (params.get('ptz') === '1') {
        initPtz();
    }

    /** the controls of a PTZ camera: they send the message ptz */
    function initPtz() {
        const panel = document.getElementById('ptz');
        const speed = document.getElementById('speed');
        const presets = document.getElementById('presets');
        panel.hidden = false;

        function send(message, callback) {
            socket.emit('sendTo', instance, 'ptz', { ...message, id }, answer => {
                if (answer && answer.error) {
                    status.textContent = `⚠ ${answer.error}`;
                }
                if (callback) {
                    callback(answer);
                }
            });
        }

        // A move lasts 1 s on the instance and is renewed while the button is held: if the page is closed or the
        // connection is lost, the camera stops by itself.
        let repeat = null;
        let activeButton = null;
        function startMove(vector, button) {
            stopMove(false);
            const factor = parseFloat(speed.value) || 0.5;
            const [x, y, zoom] = vector.map(value => value * factor);
            const move = () => send({ action: 'move', x, y, zoom, time: 1000 });
            move();
            repeat = setInterval(move, 400);
            activeButton = button || null;
            if (activeButton) {
                activeButton.classList.add('active');
            }
        }
        function stopMove(sendStop = true) {
            if (!repeat) {
                return;
            }
            clearInterval(repeat);
            repeat = null;
            if (activeButton) {
                activeButton.classList.remove('active');
                activeButton = null;
            }
            if (sendStop) {
                send({ action: 'stop' });
            }
        }

        for (const button of panel.querySelectorAll('button[data-move]')) {
            const vector = button.dataset.move.split(',').map(Number);
            button.addEventListener('pointerdown', event => {
                event.preventDefault();
                startMove(vector, button);
                try {
                    // the release comes to the button even when the pointer left it meanwhile
                    button.setPointerCapture(event.pointerId);
                } catch {
                    // a pointer the browser does not know: pointerup ends the move
                }
            });
            button.addEventListener('pointerup', () => stopMove());
            button.addEventListener('pointercancel', () => stopMove());
            button.addEventListener('lostpointercapture', () => stopMove());
        }
        const home = document.getElementById('home');
        // false when the adapter says with the presets that the camera has none (e.g. Reolink)
        let hasHome = true;
        home.addEventListener('click', () => hasHome && send({ action: 'home' }));
        window.addEventListener('blur', () => stopMove());
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                stopMove();
            }
        });

        const keys = {
            ArrowUp: [0, 1, 0],
            ArrowDown: [0, -1, 0],
            ArrowLeft: [-1, 0, 0],
            ArrowRight: [1, 0, 0],
            '+': [0, 0, 1],
            '-': [0, 0, -1],
        };
        document.addEventListener('keydown', event => {
            if (event.target === presets) {
                return;
            }
            if (keys[event.key]) {
                event.preventDefault();
                if (!event.repeat) {
                    startMove(keys[event.key]);
                }
            } else if (event.key === 'Home' && hasHome) {
                send({ action: 'home' });
            }
        });
        document.addEventListener('keyup', event => {
            if (keys[event.key]) {
                stopMove();
            }
        });

        function loadPresets() {
            send({ action: 'presets' }, answer => {
                const list = answer && Array.isArray(answer.result) ? answer.result : [];
                presets.length = 1;
                for (const preset of list) {
                    const option = document.createElement('option');
                    option.value = preset.token;
                    option.textContent = preset.name;
                    presets.appendChild(option);
                }
                presets.hidden = !list.length;
                hasHome = !answer || answer.home !== false;
                // keeps its place in the pad
                home.style.visibility = hasHome ? '' : 'hidden';
            });
        }
        presets.addEventListener('change', () => {
            if (presets.value) {
                send({ action: 'preset', preset: presets.value });
            }
            presets.value = '';
        });
        socket.on('connect', loadPresets);
        loadPresets();
    }
})();
