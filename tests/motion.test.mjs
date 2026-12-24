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

const unpackExact = bytes => {
  const { head, size, list } = read(bytes);
  assert.equal(head, "RIFFWEBP");
  assert.equal(size, bytes.length - 8);
  assert.deepEqual(list.map(c => c.name), ["VP8L"]);
  const data = list[0].body;
  let at = 0;
  const bits = n => { let v = 0; for (let i = 0; i < n; i++, at++) v |= (data[at >> 3] >> (at & 7) & 1) << i; return v; };
  const ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const table = lengths => {
    const used = lengths.flatMap((size, symbol) => (size ? [{ symbol, size }] : [])).sort((a, b) => a.size - b.size || a.symbol - b.symbol);
    const codes = new Map();
    let code = 0;
    let last = used[0].size;
    for (const { symbol, size } of used) { code <<= size - last; last = size; codes.set(`${size}:${code++}`, symbol); }
    assert.equal(used.reduce((sum, x) => sum + 2 ** -x.size, 0), 1);
    return () => { let code = 0; for (let size = 1; size < 16; size++) { code = code << 1 | bits(1); if (codes.has(`${size}:${code}`)) return codes.get(`${size}:${code}`); } throw new Error("no code"); };
  };
  const prefix = alphabet => {
    if (bits(1)) { const two = bits(1); const first = bits(bits(1) ? 8 : 1); assert.equal(two, 0); return () => first; }
    const small = Array(19).fill(0);
    const count = 4 + bits(4);
    for (let i = 0; i < count; i++) small[ORDER[i]] = bits(3);
    const next = table(small);
    assert.equal(bits(1), 0);
    return table(Array.from({ length: alphabet }, () => { const size = next(); assert.ok(size < 16); return size; }));
  };
  assert.equal(bits(8), 0x2f);
  const width = bits(14) + 1;
  const height = bits(14) + 1;
  bits(1);
  assert.equal(bits(3), 0);
  assert.deepEqual([bits(1), bits(1), bits(1)], [0, 0, 0]);
  const [green, red, blue, alpha] = [280, 256, 256, 256, 40].map(prefix);
  const pixels = [];
  for (let i = 0; i < width * height; i++) { const g = green(); assert.ok(g < 256); pixels.push(red(), g, blue(), alpha()); }
  return { width, height, pixels };
};

test("a small picture can be written without the encoder of the browser", () => {
  const width = 9;
  const height = 5;
  const pixels = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i * 37 + (i >> 3) * 11) % 256);
  assert.deepEqual(unpackExact(world.Crystal.motion.exact(pixels, width, height)), { width, height, pixels: [...pixels] });
});

test("a moving picture is told from a still one by its bytes", () => {
  const { lively } = world.Crystal.motion;
  const frame = [33, 249, 4, 0, 10, 0, 0, 0];
  assert.equal(lively(Uint8Array.from([...text("GIF89a"), ...frame, ...frame]), "image/gif"), true);
  assert.equal(lively(Uint8Array.from([...text("GIF89a"), ...frame]), "image/gif"), false);
  assert.equal(lively(mux([{ bytes: still(chunk("VP8 ", [1])), x: 0, y: 0, w: 2, h: 2, long: 50 }, { bytes: still(chunk("VP8 ", [2])), x: 0, y: 0, w: 2, h: 2, long: 50 }], 2, 2), "image/webp"), true);
  assert.equal(lively(still(chunk("VP8 ", [1])), "image/webp"), false);
  assert.equal(lively(Uint8Array.from([255, 216, 255]), "image/jpeg"), false);
});
