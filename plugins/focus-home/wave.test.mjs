import assert from "node:assert/strict";
import test from "node:test";
import { logo } from "./logo.ts";
import { logoWithWave } from "./wave.ts";

const svg = atob(logoWithWave(logo).split(",")[1]);
const numbers = path => path.match(/-?\d+(?:\.\d+)?/g).map(Number);
const frames = svg.match(/<path id="mark"[^>]+>\s*<animate [^>]*values="([^"]+)"/)[1].split(";");

test("Волна возвращает знак к исходному контуру, без разрывов и обрезки", () => {
  const original = atob(logo.split(",")[1]).match(/<path id="mark"[^>]+ d="([^"]+)"/)[1];
  assert.equal(frames[0],original);
  assert.equal(frames.at(-1),original);
  for (const frame of frames) {
    const coords = numbers(frame);
    assert.equal(coords.length,numbers(original).length);
    assert.deepEqual(frame.match(/[MLCZ]/g), original.match(/[MLCZ]/g));
    assert.ok(coords.filter((_,i)=>i%2).every(y=>y >= -80 && y <= 415));
  }
});
test("Первая буква поднимается раньше второй, цикл длится пять секунд", () => {
  const top = frame => {
    const coords = numbers(frame);
    const y = coords.filter((_,i) => i%2 && coords[i-1] < 192);
    const other = coords.filter((_,i) => i%2 && coords[i-1] >= 192);
    return Math.min(...y) - Math.min(...other);
  };
  assert.ok(top(frames[3]) < -40);
  assert.ok(top(frames[5]) > 40);
  assert.ok([...svg.matchAll(/<animate\b[^>]*>/g)].every(m=>m[0].includes('dur="5s"')));
});
