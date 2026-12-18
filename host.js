// Browser devices for the import-free module: bitmap uploads, display, clock,
// pointer/keyboard events and audio. All layout and hit testing live in Wasm.
const canvas = document.querySelector("canvas");
const screen = canvas.getContext("2d", { alpha: false });
const error = document.querySelector("output");

async function image(name) {
  const img = new Image();
  img.src = `${name}.png`;
  await img.decode();
  return img;
}

// Local object URLs remain seekable even on static hosts without byte ranges.
async function loadTrack(name) {
  const response = await fetch(`${name}.mp3`);
  if (!response.ok) throw Error(`Missing track: ${name}`);
  return URL.createObjectURL(await response.blob());
}

async function boot() {
  const [binary, atlas, sheet, meadow, sunset, moon, font, tracks] = await Promise.all([
    fetch("desktop.wasm").then(r => r.arrayBuffer()),
    fetch("sprites.json").then(r => r.json()),
    image("sprites"), image("meadow"), image("sunset"), image("moon"),
    new FontFace("Jersey", "url(Jersey10.ttf)").load(),
    Promise.all(["lunar", "daydream", "golden"].map(loadTrack))
  ]);
  document.fonts.add(font);
  const { instance } = await WebAssembly.instantiate(binary);
  const vm = instance.exports;
  const ram = vm.memory.buffer;
  const state = new Int32Array(ram, 0, 256);
  const table = new Uint32Array(ram, 1024, 1024);
  const readout = new Float64Array(ram, 0x1700, 2);
  const calc = new Int32Array(ram, 0x1710, 3);
  const mines = new Int32Array(ram, 0x1800, 4);
  const duel = new Int32Array(ram, 0x1980, 11);
  crypto.getRandomValues(state.subarray(251, 252));
  const shortcuts = Array.from({ length: 6 }, (_, i) => {
    const offset = (i + 1) * 32 + 8;
    return state.subarray(offset, offset + 3);
  });
  function iconLayout(save) {
    const key = `windowz.icons.${canvas.width}x${canvas.height}`;
    try {
      if (save) {
        localStorage.setItem(key, JSON.stringify(shortcuts.map(icon => [...icon])));
        return;
      }
      const positions = JSON.parse(localStorage.getItem(key));
      shortcuts.forEach((icon, i) => {
        const saved = positions?.[i];
        if (saved?.length === 3 && saved[2] === 1 && saved.every(Number.isInteger)) icon.set(saved);
        else icon.fill(0);
      });
    } catch { /* Storage is optional; the live layout stays in Wasm. */ }
  }
  const work = document.createElement("canvas");
  const ctx = work.getContext("2d", { willReadFrequently: true });

  // The blitter uses binary transparency. Resolve antialiased glyph edges
  // here so the hot loop only needs a single zero test per texel.
  let next = 8192;
  function upload(id, src, [x, y, w, h] = [0, 0, src.width, src.height]) {
    work.width = w;
    work.height = h;
    ctx.drawImage(src, x, y, w, h, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const texels = new Uint32Array(data.buffer);
    for (let i = 0; i < texels.length; ++i) {
      texels[i] = data[4 * i + 3] < 110 ? 0 : texels[i] | 0xff000000;
    }
    if (next + data.length > 0x700000) throw Error("Sprite memory full");
    new Uint8Array(ram, next, data.length).set(data);
    table.set([next, w, h], 4 * id);
    next += data.length;
  }
  upload(0, meadow);
  upload(1, sunset);
  upload(2, moon);
  table.copyWithin(12, 0, 4);
  for (const [id, rect] of Object.entries(atlas.rects)) upload(+id, sheet, rect);
  table.set([0x700000, 384, 240], 4 * 39);
  new Uint32Array(ram, 0x700000, 384 * 240).fill(0xffffffff);
  atlas.colors.forEach((rgb, i) => {
    const [r, g, b] = rgb.match(/../g).map(s => parseInt(s, 16));
    state[224 + i] = 0xff000000 | (b << 16) | (g << 8) | r;
  });

  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
  // Rasterize variable-length text only when it changes. The module positions
  // the resulting sprites with the same transform as the buttons and hit boxes.
  const labels = new Map();
  function label(id, value, draw) {
    if (value === labels.get(id)) return;
    labels.set(id, value);
    const rect = atlas.rects[id];
    work.width = rect[2];
    work.height = rect[3];
    ctx.drawImage(sheet, ...rect, 0, 0, work.width, work.height);
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    draw();
    const data = ctx.getImageData(0, 0, work.width, work.height).data;
    new Uint8Array(ram, table[4 * id], data.length).set(data);
  }
  function updateLabels() {
    const time = clock.format(new Date());
    label(50, time + state[17], () => {
      ctx.drawImage(sheet, ...atlas.rects[state[17] ? 36 : 35], 4, 1, 32, 34);
      ctx.font = "20px Jersey";
      ctx.fillStyle = "#171937";
      ctx.fillText(time, 71, 19);
    });
    if (state[132] === 1) {
      const format = n => Number.isFinite(n) ? String(+n.toPrecision(12)) : "Error";
      const op = ["+", "-", "x", "/"][calc[0] - 10];
      const prefix = op ? `${format(readout[1])} ${op}` : "";
      const value = calc[2] ? readout[0].toFixed(Math.log10(calc[2])) + (calc[2] === 1 ? "." : "")
                            : format(readout[0]);
      label(140, prefix + ":" + value, () => {
        ctx.textAlign = "right";
        ctx.fillStyle = "#386156";
        ctx.font = "20px Jersey";
        ctx.fillText(prefix, 300, 18, 286);
        ctx.fillStyle = "#122e2a";
        ctx.font = "46px Jersey";
        ctx.fillText(value, 300, 50, 286);
      });
    }
    if (state[164] === 1) {
      const message = [mines[2] ? `${10 - mines[2]} left` : "10 mines", `${10 - mines[2]} left`, "Mine hit!", "Cleared!"][mines[0]];
      label(156, message, () => {
        ctx.font = "26px Jersey";
        ctx.fillStyle = ["#ffffff", "#ffffff", "#ff947d", "#8fffb9"][mines[0]];
        ctx.fillText(message, 76, 22);
      });
    }
    if (state[196] === 1) {
      const [angle, power, wind, , left, right, cpu] = duel;
      label(163, [wind, left, right, cpu].join(), () => {
        ctx.font = "18px Jersey";
        ctx.fillStyle = "#ffb5ce";
        ctx.fillText(`You  ${3 - left} HP`, 42, 15);
        ctx.fillStyle = "#b8ec6a";
        ctx.fillText(`Rival  ${3 - right} HP`, 275, 15);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(cpu ? "Rival's turn" : `Wind  ${wind > 0 ? "+" : ""}${wind}`, 160, 15);
      });
      label(164, `${angle}:${power}`, () => {
        ctx.font = "21px Jersey";
        ctx.fillStyle = "#171937";
        ctx.fillText(angle, 42, 39);
        ctx.fillText(power, 130, 39);
      });
    }
  }

  const audio = new Audio();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const spectrum = new Uint8Array(ram, 5120, 512);
  let analyser;
  function connectMeter() {
    if (!window.AudioContext || reducedMotion.matches) return;
    if (!analyser) {
      const context = new AudioContext();
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.62;
      context.createMediaElementSource(audio).connect(analyser).connect(context.destination);
    }
    if (analyser.context.state === "suspended") analyser.context.resume();
  }
  let track = -1;
  function syncAudio() {
    if (track !== state[14]) {
      track = state[14];
      audio.src = tracks[track];
      audio.loop = true;
      audio.load();
    }
    audio.muted = !!state[17];
    audio.volume = state[16] / 100;
    // Word 20 is a one-shot seek request; zero means no change.
    if (state[20] && Number.isFinite(audio.duration)) {
      audio.currentTime = (state[20] - 1) / 1000 * (audio.duration - 0.01);
      state[20] = 0;
    }
    if (state[15] && audio.paused) {
      connectMeter();
      audio.play().catch(e => {
        if (e.name === "AbortError") return;
        if (state[15]) vm.action(2, 13);
        error.value = `Playback failed: ${e.message}`;
        invalidate();
      });
    } else if (!state[15] && !audio.paused) audio.pause();
    if (!state[20] && state[7] !== 19) {
      state[19] = Math.round(1000 * audio.currentTime / audio.duration) || 0;
    }
  }

  let frame, pending, pointer, meterTimer, px = -1, py = -1, lastTick = 0;
  function present(now) {
    pending = false;
    clearTimeout(meterTimer);
    state[31] = Number(!!analyser && !reducedMotion.matches && !audio.paused && state[68] === 1);
    if (state[31]) {
      analyser.getByteFrequencyData(spectrum);
      meterTimer = setTimeout(invalidate, 65);
    }
    if (duel[3] && state[196] === 1) {
      lastTick = Math.max(lastTick, now - 60);
      while (lastTick + 20 <= now && duel[3]) {
        vm.tick();
        lastTick += 20;
      }
      invalidate();
    } else lastTick = now;
    updateLabels();
    state[242] = vm.scene(0, px, py);
    state[243] = state[5];
    vm.scene(1, px, py);
    screen.putImageData(frame, 0, 0);
  }
  function invalidate() {
    if (!pending) requestAnimationFrame(present);
    pending = true;
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const scale = Math.max(480 / w, 400 / h, Math.min(1, 1664 / w, 1440 / h));
    canvas.width = Math.min(2048, Math.floor(w * scale));
    canvas.height = Math.min(2048, Math.floor(h * scale), Math.floor(0x200000 / canvas.width));
    vm.size(canvas.width, canvas.height);
    iconLayout(false);
    frame = new ImageData(new Uint8ClampedArray(ram, 0x800000, canvas.width * canvas.height * 4),
                          canvas.width, canvas.height);
    invalidate();
  }
  function locate(e) {
    const bounds = canvas.getBoundingClientRect();
    px = Math.floor((e.clientX - bounds.left) * canvas.width / bounds.width);
    py = Math.floor((e.clientY - bounds.top) * canvas.height / bounds.height);
  }
  const cursors = {
    4: "grab", 17: "crosshair", 33: "ew-resize", 34: "ew-resize",
    36: "ns-resize", 40: "ns-resize", 37: "nwse-resize", 42: "nwse-resize",
    38: "nesw-resize", 41: "nesw-resize"
  };
  let lastPress = { time: -Infinity }, dragged = false;
  let menuIndex = 0;
  function hover() {
    const hit = vm.scene(0, px, py);
    canvas.style.cursor = cursors[hit] ?? (hit && hit !== 3 ? "pointer" : "default");
    if (hit !== state[242] || state[5] !== state[243]) invalidate();
  }
  canvas.oncontextmenu = e => e.preventDefault();
  canvas.onpointerdown = e => {
    if (pointer != null) return;
    locate(e);
    const hit = vm.scene(0, px, py);
    const flag = e.button === 2 && state[5] === 5 && hit >= 64 && hit < 145;
    if (e.button !== 0 && !flag) return;
    pointer = e.pointerId;
    state[253] = 1;
    menuIndex = 0;
    canvas.setPointerCapture(pointer);
    dragged = false;
    const twice = e.timeStamp - lastPress.time < 450 && lastPress.id === state[5] &&
      hit === lastPress.hit && Math.hypot(px - lastPress.x, py - lastPress.y) < 6;
    lastPress = { time: twice ? -Infinity : e.timeStamp, x: px, y: py, hit, id: state[5] };
    state[252] = Number(flag);
    vm.down(twice && (hit !== 1 || e.pointerType === "mouse"));
    state[252] = 0;
    if (state[7] === 4 || state[7] === 1) canvas.style.cursor = "grabbing";
    error.value = "";
    syncAudio();
    invalidate();
  };
  canvas.onpointermove = e => {
    if (pointer != null && pointer !== e.pointerId) return;
    locate(e);
    menuIndex = 0;
    if (pointer != null) {
      if (!state[7]) return;
      if (state[7] === 1 && !dragged && Math.hypot(px - lastPress.x, py - lastPress.y) < 5) return;
      dragged = true;
      vm.move(px, py);
      if (state[7] === 15 || state[7] === 19) syncAudio();
      invalidate();
    } else hover();
  };
  canvas.onpointerleave = () => {
    if (pointer == null) { px = py = -1; hover(); }
  };
  canvas.onpointerup = canvas.onlostpointercapture = e => {
    if (pointer !== e.pointerId) return;
    pointer = null;
    state[253] = 0;
    const command = vm.up();
    if (command === 1 && dragged) iconLayout(true);
    if (command === 1 && !dragged && e.pointerType !== "mouse" && e.type === "pointerup") {
      vm.action(lastPress.id, 9);
    }
    if (dragged) lastPress.time = -Infinity;
    if (e.pointerType !== "mouse") px = py = -1;
    hover();
    invalidate();
  };
  const calculatorKeys = {
    "+": 10, "-": 11, "*": 12, "/": 13, Enter: 14, "=": 14, ".": 15, ",": 15,
    Delete: 16, c: 16, Backspace: 17, "%": 18
  };
  const duelKeys = { ArrowDown: 0, ArrowUp: 1, ArrowLeft: 2, ArrowRight: 3, " ": 4, Enter: 4, n: 5 };
  window.onkeydown = e => {
    if (e.metaKey || e.ctrlKey || e.altKey || pointer != null) return;
    const active = state[27], digit = /^\d$/.test(e.key);
    if (state[11] && ["ArrowUp", "ArrowDown"].includes(e.key)) {
      menuIndex = e.key === "ArrowUp" ? (menuIndex || 1) - 1 || 7 : menuIndex % 7 + 1;
      px = 50;
      py = state[1] - 288 + 40 * menuIndex - 16;
    } else if (state[11] && e.key === "Enter") {
      vm.action(menuIndex || 1, menuIndex === 7 ? 20 : 9);
    } else if (e.key === "Escape") vm.action(active, state[11] || state[12] ? 0 : 5);
    else if (e.key === "Enter" && state[12]) vm.action(state[12], 9);
    else if (active === 4 && !state[11] && (digit || Object.hasOwn(calculatorKeys, e.key))) {
      vm.action(4, 64 + (digit ? +e.key : calculatorKeys[e.key]));
    } else if (active === 6 && Object.hasOwn(duelKeys, e.key)) vm.action(6, 64 + duelKeys[e.key]);
    else if (active === 5 && e.key === "f") vm.action(5, 146);
    else if (active === 5 && e.key === "n") vm.action(5, 145);
    else if (/^[1-6]$/.test(e.key)) vm.action(+e.key, 9);
    else if (e.key === " " && active === 2) vm.action(2, 13);
    else if (["ArrowLeft", "ArrowRight"].includes(e.key) && [1, 2].includes(active)) {
      const left = e.key === "ArrowLeft";
      vm.action(active, active === 1 ? (left ? 10 : 11) : (left ? 12 : 14));
    } else return;
    e.preventDefault();
    syncAudio();
    invalidate();
  };
  audio.onloadedmetadata = audio.ontimeupdate = () => { syncAudio(); invalidate(); };
  window.onresize = resize;
  setInterval(() => { if (!document.hidden) invalidate(); }, 10000);
  resize();
  syncAudio();
}

boot().catch(e => {
  error.value = `Windowz could not start: ${e.message}`;
  console.error(e);
});
