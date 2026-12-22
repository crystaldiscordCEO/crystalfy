import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const world = vm.createContext({ Crystal: {}, Uint8Array, DataView, TextDecoder });
vm.runInContext(fs.readFileSync(new URL("../app/js/motion.js", import.meta.url), "utf8"), world);
const { mux, typeOf, pace } = world.Crystal.motion;

const text = s => [...s].map(c => c.charCodeAt(0));
const le = (n, size) => Array.from({ length: size }, (_, i) => Math.floor(n / 256 ** i) % 256);
const chunk = (name, body) => [...text(name), ...le(body.length, 4), ...body, ...(body.length % 2 ? [0] : [])];
const still = (...chunks) => { const body = [...text("WEBP"), ...chunks.flat()]; return Uint8Array.from([...text("RIFF"), ...le(body.length, 4), ...body]); };
const read = bytes => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const name = at => String.fromCharCode(...bytes.slice(at, at + 4));
  const list = [];
  for (let at = 12; at < bytes.length;) {
    const size = view.getUint32(at + 4, true);
    list.push({ name: name(at), body: [...bytes.slice(at + 8, at + 8 + size)] });
    at += 8 + size + size % 2;
  }
  return { head: name(0) + name(8), size: view.getUint32(4, true), list };
};

test("frames become one moving picture", () => {
  const out = mux([
    { bytes: still(chunk("VP8 ", [1, 2, 3])), x: 0, y: 0, w: 256, h: 256, long: 40 },
    { bytes: still(chunk("VP8 ", [9, 8, 7, 6])), x: 10, y: 24, w: 33, h: 17, long: 70000 }
  ], 256, 256);
  const { head, size, list } = read(out);
  assert.equal(head, "RIFFWEBP");
  assert.equal(size, out.length - 8);
  assert.deepEqual(list.map(c => c.name), ["VP8X", "ANIM", "ANMF", "ANMF"]);
  assert.deepEqual(list[0].body, [2, 0, 0, 0, 255, 0, 0, 255, 0, 0]);
  assert.deepEqual(list[1].body, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(list[2].body, [...le(0, 3), ...le(0, 3), ...le(255, 3), ...le(255, 3), ...le(40, 3), 2, ...chunk("VP8 ", [1, 2, 3])]);
  assert.deepEqual(list[3].body, [...le(5, 3), ...le(12, 3), ...le(32, 3), ...le(16, 3), ...le(70000, 3), 2, ...chunk("VP8 ", [9, 8, 7, 6])]);
});

test("transparent frames keep their transparency and other blocks are left out", () => {
  const out = mux([{ bytes: still(chunk("VP8X", [16, 0, 0, 0, 1, 0, 0, 1, 0, 0]), chunk("ICCP", [5]), chunk("ALPH", [4, 4, 4]), chunk("VP8 ", [1])), x: 0, y: 0, w: 2, h: 2, long: 100 }], 2, 2);
  const { list } = read(out);
  assert.equal(list[0].body[0], 18);
  assert.deepEqual(list[2].body.slice(16), [...chunk("ALPH", [4, 4, 4]), ...chunk("VP8 ", [1])]);
});

test("the kind of a picture comes from its bytes, not from its name", () => {
  const kind = list => typeOf(Uint8Array.from([...list, ...Array(16).fill(0)]));
  assert.equal(kind(text("GIF89a")), "image/gif");
  assert.equal(kind([...text("RIFF"), 1, 2, 3, 4, ...text("WEBP")]), "image/webp");
  assert.equal(kind([137, ...text("PNG")]), "image/png");
  assert.equal(kind([255, 216, 255]), "image/jpeg");
  assert.equal(kind([0, 0, 0, 32, ...text("ftypavis")]), "image/avif");
  assert.equal(kind(text("<svg xmlns")), "");
  assert.equal(kind(text("MZ")), "");
});

test("too many frames are thinned out without changing the speed", () => {
  const plan = (list, step, most) => JSON.parse(JSON.stringify(pace(list, step, most)));
  assert.deepEqual(plan([100, 100, 100], 40, 99999), [{ i: 0, long: 100 }, { i: 1, long: 100 }, { i: 2, long: 100 }]);
  assert.deepEqual(plan([20, 20, 20, 20], 40, 99999), [{ i: 0, long: 40 }, { i: 2, long: 40 }]);
  assert.deepEqual(plan([30, 30, 30], 50, 99999), [{ i: 0, long: 60 }, { i: 2, long: 30 }]);
  assert.deepEqual(plan([500, 500, 500, 500], 40, 1200), [{ i: 0, long: 500 }, { i: 1, long: 500 }, { i: 2, long: 500 }]);
});
