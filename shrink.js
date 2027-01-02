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
  // Median cut over a sample of pixel offsets; returns up to maxColors RGBA colours.
  function palette(px, sample, maxColors) {
    if (!sample.length) return [];
    let boxes = [sample];
    const range = (b, c) => { let lo = 255, hi = 0; for (const o of b) { const v = px[o + c]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo; };
    while (boxes.length < maxColors) {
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
    const pal = [];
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
  // Largest colour change of any 8x8 patch, as seen on white paper (0-255 per channel).
  const LIMIT = 6;
  let last = null;
  function blockError(px, w, h, at) {
    const bw = w >> 3, bh = h >> 3; let worst = 0;
    // checked as seen on white paper and on dark paper
    const acc = new Float64Array(bw * 3), acd = new Float64Array(bw * 3);
    for (let by = 0; by < bh; by++) {
      acc.fill(0); acd.fill(0);
      for (let y = by * 8; y < by * 8 + 8; y++) for (let x = 0; x < bw * 8; x++) {
        const i = y * w + x, o = i * 4, p = at(i, o), a = px[o + 3] / 255, b = p[3] / 255, k = (x >> 3) * 3;
        for (let c = 0; c < 3; c++) { const d = px[o + c] * a - p[c] * b; acc[k + c] += d + 255 * (b - a); acd[k + c] += d + 40 * (b - a); }
      }
      for (let k = 0; k < acc.length; k++) { const v = Math.max(Math.abs(acc[k]), Math.abs(acd[k])) / 64; if (v > worst) worst = v; }
    }
    return worst;
  }
  const supported = () => typeof CompressionStream !== 'undefined' && typeof createImageBitmap !== 'undefined';
  // Returns a smaller PNG, or the original if shrinking would not help or is not possible here.
  async function pixels(blob) {
    let bmp;
    try { bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
    catch (e) { bmp = await createImageBitmap(blob); }
    const w = bmp.width, h = bmp.height;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); bmp.close && bmp.close();
    const px = g.getImageData(0, 0, w, h).data;
    c.width = c.height = 0;
    return { w, h, px };
  }
  function quantize(px, w, h) {
    const n = w * h, step = Math.max(1, Math.floor(n / 150000)), sample = [];
    for (let i = 0; i < n; i += step) if (px[i * 4 + 3]) sample.push(i * 4);
    // pass 1: main colours; pass 2: extra colours for pixels pass 1 matched badly
    // (small colour-coded parts, pale fills), so rare colours are not swallowed.
    let pal = [[0, 0, 0, 0]].concat(palette(px, sample, 168));
    let idx = mapPixels(px, pal);
    const bad = [];
    for (let i = 0; i < n; i++) {
      const o = i * 4; if (!px[o + 3]) continue; const p = pal[idx[i]];
      const dr = p[0] - px[o], dg = p[1] - px[o + 1], db = p[2] - px[o + 2], da = p[3] - px[o + 3];
      if (2 * dr * dr + 4 * dg * dg + db * db + 3 * da * da > 500) bad.push(o);
    }
    if (bad.length) {
      const bs = bad.length > 60000 ? bad.filter((_, k) => k % Math.ceil(bad.length / 60000) === 0) : bad;
      pal = pal.concat(palette(px, bs, 255 - pal.length));
      idx = mapPixels(px, pal);
    }
    return { pal, idx };
  }
  // Smaller PNG with up to 256 colours, or the original if that would change any patch visibly.
  async function png(blob) {
    if (!supported()) return blob;
    try {
      const { w, h, px } = await pixels(blob);
      const { pal, idx } = quantize(px, w, h);
      const err = blockError(px, w, h, (i, o) => pal[idx[i]]);
      last = { err, kept: err > LIMIT, kind: 'png' };
      if (err > LIMIT) return blob;
      const out = await encode(w, h, pal, idx);
      last.kept = !(out.size < blob.size * 0.9);
      return last.kept ? blob : out;
    } catch (e) { return blob; }
  }
  const toBlob = (c, type, q) => new Promise(ok => c.toBlob(ok, type, q));
  // Best stored form of a sticker: {kind:'png', blob} (256 colours), {kind:'jpa', jpg, alpha}
  // (photo-quality colours + exact transparency mask), or {kind:'orig', blob}. Each form is decoded
  // again and compared patch by patch with the original before it is accepted.
  async function pack(blob) {
    if (!supported()) return { kind: 'orig', blob };
    try {
      const { w, h, px } = await pixels(blob);
      const { pal, idx } = quantize(px, w, h);
      const e1 = blockError(px, w, h, (i, o) => pal[idx[i]]);
      if (e1 <= LIMIT) {
        const out = await encode(w, h, pal, idx);
        if (out.size < blob.size * 0.9) { last = { kind: 'png', err: e1 }; return { kind: 'png', blob: out }; }
      }
      // colours: JPEG at high quality (transparent pixels painted white so edges stay clean)
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true });
      const rgb = new ImageData(w, h); const d = rgb.data;
      for (let o = 0; o < px.length; o += 4) {
        if (px[o + 3]) { d[o] = px[o]; d[o + 1] = px[o + 1]; d[o + 2] = px[o + 2]; } else d[o] = d[o + 1] = d[o + 2] = 255;
        d[o + 3] = 255;
      }
      g.putImageData(rgb, 0, 0);
      // own encoder (full colour detail, no colour subsampling), so iPad and PC give the same result
      const jpg = new Blob([JpegEnc(rgb, QJ)], { type: 'image/jpeg' });
      const jb = await createImageBitmap(jpg); g.drawImage(jb, 0, 0); jb.close && jb.close();
      const back = g.getImageData(0, 0, w, h).data; c.width = c.height = 0;
      const e2 = blockError(px, w, h, (i, o) => [back[o], back[o + 1], back[o + 2], px[o + 3]]);
      // transparency: exact, as a grey-level PNG
      const ai = new Uint8Array(w * h); for (let i = 0; i < ai.length; i++) ai[i] = px[i * 4 + 3];
      const alpha = await encode(w, h, GREYS, ai);
      if (e2 <= LIMIT && jpg && jpg.type === 'image/jpeg' && jpg.size + alpha.size < blob.size * 0.8) {
        last = { kind: 'jpa', err: e2, e1 }; return { kind: 'jpa', jpg, alpha };
      }
      last = { kind: 'orig', err: Math.min(e1, e2), e1, e2 };
      return { kind: 'orig', blob };
    } catch (e) { last = { kind: 'orig', err: -1, msg: String(e) }; return { kind: 'orig', blob }; }
  }
  const GREYS = Array.from({ length: 256 }, (_, i) => [i, i, i, 255]);
  const QJ = 90;
  // Rebuild the full PNG from the stored colours + transparency mask (for copy, view, export).
  async function compose(jpgBuf, alphaBuf) {
    const jb = await createImageBitmap(new Blob([jpgBuf], { type: 'image/jpeg' }));
    const w = jb.width, h = jb.height;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(jb, 0, 0); jb.close && jb.close();
    const im = g.getImageData(0, 0, w, h);
    try {
      const a = (await pixels(new Blob([alphaBuf], { type: 'image/png' }))).px;
      for (let o = 0; o < im.data.length; o += 4) im.data[o + 3] = a[o];
      g.putImageData(im, 0, 0);
    } catch (e) { console.warn('transparency mask could not be read', e); }
    const out = await toBlob(c, 'image/png'); c.width = c.height = 0; return out;
  }
  return { png, pack, compose, supported, last: () => last, LIMIT };
})();
