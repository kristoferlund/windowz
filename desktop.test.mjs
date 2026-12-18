import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const file = name => readFileSync(new URL(name, import.meta.url));
const binary = file("desktop.wasm");
const module = new WebAssembly.Module(binary);
const { rects } = JSON.parse(file("sprites.json"));

function desktop() {
  const vm = new WebAssembly.Instance(module).exports;
  const ram = vm.memory.buffer;
  const table = new Uint32Array(ram, 1024, 1024);
  for (const [id, [, , w, h]] of Object.entries(rects)) table.set([0, w, h], 4 * id);
  vm.size(1280, 720);
  return { vm, ram, state: new Int32Array(ram, 0, 256) };
}

test("the browser binary matches the authored bytes and has no imports", () => {
  const hex = file("desktop.hex").toString().replace(/;.*/g, "").replace(/^[\da-f]+:/gm, "").replace(/\s/g, "");
  assert.deepEqual(binary, Buffer.from(hex, "hex"));
  assert.deepEqual(WebAssembly.Module.imports(module), []);
});

test("every app is individually recoverable after Show desktop, including at phone width", () => {
  const { vm, state } = desktop();
  for (let id = 1; id <= 6; id++) vm.action(id, 9);
  vm.action(0, 20);
  vm.size(480, 900);
  for (let id = 1; id <= 6; id++) {
    assert.equal(vm.scene(0, 130 + (id - 1) * 40, 876), 2);
    assert.equal(state[5], id);
    vm.down(0);
    vm.up();
    vm.scene(0, 0, 0);
    assert.equal(state[27], id);
  }
  for (let id = 6; id > 0; id--) {
    vm.action(id, 7);
    vm.scene(0, 0, 0);
    assert.equal(state[27], id - 1);
  }
});

test("a captured seek can reverse direction and clamps beyond either edge", () => {
  const { vm, state } = desktop();
  const [x, y, w, h] = state.slice(64, 68);
  assert.equal(vm.scene(0, x + 20, y + h - 51), 19);
  vm.down(0);
  for (const [dx, position] of [[w + 5, 1000], [w / 2, 500], [-15, 0]]) {
    vm.move(x + dx, 0);
    assert.equal(state[20], position + 1);
  }
  assert.equal(vm.up(), 19);
});

test("calculator handles decimals, deletion, chained operations, and clear after zero division", () => {
  const { vm, ram } = desktop();
  const display = new Float64Array(ram, 0x1700, 1);
  function type(...keys) {
    for (const key of keys) vm.action(4, 64 + key);
    return display[0];
  }
  assert.equal(type(1, 15, 2, 9, 17, 5, 12, 4, 10, 3, 14), 8);
  assert.equal(type(13, 0, 14), Infinity);
  assert.equal(type(16, 5, 0, 18), 0.5);
});

test("Minefield opens safely, counts neighbors, respects flags and detects both endings", () => {
  const { vm, ram, state } = desktop();
  const board = new Uint8Array(ram, 0x1880, 81);
  const game = new Int32Array(ram, 0x1800, 4);
  const pick = i => vm.action(5, 64 + i);
  for (const first of [0, 8, 40, 72, 80]) {
    pick(81);
    pick(first);
    assert.equal(board[first], 32);
    const bombs = Array.from(board.keys()).filter(i => board[i] === 9);
    assert.equal(bombs.length, 10);
    for (const [i, cell] of board.entries()) {
      if (cell === 9) continue;
      const count = bombs.filter(j => Math.abs(i % 9 - j % 9) <= 1 &&
        Math.abs(Math.floor(i / 9) - Math.floor(j / 9)) <= 1).length;
      assert.equal(cell & 15, count);
    }
    state[252] = 1;
    pick(bombs[0]);
    state[252] = 0;
    pick(bombs[0]);
    assert.equal(game[0], 1);
    pick(bombs[1]);
    assert.equal(game[0], 2);
  }
  pick(81);
  pick(40);
  for (const [i, cell] of board.entries()) if (cell !== 9) pick(i);
  assert.equal(game[0], 3);
});

test("Worm Duel resolves a shot, the rival responds, and New cancels flight", () => {
  const { vm, ram } = desktop();
  const round = new Int32Array(ram, 0x1980, 11);
  vm.action(6, 68);
  let rival = false;
  for (let i = 0; i < 400; i++) {
    vm.tick();
    if (round[6]) rival = true;
  }
  assert.ok(rival);
  assert.equal(round[3], 0);
  assert.equal(round[5], 1);
  vm.action(6, 68);
  vm.tick();
  vm.action(6, 69);
  assert.deepEqual([...round.slice(2, 7)], [0, 0, 0, 0, 0]);
});
