'use strict';
// Shrink a sticker PNG without changing its size in pixels: reduce it to at most 256 colours
// (with transparency kept per colour) and save it as an indexed PNG. Stickers are drawings with few
// colours, so this usually saves 80-90% of the space with no visible change.
const Shrink = (() => {
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function chunk(type, data) {
    const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
    dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8); dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length))); return out;
  }
  async function zlib(bytes) {
    const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  // Median cut over RGBA. Fully transparent pixels all share entry 0.
  function palette(px, maxColors) {
    const n = px.length >> 2, step = Math.max(1, Math.floor(n / 120000));
    const sample = [];
    for (let i = 0; i < n; i += step) { const a = px[i * 4 + 3]; if (a) sample.push(i * 4); }
    if (!sample.length) return [[0, 0, 0, 0]];
    let boxes = [sample];
    const range = (b, c) => { let lo = 255, hi = 0; for (const o of b) { const v = px[o + c]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo; };
    while (boxes.length < maxColors - 1) {
      let bi = -1, best = 0, bc = 0;
      for (let i = 0; i < boxes.length; i++) {
        if (boxes[i].length < 2) continue;
        for (let c = 0; c < 4; c++) { const r = range(boxes[i], c) * (c === 3 ? 1.5 : 1) * Math.sqrt(boxes[i].length); if (r > best) { best = r; bi = i; bc = c; } }
      }
      if (bi < 0 || best === 0) break;
      const b = boxes[bi].sort((x, y) => px[x + bc] - px[y + bc]);
      const mid = b.length >> 1;
      boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
    }
    const pal = [[0, 0, 0, 0]];
    for (const b of boxes) {
      let r = 0, g = 0, bl = 0, a = 0;
      for (const o of b) { r += px[o]; g += px[o + 1]; bl += px[o + 2]; a += px[o + 3]; }
      const k = b.length, snap = v => v >= 250 ? 255 : v <= 5 ? 0 : v;
      pal.push([snap(Math.round(r / k)), snap(Math.round(g / k)), snap(Math.round(bl / k)), snap(Math.round(a / k))]);
    }
    return pal;
  }
  function mapPixels(px, pal) {
    const n = px.length >> 2, idx = new Uint8Array(n);
    const cache = new Int16Array(1 << 20).fill(-1);
    for (let i = 0; i < n; i++) {
      const o = i * 4, a = px[o + 3];
      if (a === 0) { idx[i] = 0; continue; }
      const key = ((px[o] >> 3) << 15) | ((px[o + 1] >> 3) << 10) | ((px[o + 2] >> 3) << 5) | (a >> 3);
      let c = cache[key];
      if (c < 0) {
        let bd = Infinity;
        for (let j = 1; j < pal.length; j++) {
          const p = pal[j], dr = p[0] - px[o], dg = p[1] - px[o + 1], db = p[2] - px[o + 2], da = p[3] - a;
          const d = 2 * dr * dr + 4 * dg * dg + db * db + 3 * da * da;
          if (d < bd) { bd = d; c = j; }
        }
        cache[key] = c;
      }
      idx[i] = c;
    }
    return idx;
  }
  async function encode(w, h, pal, idx) {
    const raw = new Uint8Array(h * (w + 1));
    for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; raw.set(idx.subarray(y * w, y * w + w), y * (w + 1) + 1); }
    const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
    dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 3; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    const plte = new Uint8Array(pal.length * 3); pal.forEach((p, i) => plte.set([p[0], p[1], p[2]], i * 3));
    let last = pal.length; while (last > 0 && pal[last - 1][3] === 255) last--;
    const trns = new Uint8Array(last); for (let i = 0; i < last; i++) trns[i] = pal[i][3];
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', plte)];
    if (last) parts.push(chunk('tRNS', trns));
    parts.push(chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0)));
    return new Blob(parts, { type: 'image/png' });
  }
  const supported = () => typeof CompressionStream !== 'undefined' && typeof createImageBitmap !== 'undefined';
  // Returns a smaller PNG, or the original if shrinking would not help or is not possible here.
  async function png(blob) {
    if (!supported()) return blob;
    try {
      let bmp;
      try { bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
      catch (e) { bmp = await createImageBitmap(blob); }
      const w = bmp.width, h = bmp.height;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close && bmp.close();
      const px = g.getImageData(0, 0, w, h).data;
      c.width = c.height = 0;
      const pal = palette(px, 256);
      const out = await encode(w, h, pal, mapPixels(px, pal));
      return out.size < blob.size * 0.9 ? out : blob;
    } catch (e) { return blob; }
  }
  return { png, supported };
})();
