# WebGBA

[日本語](README.ja.md)

A Game Boy Advance (GBA) player that runs in the browser, plus a development environment for homebrew games. Without installing anything, you can write a game in C, build it, run it, and share it.

Emulation uses an unmodified WebAssembly build of [mGBA](https://mgba.io/) (MPL-2.0). **No commercial ROMs or BIOS are included** (it runs on mGBA's built-in HLE BIOS). For the design background, see [docs/DESIGN.md](docs/DESIGN.md) (Japanese).

![Studio screen](docs/images/studio.png)

## Try it now

The UI is currently in Japanese.

- **Player**: <https://uraraworks.github.io/WebGBA/>
- **Studio (where you make games)**: <https://uraraworks.github.io/WebGBA/studio.html>
- **Run the sample ROM**: <https://uraraworks.github.io/WebGBA/?rom=roms/webgba-demo.gba>

The first build in the studio downloads the C compiler (about 32 MiB).

## Running locally

Requirements: Node.js 22 or later.

```sh
npm install
npm run fetch:toolchain    # fetch the C compiler used for studio builds (not tracked by git)
npm run serve              # serve web/ at http://127.0.0.1:8080/
```

`web/` is self-contained static files and can be placed on any static server. If you skip `fetch:toolchain`, everything except in-browser builds works.

| Page | Contents |
|---|---|
| `index.html` | The player itself |
| `studio.html` | Studio (for making games) |
| `embed.html` | Minimal player for embedding (for iframes) |
| `embed-sample.html` | Embedding samples (iframe / script / JS API) |
| `build.html` | In-browser C build of a single file |
| `licenses.html` | License notices |

## Usage (player)

<img src="docs/images/player.png" width="560" alt="Player screen"> <img src="docs/images/virtual-pad.png" width="170" alt="Virtual pad for phones">

- **Load a ROM**: drag and drop a .gba onto the screen, or use "Open ROM" (ROMを開く). "Run sample" (サンプルを実行) starts the bundled sample.
- **Launch by URL**: `index.html?rom=roms/webgba-demo.gba` (a ROM on another origin requires CORS permission). `&debug=1` shows FPS.
  `index.html#rom=<base64url>`, which puts the ROM itself in the URL (the format used by the studio's "Open in player" (プレイヤーで開く)), is also accepted. The same goes for `embed.html`.
- **Keyboard controls**

  | GBA | Keyboard |
  |---|---|
  | D-pad | Arrow keys |
  | A / B | X / Z |
  | L / R | A / S |
  | START | Enter |
  | SELECT | Shift / Backspace |

- **Virtual pad**: on-screen buttons for D-pad / A, B / L, R / START, SELECT.
  - Multi-touch (pressing the D-pad and A together, four fingers at once, and so on). You can slide your finger on the D-pad to change direction, in 8 directions (45° each, including diagonals). A finger is tracked until released, even if it leaves the D-pad. Sliding between buttons, as in A→B, switches the press.
  - While pressed, a button turns blue and shrinks slightly (on the D-pad, the arm in the pressed direction lights up). The buttons are translucent, and the opacity can be changed.
  - Settings (the panel's "Pad display" (パッド表示), "D-pad" (十字キー), "Placement" (配置), "Size" (サイズ) and "Opacity" (不透明度); saved in the browser's localStorage):
    | Item | Choices |
    |---|---|
    | "Pad display" (パッド表示) | "Auto" (自動) (shown on devices whose primary pointer is touch; also shown on mouse-first devices once a touch is detected) / "Always show" (常時表示) / "Hide" (非表示) |
    | "D-pad" (十字キー) | "Left" (左) / "Right" (右) (A and B go on the opposite side) |
    | "Placement" (配置) | "Auto" (自動) (below the screen on portrait displays, overlaid on the screen on landscape) / "Overlay on screen" (画面に重ねる) / "Below screen" (画面の下) |
    | "Size" (サイズ) | 60–160% |
    | "Opacity" (不透明度) | 15–100% (+40% while pressed) |
  - Can be used together with the keyboard and a gamepad. If the same button is pressed by multiple inputs, it stays pressed until all of them are released. Touching the pad does not move keyboard focus.
- **Gamepad** (Gamepad API standard mapping): right button = A / bottom button = B / LB, RB (LT, RT) = L, R / Back = SELECT / Start = START / D-pad and left stick = D-pad. When connected, its name appears in the panel.
- **Display**: scale is "Auto (integer)" (自動(整数倍)) or fixed at 1x–6x. No pixel interpolation. "Fullscreen" (フルスクリーン) also keeps integer scaling.
- **Volume and mute**: slider and mute button. Because of browser autoplay restrictions, sound starts after the first click or key press.
- **Save data**: when the game writes SRAM and the like, it is saved automatically to this browser's **localStorage** (the key is the title + game code from the ROM header, so it carries over even if you rebuild the ROM).
  "Export" (書き出し) downloads a `.sav`; "Import" (読み込み) (or dropping a .sav) loads it and restarts.
- **Save states**: one slot. "Save" (保存) and "Load" (読込). Also saved to localStorage, so it can be loaded after a reload (if over capacity, it is kept only in that tab).
- **Debug display**: FPS (number of frames in the last second), and the average and maximum frame interval (last 120 frames).

## Embedding

### iframe

```html
<iframe src="https://uraraworks.github.io/WebGBA/embed.html?rom=roms/webgba-demo.gba"
        width="480" height="350" allow="autoplay; fullscreen; gamepad" style="border:0"></iframe>
```

Query parameters: `rom` (required) / `autoplay=1` (by default it starts on click) / `controls=0` / `debug=1` / `volume=0-100` / `muted=1`.
`rom` is a URL relative to embed.html, or an absolute URL.

Virtual pad: `vpad=auto|on|off` (the old form `touch=auto|1|0` also works) / `vpadSide=left|right` / `vpadPlace=auto|overlay|below` / `vpadSize=60-160` / `vpadOpacity=15-100`.
Items specified in the query take precedence over the viewer's saved settings. Viewers can change settings from the 🎮 on the bar, and changed items are saved (while that page is displayed, the viewer's changes take precedence over the query). Settings go into the localStorage of embed.html's origin, so they are shared with a player on the same origin.
With `controls=0` there is no 🎮, so viewers cannot change the settings.

### script tag

```html
<script src="https://uraraworks.github.io/WebGBA/webgba-embed.js"></script>
<div data-webgba-rom="roms/game.gba" data-webgba-scale="2" data-webgba-autoplay="1"></div>
```

`data-webgba-rom` is resolved relative to the host page. Attributes: `data-webgba-scale` / `data-webgba-autoplay` / `data-webgba-controls="0"` / `data-webgba-vpad="on"` / `data-webgba-vpad-side` / `data-webgba-vpad-place` / `data-webgba-vpad-size` / `data-webgba-vpad-opacity`.

### JavaScript API

```js
const p = WebGBA.embed('#target', { rom: 'roms/game.gba', scale: 2, autoplay: true });
p.on('romloaded', (d) => console.log(d));       // ready / romloaded / error / pausechange / '*'
await p.call('pause');                            // resume / reset / setVolume(0.5) / setMuted(true)
await p.call('saveState'); await p.call('loadState');
await p.call('press', 'a'); await p.call('release', 'a');
const s = await p.call('getStatus');              // { fps, frames, frameMsAvg, frameMsMax, paused, rom, version }
// WebGBA.embed options: vpad: 'on', vpadSide, vpadPlace, vpadSize, vpadOpacity
await p.call('setVirtualPad', { side: 'right', size: 120 }); // change and save; returns the current settings
await p.call('getVirtualPad');                    // { settings, visible, pressed: ['a', ...] }
```

Under the hood it loads `embed.html` in an iframe and controls it with `postMessage` (`{webgba:'cmd', id, cmd, args}` → `{webgba:'reply', id, ok, result|error}`).
Each page isolates the core in an iframe, so you can place several on one page.

### Constraints when publishing

- **No special HTTP headers are required**. The core in use (`@thenick775/mgba-wasm` **1.1.1**) is a non-threaded build and does not require SharedArrayBuffer / cross-origin isolation (startup confirmed over plain HTTP with `crossOriginIsolated=false`).
- The 2.x releases of the same package (latest 2.7.1) are pthread builds and require `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. For iframe embedding, the parent page would also need to be isolated, so they are not used.
- Serve over HTTP(S) (if you open it directly via `file://`, browsers generally refuse to fetch Wasm/ROM files; untested with WebGBA).

## Studio (studio.html)

Layout: file tree on the left, tabbed editor in the center, preview (emulator) and console ("Output" (出力) / "Problems" (問題)) on the right, and a status bar at the bottom. Drag the panel borders to change width and height; sizes are saved in the browser.

- **Editor**: [Monaco Editor](https://github.com/microsoft/monaco-editor) 0.58.0 (MIT, bundled in `web/vendor/monaco/`). C highlighting, line numbers, find/replace (Ctrl+F / Ctrl+H), Ctrl+B to build and run, Ctrl+S to save immediately. A "●" on tabs and in the tree marks content not yet saved to IndexedDB, and the status bar shows the save state. If Monaco cannot be loaded, it falls back to a simple textarea editor (this fallback is not covered by automated tests).
- **Projects**: multiple files (create with "＋" in the tree, rename with ✎, delete with ✕; use `/` for folders, as in `src/x.c`; folders can also be renamed and deleted). Edits are saved automatically to **IndexedDB** after 0.5 seconds, and the last project is restored on the next launch. Switch between projects with the selector at the top; "New" (新規), "Sample" (サンプル), "Rename" (名前変更), "Delete" (削除).
- **zip**: "Export zip" (zip書き出し) writes the whole project to a zip, and "Import zip" (zip読み込み) creates a new project from a zip (a zip wrapped in a single top-level folder has its contents expanded directly to the root). zip is implemented in-house (deflate uses the browser's standard CompressionStream), and unit tests confirm that it is interoperable with Python's zipfile in both directions.
- **Bundled sample** `sprite-demo` (three .c + three .h + PNG): a 16x16 ball sprite moves with the D-pad, and A (X on the keyboard) switches to a blue palette. It opens automatically on first launch and runs as is with "▶ Build & Run" (▶ ビルド＆実行).
- **Build**: all `.c` files in the project are compiled with cc1 → as, then linked with ld together with any `.s` files (if the project has no `crt0.s` / `*.ld`, the ones in `devkit/c-min/` are used; include paths are the project root and every folder containing a .h). Logs appear in the console. Errors and warnings appear in the "Problems" (問題) tab and as squiggles in the editor; click one to jump to the line in that file. On success it runs immediately in the preview on the right (click the preview to use the keyboard controls).
- **Assets**: upload a PNG to the tree (⇪) and open it to see the original image / the conversion result (reconstructed in tile order) / the tile list / the palette. Choose the color depth (4bpp/8bpp), layout (tile / sprite WxH / background map) and transparent color, then "Import as C array" (C配列として取り込む) generates `name.c` / `name.h` in the same folder (a JS version of `tools/png2gba.py`; tested to produce byte-for-byte the same output as the Python version).
- **Sharing**:
  - "Share link" (共有リンク): turns the whole project into `studio.html#project=<base64url(deflate(JSON))>`. Opening it makes a copy as a new project marked "(shared)" (（共有）). **The limit is a 65,536-character fragment** (`MAX_FRAGMENT` in `web/js/studio/share.js`). If you exceed it, use zip. The sample was about 3,600 characters.
  - "Open in player" (プレイヤーで開く): opens the last built ROM in another tab as `index.html#rom=<base64url>`. "Embed code" (埋め込みコード): shows an iframe tag for `embed.html?autoplay=1#rom=…`. Both have the same 65,536-character limit (ROMs up to about 48 KB). For larger ROMs, download with "Save ROM" (ROM保存), put it on a server, and use `embed.html?rom=URL`.
  - The URL fragment (after `#`) is not sent to the server. It does remain in browser history and wherever you share it, though.

## Getting started with development

### 1. Bundled sample ROM (one-click run)

`web/roms/webgba-demo.gba` (956 bytes). Written for this project and generated with `tools/gbasm.js`, a mini assembler written in JS (source: `tools/samples/demo.js`, MIT).
What it does: mode 3 drawing, a square that moves with the D-pad, color change + a square wave ch1 beep on A, and a launch count saved to SRAM and shown as yellow blocks at the top of the screen (for checking the save round trip).

```sh
npm run build:roms     # regenerate (tests verify that the committed ROM matches a rebuild from source)
```

The logo area in the header is empty (Nintendo logo data is not included). It boots on mGBA's HLE BIOS, but not on real hardware or with a real BIOS. To run it on real hardware, process it with devkitPro's `gbafix`.

### 2. In-browser build (build.html)

Edit C source in `build.html` and press "Build and run" (ビルドして実行) to run **cc1 → as → ld → objcopy** inside the browser (Web Worker) and run the resulting ROM on the spot with mGBA.

- Toolchain: the Wasm build of arm-none-eabi **gcc 14.2.0 / binutils 2.42** included in the npm package `romdev-platform-gba@0.14.3`.
  The package's glue code is a Node-only build, so in the browser it is run by replacing just one spot, `ENVIRONMENT_IS_NODE=true`, with `false` at load time (the file itself is not modified). The Node build pipeline bundled in the package failed on Windows path handling, so it is not used; instead we wrote a minimal pipeline that calls each tool directly (`web/js/build/toolchain.js`).
- Configuration: no libc (`-ffreestanding`). Only our own `gba.h` / `crt0.s` / `gba.ld` in `web/devkit/c-min/`, plus libgcc. The header checksum is set in JS.
- Measurements (headless Chromium, served locally, sample `main.c`): about 1.0–1.1 seconds the first time (including fetching about 32 MiB and compiling Wasm), about 0.3 seconds from the second time on. See [docs/DESIGN.md](docs/DESIGN.md) (Japanese) for details.
- For serious development (libtonc / Butano / graphics and audio), use a local devkitPro → [templates/README.md](templates/README.md) (Japanese).

### 3. Homebrew templates

`templates/devkitpro-tonc/` (C + libtonc) and `templates/butano/` (C++ + Butano). For instructions, see [templates/README.md](templates/README.md) (Japanese). **The builds are untested because the environment they were created in had no devkitPro.**

### 4. Asset conversion (PNG → tiles/palette)

`tools/png2gba.py` (Python 3 standard library only). 4bpp/8bpp tiles, BGR555 palette, 1D reordering for sprites, tilemaps for backgrounds (with duplicate removal), C array / binary output.

```sh
python tools/png2gba.py hero.png -o source/hero --sprite 16x16
```

## Tests

```sh
npm test                   # unit tests (assembler encoding, ROM reproducibility and header, front-end pure functions, png2gba [Python])
npm run install:browser    # first time only: fetch the test Chromium into node_modules
npm run test:browser       # headless end-to-end test of the player
npm run test:studio        # headless end-to-end test of the studio (requires fetch:toolchain)
npm run test:vpad          # headless test of the virtual pad (multi-finger touch)
```

Screenshots and results from the browser tests are saved to `test-results/` (not tracked by git).

## File layout

```
web/                    static publish directory (can be hosted as is)
  index.html            player
  embed.html            embeddable player / webgba-embed.js: loader for script embedding
  embed-sample.html     embedding samples
  build.html            in-browser build
  studio.html           studio (css/studio.css)
  licenses.html         license notices
  js/studio/            studio: main.js (screen), editor.js (Monaco), project.js, store.js (IndexedDB), zip.js,
                        share.js (URL sharing), diagnostics.js (gcc log parsing), png2gba.js, assets.js, ui.js
  studio/samples/       samples bundled with the studio (sprite-demo)
  vendor/monaco/        Monaco Editor (MIT, part of min/vs)
  licenses/             GPL-3.0 full text (for the toolchain)
  js/storage.js         safe access to localStorage (memory if refused)
  js/player.js          mGBA wrapper (ROM loading, saves, states, volume, stats)
  js/input.js           keyboard/gamepad input    js/screen.js  integer scaling/fullscreen
  js/vpad.js, css/vpad.css   virtual pad (shared by index / embed)
  roms/input-test.gba   input check ROM (shows presses of 10 buttons as blocks; for testing, written for this project)
  js/app.js, embed-app.js, build-app.js        UI for each page
  js/build/             in-browser build (toolchain.js: pipeline, worker.js: Web Worker)
  devkit/c-min/         gba.h / crt0.s / gba.ld / main.c for the in-browser build
  roms/webgba-demo.gba  our own sample ROM
  vendor/mgba/          mGBA Wasm (unmodified) + MPL-2.0 full text + SHA256SUMS
  vendor/toolchain/     (not tracked by git) generated by fetch:toolchain
tools/                  gbasm.js (mini ARM assembler), samples/demo.js, build-roms.js, png2gba.py,
                        build-studio-sample.js, lib/png-encode.js
templates/              devkitPro+libtonc / Butano skeletons and a Japanese README
scripts/                serve.js, vendor-mgba.js, vendor-monaco.js, fetch-toolchain.js, install-browser.js,
                        headless-test.js, studio-test.js, vpad-test.js
tests/                  unit tests for node --test
docs/                   DESIGN.md (design notes), images/ (images for the README)
```

## License notices

- **mGBA** (emulation core): Mozilla Public License 2.0. © Jeffrey Pfau and others.
  - Bundled files: `web/vendor/mgba/mgba.js`, `mgba.wasm` — copied **unmodified** from `dist/` of npm `@thenick775/mgba-wasm@1.1.1` (built by Nicholas VanCise) (re-fetch with `npm run vendor`; SHA-256 in `web/vendor/mgba/SHA256SUMS.txt`; excluded from line-ending conversion in git).
  - Version shown at runtime: `mGBA 0.11-feature/wasm-8585-67036729f`
  - **How to get the source**: <https://github.com/thenick775/mgba/tree/feature/wasm> (the version string above corresponds to commit `67036729f`). Upstream is <https://github.com/mgba-emu/mgba>.
  - License text: `web/vendor/mgba/LICENSE-MPL-2.0.txt`. On the web it is shown in `licenses.html`, linked from the bottom of the player and from the embedded player's bar.
  - The core binary contains strings that appear to come from libpng and the 7-Zip/LZMA SDK, and the glue code uses Emscripten and SDL2. For a complete list of what is included, see the build configuration of the core's source (WebGBA has not verified the list).
- **Toolchain for in-browser builds**: GCC 14.2.0 / binutils 2.42 are GPL-3.0-or-later, and libgcc comes with the GCC Runtime Library Exception. They are not included in git, but **the public site serves them from `vendor/toolchain/`**. Where to get the source and the license texts are listed in `web/licenses.html`. If you publish elsewhere, keep this notice as well. The GPL does not extend to ROMs you build.
- **Monaco Editor** (the studio's editor): MIT. © Microsoft Corporation. `web/vendor/monaco/vs/` is an unmodified copy of `min/vs` from npm `monaco-editor@0.58.0`, excluding the TypeScript/CSS/HTML/JSON language workers and the localization resources (`npm run vendor`; the list and SHA-256 are in `web/vendor/monaco/SOURCE.txt`, the license text in `LICENSE`, and third-party notices in `ThirdPartyNotices.txt`).
- **WebGBA itself** (front end, tools, templates, sample ROM, studio samples): MIT ([LICENSE](LICENSE)).

WebGBA is an unofficial project not affiliated with Nintendo Co., Ltd. "Game Boy Advance" and its Japanese name "ゲームボーイアドバンス" are trademarks of Nintendo.

## Known limitations

- Compatibility: only two small ROMs of our own have been checked. It depends on mGBA's compatibility and is untested as WebGBA.
- The core is 1.1.1 (older than 2.x). The newer APIs in 2.x (core settings, rewind, auto save states, etc.) are not available. Audio output uses the deprecated ScriptProcessorNode (a warning appears in the console).
- The measured fps figures are from headless Chromium (Windows 11, served locally). Not measured on real browsers, mobile devices, or low-end PCs.
- Audio is automatically verified only up to "the volume is set via the API" (actual sound output and quality are unconfirmed).
- In environments where the browser refuses localStorage (some embeds, for example), saves and states are lost when the page is closed.
- localStorage is about 5 MB per origin. Saves (e.g. 32 KB) and states are stored as base64. Large states may fail to be stored (they are kept within that tab).
- If the same ROM (same header) runs simultaneously in multiple players/tabs on the same origin, they share the save and the last write wins.
- Loading a ROM from another origin with `?rom=` requires CORS permission from the server hosting it.
- The core's SDL keyboard handling is disabled and WebGBA handles key input itself. There is no UI for remapping keys yet.

### Virtual pad and gamepad limitations
- Multi-touch has only been checked with **synthetic touches sent to headless Chromium via CDP** (`Input.dispatchTouchEvent`). It has not been tried on real smartphones or tablets (iOS Safari / Android Chrome). Finger thickness, interference with OS gestures (edge swipes, three-finger gestures, etc.), and input lag are unconfirmed.
- Gamepads have only been checked with a **stub** that replaces `navigator.getGamepads`. Unconfirmed with real controllers, and layouts other than the standard mapping are not considered. No button remapping or vibration.
- Auto display is decided by CSS `(pointer: coarse)` and detection of the first touch. On devices with both touch and mouse, the pad may not appear until you touch the screen (choose "Always show" (常時表示) to be sure).
- On portrait displays, integer scaling makes the screen small (1x on a device 412px wide).
- With the "Overlay on screen" (画面に重ねる) placement, the buttons translucently cover the edges of the game screen (bottom left, bottom right, top corners, bottom center).
- The D-pad dead zone (22% of the radius) and direction boundaries (every 45°) are fixed.
- In-browser builds support only the minimal configuration without libc. `#include <stdio.h>` and the like, and libtonc, cannot be used. The approach of replacing the glue code's Node check at runtime may stop working if the toolchain version changes.
- The devkitPro / Butano template builds are untested.
- The sample ROM does not boot on real hardware because its logo area is empty.

### Studio limitations
- Operation has been checked only in headless Chromium (Firefox / Safari / the GUI in real browsers, and input with a Japanese IME, are unconfirmed).
- Builds use the same minimal no-libc configuration as in-browser builds. `.S` (preprocessed assembly) and C++ are unsupported (ignored with a warning). Libraries such as libtonc cannot be used.
- Monaco provides only syntax highlighting for C/C++ and others; there are no language features such as completion or go to definition (only Monaco's word-based completion). Language workers for JSON/CSS/HTML/TS are removed to keep things light, so those files open as plain text.
- PNGs are loaded via `createImageBitmap` (no color space conversion, no premultiplied alpha). Values of semi-transparent pixels may differ depending on the browser implementation (only opaque and fully transparent images are tested).
- Share links and `#rom=` are limited to a 65,536-character fragment. Projects are stored in IndexedDB (this browser and this origin only), so back them up with zip.
- If you edit the same project in multiple tabs at once, the content of the tab that saves last overwrites the others.
- There is no way to cancel a build and no build time limit.

## Next steps

1. Check operation and measure fps in real browsers (Chrome / Firefox / Safari, mobile), check the virtual pad on real devices (iOS Safari / Android Chrome), and check with a real gamepad.
2. A UI for remapping keys and gamepad buttons, turbo buttons, vibration (Vibration API), and an option for non-integer scaling on portrait displays.
3. Move save/state storage to IndexedDB, for multiple slots and more capacity headroom.
4. Make core 2.x (threaded build) selectable as an option, and provide instructions for serving with COOP/COEP (or coi-serviceworker).
5. Studio enhancements: linking libtonc (the archive bundled in the package) and newlib, `.S`/C++ support, audio asset conversion, incremental builds that recompile only changed files, gcc-derived completion in Monaco (such as a Wasm build of clangd), and sharing options beyond the URL limit, such as GitHub Gist integration for projects.
6. Verify the devkitPro / Butano template builds in CI (devkitPro's Docker image), and add a test that runs those ROMs headlessly in WebGBA.
7. Versioning of the embed API.
