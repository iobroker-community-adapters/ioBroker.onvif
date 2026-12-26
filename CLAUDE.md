# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`iobroker.onvif` connects ONVIF IP cameras to ioBroker. It finds them (WS-Discovery at the start, or a manual
IP/port range search from the settings), logs in, creates one device per camera with its infos, stream and snapshot
URLs, writes the events of the camera (motion, tampering, ...) into states, takes snapshots and moves PTZ cameras to
presets. The camera protocol is done by the npm package `onvif` (callback API).

TypeScript (CommonJS output). Sources live in `src/`, the published/runnable code is the compiled `build/`
(`package.json` `main` is `build/main.js`). `build/` is gitignored — always run the build before starting the
adapter or the tests.

## Commands

```bash
npm run build                             # tsc -p tsconfig.build.json  -> build/
npm run watch                             # same in watch mode
npm run build:wc                          # web component: src-webcomponents -> admin/webcomponents (committed)
npm run lint:wc                           # eslint + tsc of src-webcomponents (own config, ignored by npm run lint)
npm run check                             # type check only (tsconfig.json, noEmit)
npm run lint                              # eslint (@iobroker/eslint-config, flat config)
npx eslint -c eslint.config.mjs --fix src # autofix + prettier formatting

npm run test:unit                         # mocha test/test*.js against build/main.js (build first!)
npm run test:package                      # validates package.json / io-package.json / admin JSON (fast)
npm run test:integration                  # starts a real js-controller + adapter instance
npm run translate                         # translate-adapter, admin/i18n/en.json is the reference
npm run release-patch                     # @alcalzone/release-script, moves README changelog into io-package news
```

There is deliberately **no `prepare` script** — `npm ci`/`npm install` does not build. Because `build/` is neither
committed nor built on install, `common.nogit` is `true` in `io-package.json`: the adapter can only be installed
from npm, not from GitHub. The integration test requires that **no** js-controller is running on the machine.

TypeScript stays on 6.x (`dependabot.yml` ignores its majors): TypeScript 7 has no JavaScript API, and
typescript-eslint, which `@iobroker/eslint-config` uses, needs it.

## Architecture

| Path | Content |
| --- | --- |
| `src/main.ts` | the adapter: one exported `Onvif extends utils.Adapter` class, plus `HELP`/`COMMANDS` |
| `src/lib/deviceManagement.ts` | `OnvifDeviceManagement` (dm-utils): cards, details, actions; calls public methods of `Onvif` |
| `src/lib/i18n.ts` | `t(key)`: a text of `admin/i18n` in all languages, for the device manager |
| `src/lib/types.ts` | `DeviceNative` (native of a camera device), `Login`, `OnvifCam` (Cam + watchdog fields), events, messages |
| `src/lib/utils.ts` | `maskPassword`, IP range helpers (`generateRange`, `toLong`, `fromLong`) |
| `src/lib/adapter-config.d.ts` | augments `ioBroker.AdapterConfig` |
| `admin/jsonConfig.json` | the settings, tabs "Discovery", "Snapshots" and "Cameras" (`deviceManager`); `"i18n": true` with the flat `admin/i18n/<lang>.json` (key = English text); `test/testDeviceManagement.js` checks that every text has a translation |
| `src/lib/web.ts` | web extension (`common.webExtension`), runs in the process of **web**: `/<onvif instance>/<device id>` → `getSnapshotDataUrl` |
| `src-webcomponents/` | the web component `<iob-onvif-camera>` (own package.json, Vite, plain DOM): `camera.ts` element, `ptz.ts` controls, `manifest.ts` + `manifestWords.ts` (build only), `i18n.ts`, `styles.ts` |
| `admin/webcomponents/` | its build output `onvif-camera.js` + manifest `onvif-camera.json`, **committed**, listed in `common.webComponents`: rebuild with `npm run build:wc` after a change of the sources |
| `admin/live.html`, `admin/live.js` | live view in the DM details (iframe): one `getSnapshotDataUrl` after the other via the socket of admin; with `ptz=1` PTZ controls that send `ptz` |

`src/lib/adapter-config.d.ts` is hand-maintained and must be kept in sync with `native` in `io-package.json` **and**
with `admin/jsonConfig.json` — nothing generates it. `startIp`/`endIp`/`port` are only used by the settings: they
are sent with the message `manualSearch`.

### Cameras

- Device id: `<hostname>_<port>` with `.` → `_`. `native` (`DeviceNative`) holds ip, port, hostname, user,
  password (or `credentialId`) and the snapshot/stream URLs; it is what `onReady` reconnects with. Each camera keeps
  its own credentials — `config.user`/`pass`/`credentialId` are only used for the discovery.
- Passwords: in the object the camera password is encrypted (`encrypted: true`, `storedNative()`), empty with a
  `credentialId`; `readDeviceNative()` decrypts it or reads the credential. Stream URLs are stored without login,
  `streamUrlWithLogin()` adds it for ffmpeg. Natives without `encrypted` are 1.x (plain text, login inside the stream
  URLs) and are migrated there. The settings password is `pass` (`encryptedNative`); the 1.x plain text `password` is
  moved into it by `migrateSettingsPassword()` (updateConfig, restart). A new attribute on purpose: plain text and
  encrypted values cannot be told apart with every system secret. A change of a credential in use restarts.
  A password that cannot be decrypted (another system secret) is kept in memory as `undecryptable`: `storedNative()`
  writes it back unchanged until a new one is entered, and the camera is not contacted meanwhile.
- `this.devices` maps hostname (and after a reconnect also the IP) → `OnvifCam`; `this.deviceNatives` maps device
  id → native. Remote commands look the camera up by `native.ip`.
- `fetchCameraInfos()` reads everything from the camera and writes it with `json2iob` under `infos.*`, `general.*`,
  creates the device, its channels, `connection` and the `remote.*` buttons. It runs at every start and on
  `remote.Refresh`.

### Events and watchdog

Attaching the first `event` listener starts the pull-point loop of the `onvif` library. Every event becomes
`events.<topic>` (topic after `:` with `.` → `_`, simple items with several values get `_<name>`). A single source
item gets `_<name>` too if the data has a single value: that one owns `events.<topic>`. Objects are written only when
they are new or their type changes, not with every event; a `mixed` left by 2.1.0 is corrected with the first event.

The library's pull loop dies silently on errors it does not retry (camera reboot). `checkCameras()` runs every 30 s
and rebuilds a camera (`rebuildCamera()`: new `Cam`, new listeners) when it was silent > 100 s, or > 20 s after a
non-retryable error. Errors in `RETRY_ERROR_CODES` are churn the library recovers from by itself: they are only
logged at debug level and do not take `connection` down. `unloaded` stops a rebuild that is in flight.

Refused logins (`isLoginError()`: 401, "not authorized", Reolink's "device is locked ...") are never retried at that
pace: every request is one more wrong login, and Reolink stays locked as long as they come. `loginRejected()` blocks
the camera for 5 min, doubled after each new refusal up to 60 min (`loginBlocked`); meanwhile `checkCameras()`, the
snapshots and the event loop leave it alone, and `connection` is false. `fetchCameraInfos()` stops at the first refused
request (`stopOnLoginError`) and then returns `undefined` without writing anything: discovery, manual search and the DM
do not create such a camera. At the start the infos are read before the event loop is attached; a camera that was not
read yet (`infosRead`) reads them after its first successful rebuild. `changeLogin()` clears the block, tries at once and
tells the DM whether the camera accepted it. connect() of the library reports refused media requests only as
`warning`: `initDevice()` collects them in `cam.loginError`. A SOAP fault is a `rawResponse` too, so only status < 400
counts as an answer.

### Snapshots

`getSnapshot(id)` shares a running request and reuses a finished one for 500 ms from its start
(`snapshotRequests`, a `WeakMap` keyed by the native object, so a replaced native gets a new entry). Failures are
not cached. With a snapshot URL (and without `useHighRes`) it uses `urllib` with Basic auth and retries with Digest
on 401; otherwise ffmpeg grabs one frame from the RTSP stream (sub stream, or main stream with `useHighRes`), with a
15 s timeout. `fluent-ffmpeg` and the ffmpeg/ffprobe installers are loaded on first use with `require()`.

The optional HTTP server (`activateServer`, `serverPort`, `serverBind`) serves `/<device id>` without password.
The web extension (`src/lib/web.ts`, loaded by web if `native.webInstance` is its namespace or `*`; `""` = off) serves
the same under `/<onvif instance>/<device id>` of web. It runs in the process of web with web's `adapter`, so it cannot
call `getSnapshot()`: it checks `alive` (a message to a stopped instance would be handled at its next start) and sends
`getSnapshotDataUrl`. It imports nothing at runtime: keep it that way, web `require()`s it from the onvif package.
`common.declareUsedResources: true`: with js-controller 8 (`supportsFeature('CONTROLLER_USED_RESOURCES')`) the adapter
registers that port itself as `tcpPort` once it listens, and checks it before. Without the flag the controller would
derive a port from `native.port`, which here is the list of ports of the manual search. The registry API is not in
`@iobroker/types` 7: `UsedResourcesApi` in `types.ts` covers the two calls used.

### PTZ

`native.ptz` is set when the library found a PTZ service (`cam.uri.ptz`). Such a camera gets the states
`remote.ptzLeft` ... `remote.ptzSetPreset`, and the DM passes `ptz=1` to the live view. Everything goes through
`ptz(message)` (message `ptz`, the states, `remote.gotoPreset`/`gotoHomePosition`): `ContinuousMove` with only the
axes that move (some cameras refuse pan/tilt and zoom in one request), stopped by a timer after `time` (default 1 s,
at most 10 s). The same move again only renews the timer: the live view sends it every 400 ms while a button is
held, so a closed page stops the camera within a second. The library puts preset names and tokens into the XML as
they are: `xmlEscape()`. `remote.gotoPreset` gets the presets as `common.states` (replaced, not merged).
`native.ptzHome` is false when GetNodes says no node has a home position (Reolink refuses GotoHomePosition with a bare
SOAP fault): `home` is refused then, and the answer to `presets` carries `home: false`, from which the live view and
the web component hide their home button.

### Device manager camera

The card of a connected camera carries controls with camera roles of dm-utils (>= 3.3): `link.camera` (picture via
`getSnapshotDataUrl()`; `refreshInterval` 0 for ffmpeg cameras), `button.camera.*` and `level.camera.ptz` (presets from
`remote.gotoPreset` `common.states`) for a PTZ camera, and `sensor.*` for the boolean `events.*` states, mapped by topic
(`EVENTS` in deviceManagement.ts: PeopleDetect → person, Visitor → doorbell, CellMotionDetector before MotionAlarm,
Non_Motor_VehicleDetect skipped). New GUIs show the picture with the events and open a big view with PTZ; older GUIs
ignore `role`, so `customInfo` keeps the `imageSendTo` picture. PTZ goes through `ptzButton()`: `true` = one step of
`remote.ptzStep`, again within a second (a held button repeats every 400 ms) = 1 s more, `false` = stop.

### Web component

`<iob-onvif-camera>` (`@iobroker/web-components`, base class `IobWebComponent`) runs in the browser of the host
(vis-2, devices, Aura, admin) with the host's socket. Setting `camera` is the device `onvif.<n>.<id>`. It polls
`getSnapshotDataUrl` (next request `pollingInterval` after the answer; paused off screen, on a hidden page and while
its dialog polls with `pollingIntervalFull`), shows a hint from `system.adapter.<instance>.alive` and
`<id>.connection`, and treats a camera as PTZ when the object `<id>.remote.ptzLeft` exists. The controls send `ptz`
(`move` with `time: 1000` every 400 ms while held, `stop` on release, `home`, `preset`, `presets`); in `editMode`
nothing is sent. It imports nothing at runtime (one module, no React). `test/testWebComponent.js` checks the manifest,
the module and that the messages, PTZ actions and states it uses exist in `build/main.js`: renaming one of them
breaks the component.

### Messages

`help` answers `HELP` and `COMMANDS` for AI agents. `dm:*` messages are answered by dm-utils itself.
`getSnapshotDataUrl` and `ptz` always answer (data URL or `''`; `{result}` or `{error}`): `imageSendTo` and `live.js` wait for them. **Keep them in sync with `onMessage`**: `test/testHelp.js` reads
the `obj.command === '...'` comparisons out of `build/main.js` between `async onMessage(` and `async onStateChange(`,
so keep that form and that method order.

### Tests

`test/testSnapshot.js` and `test/testHelp.js` run `build/main.js` in a `vm` context with a stubbed `require`. A new
import in `src/main.ts` must be added to the `modules` map of both tests, otherwise they fail with
"Unexpected dependency" (`./lib/deviceManagement` is stubbed there). `test/testDeviceManagement.js` loads
`build/lib/deviceManagement.js` with the real dm-utils and a fake adapter, and checks that every `t('...')` key and every
language file is complete. `test/testWeb.js` runs `build/lib/web.js` with a fake app and web adapter.
`test/testWebComponent.js` reads `admin/webcomponents/` (no DOM: the element itself is not run). The CI runs them as `test:unit` after the build (`build: true`).

### Kept from the JS version on purpose

- `cleanOldVersion()` deletes **all** objects of the instance when the state `oldVersionCleaned` is missing (the
  1.0.0 migration). Do not delete that state.
- `getSnapshotUri({ ProfileToken })`: the library reads `profileToken`, so every profile gets the snapshot URL of the
  active source. Fixing it can change `native.snapshotUrl` of existing cameras.
- `deviceProfiles.reverse()` reorders the array that is written to `infos.deviceProfiles`.
- In the discovery scopes a repeated key becomes `[key, value]` instead of `[firstValue, value]` (only logged).
- `serverPort` was saved as text by older settings; `listen()` takes a numeric string as a port.
- PTZ commands (`gotoPreset`, `gotoHomePosition`, `continuousMove`, `stop` ...) do not pass a profile token: the library
  uses its active source.

## Release flow

Changelog lives in `README.md` under the `### **WORK IN PROGRESS**` placeholder comment; `release-script` (config in
`.releaseconfig.json`) moves it into `io-package.json` `common.news`. CI (`.github/workflows/test-and-release.yml`)
type-checks, lints and runs `test:package`, then builds and runs `test:unit` and `test:integration` on Node
22/24/26 × Linux/Windows/macOS, and publishes to npm on version tags.
