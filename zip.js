// Minimal random-access ZIP reader for File/Blob objects (no dependencies).
// Reads only the central directory up front; each entry is sliced on demand,
// so a 1 GB pack never has to sit in memory. Supports stored (0) and deflate (8).
'use strict';
const Zip = (() => {
  const u16 = (v, o) => v.getUint16(o, true), u32 = (v, o) => v.getUint32(o, true);
  async function view(blob, start, end) {
    return new DataView(await blob.slice(start, end).arrayBuffer());
  }
  async function open(file) {
    const tailLen = Math.min(file.size, 65557);
    const tail = await view(file, file.size - tailLen, file.size);
    let eo = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) {
      if (u32(tail, i) === 0x06054b50) { eo = i; break; }
    }
    if (eo < 0) throw new Error('Not a ZIP file (no end record).');
    const count = u16(tail, eo + 10), cdSize = u32(tail, eo + 12), cdOff = u32(tail, eo + 16);
    if (cdOff === 0xffffffff || count === 0xffff) throw new Error('ZIP64 packs are not supported: split the pack.');
    if (cdOff + cdSize > file.size) throw new Error('ZIP is truncated or damaged.');
    const cd = await view(file, cdOff, cdOff + cdSize);
    const dec = new TextDecoder();
    const entries = new Map();
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (u32(cd, p) !== 0x02014b50) throw new Error('Damaged ZIP directory.');
      const method = u16(cd, p + 10), csize = u32(cd, p + 20), usize = u32(cd, p + 24);
      const nl = u16(cd, p + 28), el = u16(cd, p + 30), cl = u16(cd, p + 32), lho = u32(cd, p + 42);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
      if (!name.includes('..') && !name.startsWith('/')) entries.set(name, { name, method, csize, usize, lho });
      p += 46 + nl + el + cl;
    }
    async function blob(name, type) {
      const e = entries.get(name);
      if (!e) throw new Error('Missing in pack: ' + name);
      const lh = await view(file, e.lho, e.lho + 30);
      if (u32(lh, 0) !== 0x04034b50) throw new Error('Damaged entry: ' + name);
      const start = e.lho + 30 + u16(lh, 26) + u16(lh, 28);
      const raw = file.slice(start, start + e.csize);
      if (e.method === 0) return new Blob([await raw.arrayBuffer()], { type });
      if (e.method === 8) {
        if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unzip compressed entries.');
        const s = raw.stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Blob([await new Response(s).arrayBuffer()], { type });
      }
      throw new Error('Unsupported compression in ' + name);
    }
    async function text(name) { return await (await blob(name, 'text/plain')).text(); }
    return { entries, blob, text };
  }
  return { open };
})();
