/* ---------- LAYOUT: turns the loose text pieces of a PDF page into headings, paragraphs, captions, tables and margins.
   Nothing is dropped here: every piece ends up in exactly one block, and app.js proves it. ---------- */
const Layout = (() => {
  const squash = s => s.replace(/[\s\u200b\ufeff]+/g, '');
  const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
  const END = /[.?!:;][)\]”’"'\d,–*†‡\s]*$/;
  const BULLET = /^\s*(?:[•●■▪◦○►▶▸‣⁃∙·□➢✓*]|[-–—](?=\s)|\uf0b7|\uf0a7|(?:\d{1,3}|[a-zA-Z]|[ivx]{1,4})[.)](?=\s)|\((?:\d{1,2}|[a-z]|[ivx]{1,4})\)(?=\s))/;
  const CAP = /^\s*(?:e?fig(?:ure|s)?\.?|table|box|plate|chart|algorithm|panel)\s*(?:[A-Z]?\d|[IVX]+\b)/i;

  // 1. pieces: drop blanks, use top-down coordinates
  function pieces(tc, vp, fonts, page) {
    const out = [];
    tc.items.forEach((it, i) => {
      if (it.str === undefined || !squash(it.str)) return;
      const [a, b, c, d, e, f] = mul(vp.transform, it.transform);
      const fs = Math.hypot(c, d) || Math.hypot(a, b) || 1, w = it.width * (vp.scale || 1);
      const rot = Math.abs(b) > Math.abs(a) * .2;
      const name = (fonts && fonts[it.fontName]) || '';
      const p = { page, i, str: it.str, fs, font: it.fontName, rot, bold: /bold|black|heavy|semibold|demi|[-,]bd\b/i.test(name), ital: /ital|obli/i.test(name) };
      if (rot) { const dir = b > 0 ? 1 : -1; p.x = e - (dir < 0 ? fs * .8 : fs * .2); p.w = fs; p.y0 = dir < 0 ? f - w : f; p.y1 = p.y0 + w; p.base = p.y1; }
      else { p.x = e; p.w = w; p.base = f; p.y0 = f - fs * .8; p.y1 = f + fs * .22; }
      // shadowed headings are stored twice in the same spot: read once, the copy is kept hidden and still counted
      const twin = out.find(q => q.str === p.str && Math.abs(q.x - p.x) < 2.5 && Math.abs(q.base - p.base) < 2.5);
      if (twin) (twin.dups ||= []).push(p); else out.push(p);
    });
    return out;
  }
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

  // 2. runs: pieces that touch on one line, without a gutter between them
  function runs(ps) {
    const rs = [];
    const fits = (r, p) => {
      const big = Math.max(r.fs, p.fs), l = r.ps[r.ps.length - 1];
      const same = Math.abs(r.base - p.base) < .18 * big;
      const raised = Math.min(r.fs, p.fs) < .85 * big && Math.abs(r.base - p.base) < .62 * big;
      if (!same && !raised) return false;
      const gap = p.x - r.x1; return gap > -.6 * big && gap < (same ? 1.15 : .6) * big && p.x >= l.x - 1;
    };
    for (const p of ps) {
      let r = rs[rs.length - 1];
      if (!r || !fits(r, p)) r = null;
      if (!r) { r = { ps: [], x0: p.x, x1: p.x, y0: p.y0, y1: p.y1, base: p.base, fs: 0, n: 0 }; rs.push(r); }
      r.ps.push(p); grow(r, p);
    }
    // neighbours that were drawn out of order
    for (let again = true; again;) {
      again = false; rs.sort((a, b) => a.base - b.base || a.x0 - b.x0);
      for (let i = 0; i < rs.length && !again; i++) for (let j = 0; j < rs.length; j++) {
        if (i === j) continue; const a = rs[i], b = rs[j], big = Math.max(a.fs, b.fs), db = Math.abs(a.base - b.base);
        if (b.base - a.base > 2 * big && j > i) break;
        const small = Math.min(a.fs, b.fs) < .85 * big && Math.min(a.n, b.n) < 12;
        if (!(db < .18 * big || (small && db < .62 * big))) continue;
        const gap = b.x0 - a.x1; if (gap < -.6 * big || gap > (small && db >= .18 * big ? .35 : 1.15) * big || b.x0 < a.x0) continue;
        const m = a.fs >= b.fs ? a : b; const n = { ps: [...a.ps, ...b.ps], x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), base: m.base, fs: m.fs, n: a.n + b.n, w: a.w };
        rs[i] = n; rs.splice(j, 1); again = true; break;
      }
    }
    for (const r of rs) finish(r);
    return rs;
  }
  function grow(r, p) {
    r.x0 = Math.min(r.x0, p.x); r.x1 = Math.max(r.x1, p.x + p.w); r.y0 = Math.min(r.y0, p.y0); r.y1 = Math.max(r.y1, p.y1);
    const n = squash(p.str).length; if (p.fs > r.fs * 1.02 && (n > 1 || !r.n || p.fs < r.fs * 1.3)) { r.fs = p.fs; r.base = p.base; } r.n += n;
  }
  function finish(r) {
    const c = {}; let b = 0, it = 0, up = 0, let_ = 0;
    for (const p of r.ps) { const s = squash(p.str); c[p.fs.toFixed(1)] = (c[p.fs.toFixed(1)] || 0) + s.length; if (p.bold) b += s.length; if (p.ital) it += s.length; const l = s.replace(/[^\p{L}]/gu, ''); let_ += l.length; up += l.replace(/[^\p{Lu}]/gu, '').length; }
    r.size = +Object.entries(c).sort((x, y) => y[1] - x[1])[0][0]; r.bold = b > r.n * .8; r.ital = it > r.n * .8; r.caps = let_ > 3 && up > let_ * .85;
    r.text = r.ps.map(p => p.str).join('');
    r.font = r.ps[0].font;
  }

  // 3. columns: find a gutter that few lines cross, then read band by band
  function order(rs, x0, x1, depth, body) {
    if (rs.length < 6 || depth > 2) return [rs.sort(byY)];
    const W = x1 - x0; let best = null;
    for (let x = x0 + W * .2; x <= x0 + W * .8; x += 2) {
      let cross = 0, L = 0, R = 0, lh = 0, rh = 0;
      for (const r of rs) { if (r.x0 < x - 3 && r.x1 > x + 3) cross += 1; else if (r.x1 <= x + 3) { L++; lh += r.n; } else { R++; rh += r.n; } }
      if (L < 4 || R < 4 || Math.min(lh, rh) < 60) continue;
      if (cross > .35 * Math.min(L, R) + 2) continue;
      const s = Math.min(L, R) - cross * 1.5 + Math.min(lh, rh) / 400; if (!best || s > best.s + .001) best = { x, s, to: x }; else if (Math.abs(s - best.s) <= .001 && x - best.to <= 2.1) best.to = x;
    }
    if (!best) return bands(rs, x0, x1, depth, body);
    const gx = (best.x + best.to) / 2;
    // a true pair of columns has long lines of text on both sides; a table has short cells
    const side = f => rs.filter(f), Ls = side(r => r.x1 <= gx + 3), Rs = side(r => r.x0 >= gx - 3);
    const wide = (a, w) => a.filter(r => r.x1 - r.x0 > w * .6 && r.n > 14).length;
    if (wide(Ls, gx - x0) < Math.min(4, Ls.length * .3) || wide(Rs, x1 - gx) < Math.min(4, Rs.length * .3)) return bands(rs, x0, x1, depth, body);
    const out = []; let l = [], r = [], mid = [];
    const flush = () => { if (l.length) out.push(...order(l, x0, gx, depth + 1, body)); if (r.length) out.push(...order(r, gx, x1, depth + 1, body)); l = []; r = []; };
    const flushMid = () => { if (mid.length) out.push(mid); mid = []; };
    for (const q of rs.sort(byY)) {
      if (q.x0 < gx - 3 && q.x1 > gx + 3) { flush(); mid.push(q); }
      else { // short rows that sit beside or between full-width rows belong to them (table rows, last words of a caption)
        if (mid.length && nearMid(q, mid, rs, gx)) { mid.push(q); continue; }
        flushMid(); (q.x1 <= gx + 3 ? l : r).push(q); }
    }
    flush(); flushMid(); return out;
  }
  // a stretch of two-column text below or above full-width text
  function bands(rs, x0, x1, depth, body) {
    const all = [rs.sort(byY)]; if (depth > 1) return all;
    const rows = []; for (const r of rs) { const l = rows[rows.length - 1]; if (l && Math.abs(l.base - r.base) < .35 * Math.max(l.fs, r.fs)) l.rs.push(r); else rows.push({ base: r.base, fs: r.fs, rs: [r] }); }
    const pair = w => { const a = [...w.rs].sort((p, q) => p.x0 - q.x0); for (let i = 0; i + 1 < a.length; i++) if (a[i].n > 18 && a[i + 1].n > 18 && a[i + 1].x0 - a[i].x1 > 5) return [a[i].x1, a[i + 1].x0]; return null; };
    let i = rows.findIndex(pair); if (i < 0) return all; let [g0, g1] = pair(rows[i]), n = 0, z = i, a = i;
    const clear = w => w.rs.every(r => r.x1 <= g0 + 4 || r.x0 >= g1 - 4 || (r.x0 > g0 && r.x1 < g1));
    for (let k = i; k < rows.length; k++) { const q = pair(rows[k]); if (q) { const a0 = Math.max(g0, q[0]), a1 = Math.min(g1, q[1]); if (a1 - a0 < 4) break; g0 = a0; g1 = a1; n++; z = k; } else if (rows[k].rs.some(r => r.x0 < g0 - 4 && r.x1 > g1 + 4)) break; else z = k; }
    while (a > 0 && clear(rows[a - 1]) && rows[a].base - rows[a - 1].base < 2.2 * rows[a].fs) a--;
    if (n < 3 && !(n >= 1 && z - a >= 3)) { return all; }
    const take = (p, q) => rows.slice(p, q).flatMap(w => w.rs), mid = take(a, z + 1), gx = (g0 + g1) / 2;
    const out = []; if (a > 0) out.push(...order(take(0, a), x0, x1, depth + 1, body));
    out.push(...[mid.filter(r => (r.x0 + r.x1) / 2 < gx), mid.filter(r => (r.x0 + r.x1) / 2 >= gx)].filter(v => v.length).flatMap((v, k) => order(v, k ? gx : x0, k ? x1 : gx, depth + 1, body)));
    if (z + 1 < rows.length) out.push(...order(take(z + 1), x0, x1, depth + 1, body)); return out;
  }
  function nearMid(q, mid, rs, gx) {
    const last = mid[mid.length - 1]; if (Math.abs(q.base - last.base) < 2) return true;
    if (q.base - last.base > 1.8 * Math.max(q.fs, last.fs)) return false;
    return rs.some(o => o.x0 < gx - 3 && o.x1 > gx + 3 && o.base >= q.base - 1 && o.base - q.base < 40) || (Math.abs(q.size - last.size) < .3 && q.x0 < gx && q.font === last.font && !rs.some(o => o !== q && o.x0 >= gx - 3 && Math.abs(o.base - q.base) < 6));
  }
  const byY = (a, b) => Math.abs(a.base - b.base) < 2 ? a.x0 - b.x0 : a.base - b.base;

  // 4. lines of a region: runs on the same height; two or more runs with real gaps = table-like
  function lines(region) {
    const out = [];
    for (const r of region.sort(byY)) { const l = out[out.length - 1]; if (l && Math.abs(l.base - r.base) < .35 * Math.max(l.fs, r.fs)) { l.runs.push(r); l.x0 = Math.min(l.x0, r.x0); l.x1 = Math.max(l.x1, r.x1); l.y0 = Math.min(l.y0, r.y0); l.y1 = Math.max(l.y1, r.y1); l.n += r.n; } else out.push({ runs: [r], x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, base: r.base, fs: r.fs, n: r.n }); }
    for (const l of out) { l.runs.sort((a, b) => a.x0 - b.x0); const m = [...l.runs].sort((a, b) => b.n - a.n)[0]; l.size = m.size; l.bold = l.runs.every(r => r.bold); l.ital = l.runs.every(r => r.ital); l.caps = l.runs.every(r => r.caps); l.font = m.font; l.text = l.runs.map(r => r.text).join(' '); }
    return out;
  }

  /* whole page → blocks [{type:'h'|'p'|'li'|'cap'|'tab'|'small'|'margin', lines, page}] */
  function page(all, vp, doc, pics) {
    const body = doc.body, H = vp.height; pics = (pics || []).map(r => ({ ...r }));
    const inside = (p, r) => { const cx = p.x + p.w / 2, cy = (p.y0 + p.y1) / 2; return cx > r.x0 && cx < r.x1 && cy > r.y0 && cy < r.y1; };
    const held = new Map(pics.map(r => [r, []])); let ps = [];
    for (const p of all) { const r = pics.find(r => inside(p, r)); if (r) held.get(r).push(p); else ps.push(p); }
    // rows of many short cells: a table without ruled lines
    for (let t of cellTables(runs(ps.filter(p => !p.rot)))) {
      for (let i = 0; i < pics.length; i++) { const q = pics[i], ov = Math.min(q.x1, t.x1) - Math.max(q.x0, t.x0); if (q.kind === 'table' && ov > .6 * Math.min(q.x1 - q.x0, t.x1 - t.x0) && t.y0 - q.y1 < 60 && q.y0 - t.y1 < 60) { t = { kind: 'table', x0: Math.min(q.x0, t.x0), x1: Math.max(q.x1, t.x1), y0: Math.min(q.y0, t.y0), y1: Math.max(q.y1, t.y1) }; ps.push(...held.get(q)); held.delete(q); pics.splice(i--, 1); } }
      pics.push(t); held.set(t, []); const rest = []; for (const p of ps) (inside(p, t) ? held.get(t) : rest).push(p); ps = rest; }
    ps.sort((a, b) => a.i - b.i);
    const up = ps.filter(p => !p.rot), rs = runs(up);
    const margin = [], main = [];
    // headers, footers and printer's marks: at the edge of the page and repeated on neighbouring pages, or a lone page number
    for (const r of rs) {
      const edge = r.y1 < H * .1 || r.y0 > H * .915, k = key(r.text);
      if (edge && !CAP.test(r.text) && (doc.edges.get(k) > 1 || /^[\s\d\W]*$/.test(r.text) || /^\s*(?:page\s*)?[\divxlc]+\s*$/i.test(r.text))) margin.push(r); else main.push(r);
    }
    const longs = main.filter(r => r.n > 20), lx0 = Math.min(...longs.map(r => r.x0)), lx1 = Math.max(...longs.map(r => r.x1));
    if (longs.length) for (let i = main.length - 1; i >= 0; i--) { const r = main[i]; if (/^\s*\d{1,4}\s*$/.test(r.text) && (r.x1 < lx0 - 3 || r.x0 > lx1 + 3)) margin.push(...main.splice(i, 1)); } // page number standing outside the text
    // whatever else shares a line with a margin piece at the very edge belongs to it
    for (let i = main.length - 1; i >= 0; i--) { const r = main[i]; if ((r.y1 < H * .1 || r.y0 > H * .915) && margin.some(m => Math.abs(m.base - r.base) < 3) && r.n < 80) margin.push(...main.splice(i, 1)); }
    const xs = main.filter(r => r.n > 3), x0 = Math.min(...xs.map(r => r.x0), vp.width), x1 = Math.max(...xs.map(r => r.x1), 0);
    const blocks = [];
    for (const region of main.length ? order(main, x0, x1, 0, body) : []) blocks.push(...split(lines(region), body, doc));
    const side = ps.filter(p => p.rot); if (side.length) margin.push(...side.map(p => ({ ps: [p], x0: p.x, x1: p.x + p.w, y0: p.y0, y1: p.y1, base: p.base, text: p.str, fs: p.fs, n: 1 })));
    if (margin.length) blocks.push({ type: 'margin', lines: lines(margin) });
    // text this PDF stores in an unreadable code, and leftover table rows, are shown as a picture of the page
    const out = [];
    for (const b of blocks) {
      const bp = b.lines.flatMap(l => l.runs.flatMap(r => r.ps));
      if (b.type === 'tab' || bp.some(p => doc.bad && doc.bad(p))) { const l = out[out.length - 1], r = { x0: Math.min(...b.lines.map(l => l.x0)) - 3, x1: Math.max(...b.lines.map(l => l.x1)) + 3, y0: Math.min(...b.lines.map(l => l.y0)) - 2, y1: Math.max(...b.lines.map(l => l.y1)) + 2 };
        if (l && l.type === 'pic' && l.auto && r.y0 - l.rect.y1 < 12 && r.y0 > l.rect.y0 - 2) { l.ps.push(...bp); for (const k of ['x0', 'y0']) l.rect[k] = Math.min(l.rect[k], r[k]); for (const k of ['x1', 'y1']) l.rect[k] = Math.max(l.rect[k], r[k]); } else out.push({ type: 'pic', kind: b.type === 'tab' ? 'table' : 'coded', rect: r, ps: bp, auto: true }); }
      else out.push(b);
    }
    // place each picture before the first text that follows it in the same column
    for (const r of pics) { const pb = { type: 'pic', kind: r.kind || 'picture', rect: r, ps: held.get(r) };
      for (const p of pb.ps) { r.x0 = Math.min(r.x0, p.x - 2); r.x1 = Math.max(r.x1, p.x + p.w + 2); r.y0 = Math.min(r.y0, p.y0 - 2); r.y1 = Math.max(r.y1, p.y1 + 2); }
      let at = out.findIndex(b => b.type !== 'margin' && b.lines && b.lines[0].y0 >= r.y1 - 4 && b.lines[0].x0 < r.x1 && Math.max(...b.lines.map(l => l.x1)) > r.x0); if (at < 0) at = out.length; if (out[at - 1] && out[at - 1].type === 'margin') at--; out.splice(at, 0, pb); }
    for (const b of out) if (b.type === 'pic') b.ps = b.ps.flatMap(withTwins);
    return out;
  }
  const withTwins = p => [p, ...(p.dups || [])];
  function cellTables(rs) {
    const rows = []; for (const r of [...rs].sort(byY)) { const l = rows[rows.length - 1]; if (l && Math.abs(l.base - r.base) < .35 * Math.max(l.fs, r.fs)) l.rs.push(r); else rows.push({ base: r.base, fs: r.fs, rs: [r] }); }
    const cell = w => w.rs.length >= 3 && median(w.rs.map(r => r.n)) < 13, out = []; let run = [];
    const end = () => { if (run.length >= 3) { const a = run.flatMap(w => w.rs); out.push({ kind: 'table', x0: Math.min(...a.map(r => r.x0)) - 4, x1: Math.max(...a.map(r => r.x1)) + 4, y0: Math.min(...a.map(r => r.y0)) - 2, y1: Math.max(...a.map(r => r.y1)) + 2 }); } run = []; };
    for (const w of rows) { if (cell(w) && (!run.length || w.base - run[run.length - 1].base < 3 * w.fs)) run.push(w); else if (run.length && w.base - run[run.length - 1].base < 1.6 * w.fs && w.rs.every(r => r.n < 25) && w.rs.length > 1) run.push(w); else end(), cell(w) && run.push(w); }
    end(); return out;
  }
  // ruled tables: four or more horizontal lines of the same length above each other
  function ruled(all, W) {
    const hl = []; for (const l of [...all].sort((a, b) => Math.round(a.y) - Math.round(b.y) || a.x0 - b.x0)) { const q = hl.filter(q => Math.abs(q.y - l.y) < 1.6 && l.x0 - q.x1 < 4 && l.x0 >= q.x0 - 4)[0]; if (q) q.x1 = Math.max(q.x1, l.x1); else hl.push({ ...l }); } // cell borders drawn one by one
    const g = []; for (const l of [...hl].sort((a, b) => a.y - b.y)) { if (l.x1 - l.x0 < W * .25) continue; const q = g.find(q => Math.abs(q.x0 - l.x0) < 5 && Math.abs(q.x1 - l.x1) < 5 && l.y - q.y1 < 240); if (q) { if (l.y - q.y1 > 5) q.k++; q.y1 = Math.max(q.y1, l.y); } else g.push({ x0: l.x0, x1: l.x1, y0: l.y, y1: l.y, k: 1 }); }
    return g.filter(q => q.k >= 4 && q.y1 - q.y0 > 24).map(q => ({ kind: 'table', x0: q.x0 - 3, x1: q.x1 + 3, y0: q.y0 - 3, y1: q.y1 + 3 }));
  }
  const key = s => s.replace(/\d+/g, '#').replace(/\s+/g, '').toLowerCase().slice(0, 60);

  const gapsIn = l => l.runs.length > 1;
  function split(ls, body, doc) {
    const out = []; if (!ls.length) return out;
    const left = median(ls.map(l => l.x0)), right = Math.max(...ls.map(l => l.x1)), minx = Math.min(...ls.map(l => l.x0));
    const near = ls.slice(1).map((l, i) => l.base - ls[i].base).filter((v, i) => v > 0 && v < 1.62 * ls[i].fs), step = near.length > 1 ? median(near) : body * 1.2;
    let cur = null;
    const push = (type, l) => { cur = { type, lines: [l], size: l.size, bold: l.bold }; out.push(cur); };
    ls.forEach((l, i) => {
      const prev = ls[i - 1], next = ls[i + 1], gap = prev ? l.base - prev.base : 99;
      const far = gap > Math.max(1.42 * step, 1.45 * l.fs) || gap < 0;
      const bullet = BULLET.test(l.text);
      // a bullet mark set apart from its text is a list item, not a table row
      const bulletGap = l.runs.length === 2 && BULLET.test(l.runs[0].text + ' ') && l.runs[0].n < 5;
      const tabular = gapsIn(l) && !bulletGap;
      const nearTab = tabular && ((next && gapsIn(next) && next.base - l.base < 3.2 * l.fs) || (prev && gapsIn(prev) && gap < 3.2 * l.fs));
      if (cur && cur.type === 'tab' && !far && l.size < body * 1.1) { // a table keeps its wrapped cells until ordinary text returns
        const back = l.size > body * .96 && l.n > 45 && !tabular && ls.slice(i, i + 3).every(q => !gapsIn(q));
        if (!back) { cur.lines.push(l); return; }
      }
      if (nearTab) { if (cur && cur.type === 'tab' && gap < 3.2 * l.fs) cur.lines.push(l); else push('tab', l); return; }
      const capStart = CAP.test(l.text) && (!prev || far || (l.bold || l.runs[0].ps[0].bold || l.runs[0].ps[0].font !== (prev.runs[0].ps[0].font)) || prev.size !== l.size) && !(prev && !far && Math.abs(prev.size - l.size) < .3 && !END.test(prev.text));
      if (capStart) { push('cap', l); return; }
      if (cur && cur.type === 'cap' && !far && l.size <= cur.lines[cur.lines.length - 1].size * 1.06 && Math.abs(l.size - cur.lines[cur.lines.length - 1].size) < 1.2 && (l.size < body * .97 || !END.test(prev.text))) { cur.lines.push(l); return; }
      const n1 = ls[i + 1], n2 = ls[i + 2], like = q => q && Math.abs(q.size - l.size) < .4 && q.bold === l.bold && q.font === l.font, prose = (like(n1) && like(n2) && l.n > 45 && n1.n > 40) || (!l.bold && !l.caps && l.n > 26 && like(n1) && (/[.;,]\s*$/.test(n1.text) || /^\s*[\p{Ll}(]/u.test(n1.text)) && Math.abs(l.size - body) < body * .2); // three long lines in one style are text, not a heading
      const headish = !prose && l.n < 110 && !bullet && (l.size > body * 1.08 || ((l.bold || l.caps || oddCase(l.text)) && l.size > body * .7) || (l.ital && l.n < 60 && l.x1 < right - (right - minx) * .2)) && !/[.;,]\s*$/.test(l.text) && /\p{L}{2}/u.test(l.text) && l.runs.length < 3;
      const sameStyle = prev && Math.abs(prev.size - l.size) < .4 && prev.bold === l.bold && prev.font === l.font;
      if (headish && !(cur && cur.type !== 'h' && sameStyle && !far)) { if (cur && cur.type === 'h' && sameStyle && gap < 1.6 * l.fs + 1) cur.lines.push(l); else push('h', l); return; }
      if (cur && cur.type === 'h' && sameStyle && !far && l.n < 60 && !END.test(prev.text)) { cur.lines.push(l); return; }
      const small = l.size < body * .92;
      if (small && !(cur && (cur.type === 'p' || cur.type === 'li') && !far && l.n < 4)) { if (cur && cur.type === 'small' && !far && Math.abs(cur.size - l.size) < .6 && !(END.test(prev.text) && l.x0 > left + .7 * l.fs && prev.x0 < left + .5 * l.fs)) cur.lines.push(l); else push('small', l); return; }
      if (bullet || bulletGap) { push('li', l); return; }
      if (!cur || (cur.type !== 'p' && cur.type !== 'li') || far || Math.abs(cur.size - l.size) > .8) { push('p', l); return; }
      const first = cur.lines[0], lastL = cur.lines[cur.lines.length - 1];
      if (cur.type === 'li') { if (l.x0 < first.x0 + .4 * l.fs && END.test(lastL.text) && l.x0 < (first.runs[1] || first).x0) push('p', l); else cur.lines.push(l); return; }
      const indent = l.x0 - lastL.x0; // a new paragraph starts further right than the line above, after a line that ended
      if (indent > .7 * l.fs && indent < 5 * l.fs && END.test(lastL.text)) { push('p', l); return; }
      if (cur.lines.length > 1 && lastL.x1 < right - (right - minx) * .25 && END.test(lastL.text)) { push('p', l); return; }
      cur.lines.push(l);
    });
    return out;
  }
  const oddCase = s => { const w = s.trim().split(/\s+/); return s.trim().length < 80 && w.filter(x => /\p{Ll}\p{Lu}+\p{L}*\p{Ll}?/u.test(x) && x.length > 4).length >= Math.max(1, w.length * .5) && !/\d/.test(s); };

  /* text of a block, with a map back to the pieces. seg: {s, src:[page,item,offset]|null, hide, bold, ital, up} */
  let doc_words = null;
  function textOf(blocks, words) {
    const segs = []; let len = 0, prev = null, prevLine = null;
    const add = (s, o) => { if (s) { segs.push({ ...o, s, at: len }); len += s.length; } };
    for (const b of blocks) for (const l of b.lines) for (const r of l.runs) for (const p of r.ps) {
      let str = p.str, off = 0;
      if (prev) {
        const newLine = prevLine !== l, last = segs[segs.length - 1];
        if (newLine) {
          const tail = segs.slice(-3).map(x => x.s).join(''), m = tail.match(/(\p{L}+)\s?[-\u2010]\s*$/u) || tail.match(/(\p{L}+)\u00ad\s*$/u), nx = str.match(/^\s*(\p{L}+)/u);
          if (m && nx) { // word broken at the end of a line: hide the hyphen only when the whole word is known from this book
            const a = m[1], z = nx[1], whole = (a + z).toLowerCase(), soft = /\u00ad\s*$/.test(tail);
            const j = words ? words.get(whole) || 0 : 0, k = words ? words.get((a + '-' + z).toLowerCase()) || 0 : 0;
            const join = soft || (/^\p{Ll}/u.test(z) && !/^[-\u2010]/.test(str.slice(nx[0].length)) && (j > k || (!k && !!doc_words && doc_words.has(whole)))); // hide the hyphen only when the joined word is known; if unsure it stays as printed
            if (join) { const h = last.s.match(/\s?[-\u2010\u00ad]\s*$/); if (h) { const cut = last.s.length - h[0].length; const old = segs.pop(); len = old.at; if (cut) add(old.s.slice(0, cut), { ...old, at: undefined }); add(h[0], { ...old, off: old.off + cut, hide: true, at: undefined }); } }
          } else if (!/\s$/.test(last.s) && !/[/–—]$/.test(last.s)) add(' ', {});
        } else {
          const g = p.x - (prev.x + prev.w), dash = /^[-\u2010]\s*$/.test(str) && r.ps[r.ps.length - 1] === p && l.runs[l.runs.length - 1] === r && /\p{L}$/u.test(last.s); if (!dash && g > .11 * Math.min(p.fs, prev.fs) && !/\s$/.test(last.s) && !/^\s/.test(str)) add(' ', {});
        }
      }
      add(str, { page: p.page, item: p.i, off, bold: p.bold, ital: p.ital, up: p.fs < r.size * .8 && p.base < r.base - .12 * r.size, dn: p.fs < r.size * .8 && p.base > r.base + .05 * r.size, x: p.x, y: p.y0, w: p.w, h: p.y1 - p.y0 });
      for (const d of p.dups || []) add(d.str, { page: d.page, item: d.i, off: 0, hide: true, x: d.x, y: d.y0, w: d.w, h: d.y1 - d.y0 });
      prev = p; prevLine = l;
    }
    segs.forEach((s, i) => { s.at = i ? segs[i - 1].at + segs[i - 1].s.length : 0; });
    return { segs, text: segs.map(s => s.s).join('') };
  }

  // does this paragraph run on into the next one (next column or next page)?
  const runsOn = (a, b) => { const l = a.lines[a.lines.length - 1].text, f = b.lines[0]; return !/[.?!:][)\]”’"'\d,–*†‡\s]*$/.test(l) && !BULLET.test(f.text) && Math.abs(a.size - b.size) < .8; };

  function bodySize(all) { const c = {}; for (const p of all) { if (p.rot) continue; const k = (Math.round(p.fs * 2) / 2).toFixed(1); c[k] = (c[k] || 0) + squash(p.str).length; } const e = Object.entries(c), n = e.reduce((s, x) => s + x[1], 0), big = e.filter(x => x[1] > n * .2).map(x => +x[0]); return big.length ? Math.max(...big) : e.length ? +e.sort((a, b) => b[1] - a[1])[0][0] : 10; }
  return { withTwins, setWords: w => { doc_words = w; }, ruled, pieces, runs, page, textOf, runsOn, bodySize, key, squash, oddCase, BULLET, CAP };
})();
if (typeof module !== 'undefined') module.exports = Layout;
