# Windowz — Zero to desktop

**Six apps, a window manager, and a software renderer in 8,455 bytes of WebAssembly.** Zero imports. Zero frameworks.

[**Open Windowz in your browser →**](https://windowz.kristoferlund.se/)

I saw [Chris Tate’s ocean simulation](https://x.com/ctatedev/status/2133621060654309435) and wondered what else an AI coding agent could build by writing executable bytes directly. Could it make something you could actually click, drag, resize, and play with? About half an hour of active work later, I had Windowz. The **z** is for [zerolang](https://github.com/vercel-labs/zerolang).

https://github.com/user-attachments/assets/afb89b8d-dc98-4972-a566-5ce36640ad59

[Full-size screenshot](windowz.png) · [The bytes](desktop.hex) · [Browser host](host.js)

## Try it

The packed [desktop.wasm](desktop.wasm) is checked in. Serve the directory with any static HTTP server:

```sh
git clone https://github.com/kristoferlund/windowz.git
cd windowz
python3 -m http.server 8000
```

Open [localhost:8000](http://localhost:8000). Double-click an icon or tap it on a touchscreen. Drag a title bar to move a window, double-click it to maximize, or grab an edge to resize. Drop one icon on another to swap them.

| App | Try this |
| --- | --- |
| Gallery | Flip through three pixel landscapes with the arrow keys. |
| Music Player | Play a track, drag the seek handle, and watch the spectrum respond to the audio. |
| Paint | Pick a color and draw. Resize the window and keep drawing. |
| Calculator | Type `6 * 7` and press Enter. |
| Minefield | Reveal a square. Right-click or use **Flag** to mark a suspected mine. The first reveal is safe. |
| Worm Duel | Adjust angle and power with the arrow keys, check the wind, and press Space to fire at the computer. |

## What fits in 8 KB?

The surprising part was how much the apps could share. Every window, calculator key, mine, and projectile goes through the same sprite renderer. The same layout code also answers “what did I just click?” Run it without drawing and the last overlapping control wins. That keeps the visible stacking order and the input order in sync.

The agent wrote [desktop.hex](desktop.hex) directly as WebAssembly bytes. There’s no C, Rust, or WebAssembly text source behind it. `zero pack` copies the bytes into the binary. The offsets and comments are there for readers and verification tools.

| Measured property | Result |
| --- | ---: |
| Wasm module | 8,455 bytes (8.26 KiB) |
| Functions | 40 |
| Instructions | 4,056 |
| Loops statically verified as bounded | 20 of 20 |
| Imports | 0 |
| Linear memory | 16 MiB, fixed |

**The 8,455 bytes are the executable, not the entire download.** [host.js](host.js) sends input and timing to Wasm, decodes assets, rasterizes changing text, handles audio and storage, and presents the finished pixels on one canvas. The artwork, font, and three tracks are separate files.

The module imports no browser functions. The two sides communicate through exported functions and shared access to the module’s memory. The lower 8 MiB holds state, sprites, and the Paint surface. The upper 8 MiB holds the RGBA framebuffer. You can run the window manager and game rules in Node without a browser.

## Inspect and verify

To edit the bytes, install `zero` from a release binary using the [official ocean-wasm instructions](https://github.com/vercel-labs/zerolang/tree/main/examples/ocean-wasm):

```sh
curl -fsSL https://zerolang.ai/install.sh | sh
```

From the repository root, check the hex, pack the module, verify every function, and trace a pointer release in the built-in interpreter:

```sh
zero fmt --target wasm32-browser --file desktop.hex --check
zero lint-offsets --target wasm32-browser --file desktop.hex
zero lint --target wasm32-browser --file desktop.hex
zero pack --file desktop.hex --out desktop.wasm
zero validate-wasm --wasm desktop.wasm --target wasm32-browser --require-padded
zero verify-wasm-leaf --wasm desktop.wasm --target wasm32-browser
zero trace --wasm desktop.wasm --invoke up --fuel 1000 --max-steps 16 --json
```

Commit `desktop.hex` and `desktop.wasm` together when the bytes change. The tests check that they match and exercise window switching, audio seeking, calculator operations, and both games:

```sh
node --test desktop.test.mjs
```

## License

[MIT](LICENSE) © Kristofer Lund. The bundled Jersey 10 font is licensed separately under the [SIL Open Font License 1.1](Jersey10-LICENSE.txt).
