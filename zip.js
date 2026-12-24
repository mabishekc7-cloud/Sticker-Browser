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
  // ---- writer: stored (no compression) ZIP built as a Blob of parts ----
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function writer() {
    const parts = [], cen = []; let off = 0, n = 0; const enc = new TextEncoder();
    async function add(name, data) {
      const u8 = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
      const nm = enc.encode(name), crc = crc32(u8), sz = u8.length;
      if (off + sz > 0xfff00000) throw new Error('Export too big for one ZIP (over 4 GB).');
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, sz, true); lh.setUint32(22, sz, true); lh.setUint16(26, nm.length, true);
      parts.push(lh.buffer, nm, new Blob([u8]));
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, sz, true); ch.setUint32(24, sz, true); ch.setUint16(28, nm.length, true);
      ch.setUint32(42, off, true);
      cen.push(ch.buffer, nm);
      off += 30 + nm.length + sz; n++;
    }
    function finish(type = 'application/zip') {
      const cdSize = cen.reduce((a, p) => a + (p.byteLength || p.length), 0);
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true); end.setUint16(8, n, true); end.setUint16(10, n, true);
      end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
      return new Blob([...parts, ...cen, end.buffer], { type });
    }
    return { add, finish };
  }
  return { open, writer };
})();
