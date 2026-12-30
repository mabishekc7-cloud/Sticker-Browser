/* ---------- PDF regrouper: opens a PDF on this device, groups its text word for word, proves nothing is missing ---------- */
import * as pdfjs from './vendor/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
{ // pdf.js draws in animation frames, which browsers pause in a tab or split view that is not in front; a timer keeps it going
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => { let done = false; const f = t => { if (!done) { done = true; cb(t); } }; setTimeout(() => f(performance.now()), 80); return raf(f); };
}
const VERSION = '0.2.0', $ = q => document.querySelector(q), O = pdfjs.OPS;
const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('pdfRegroup.' + k)) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('pdfRegroup.' + k, JSON.stringify(v)); } catch (e) { /* private window */ } } };
const squash = Layout.squash, clean = s => s.replace(/\s+/g, ' ').trim();
const bar = $('#bar'), left = $('#left'), right = $('#right'), toc = $('#toc');
let doc = null, docId = '', docName = '', labels = null, at = 1, span = store.get('span', 1), view = store.get('view', innerWidth >= 1000 ? 'both' : 'grouped'), token = 0, S = null;
const known = new Map(), cache = new Map(), fontText = new Map(), fontName = new Map();

fetch(new URL('./words.txt?v=' + VERSION, import.meta.url)).then(r => r.ok ? r.text() : '').then(t => Layout.setWords(new Set(t.split('\n')))).catch(() => {}); // single words, used only to rejoin words broken at a line end

/* ----- 1. open the file, reading only the parts that are needed (large books stay light on an iPad) ----- */
class FileRange extends pdfjs.PDFDataRangeTransport {
  constructor(f) { super(f.size, null); this.f = f; }
  requestDataRange(a, b) { this.f.slice(a, b).arrayBuffer().then(x => this.onDataRange(a, new Uint8Array(x))); }
}
async function open(file) {
  $('#msg').textContent = 'Opening ' + file.name + '…';
  try {
    const task = pdfjs.getDocument({ range: new FileRange(file), rangeChunkSize: 1 << 19, disableAutoFetch: true, disableStream: true, isEvalSupported: false, cMapUrl: new URL('./vendor/cmaps/', import.meta.url).href, cMapPacked: true, standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href, verbosity: 0 });
    task.onPassword = (cb, why) => { const f = h('form'), i = h('input'), b = h('button', 'tb', 'Unlock'); i.type = 'password'; i.setAttribute('aria-label', 'PDF password'); i.autocomplete = 'off'; $('#msg').replaceChildren(why === 2 ? 'That password did not work. ' : 'This PDF asks for a password: ', f); f.append(i, b); f.onsubmit = e => { e.preventDefault(); cb(i.value); }; i.focus(); };
    const d = await task.promise; if (doc) doc.loadingTask.destroy();
    doc = d;
  } catch (e) { $('#msg').textContent = 'This file could not be opened: ' + (e && e.message || e); $('#start').hidden = false; $('#work').hidden = true; return; }
  cache.clear(); known.clear(); fontText.clear(); fontName.clear(); docName = file.name; docId = (doc.fingerprints[0] || file.name) + ''; labels = await doc.getPageLabels().catch(() => null);
  $('#msg').textContent = ''; $('#start').hidden = true; $('#work').hidden = false; drawToc();
  go(store.get('at', {})[docId] || 1);
}
$('#open').onclick = () => $('#file').click();
$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = [...e.dataTransfer.files].find(f => /pdf$/i.test(f.type || f.name)); if (f) open(f); });

/* ----- 1b. the installed app: opens PDFs from Windows, works offline, takes updates only when asked ----- */
if ('launchQueue' in window) launchQueue.setConsumer(async p => { if (p.files && p.files.length) open(await p.files[0].getFile()); });
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, inst = $('#inst');
if (!installed) {
  if (/iPad|iPhone/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) { inst.textContent = 'To install it as an app: in Safari press Share, then Add to Home Screen.'; inst.hidden = false; }
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); const b = h('button', 'tb', 'Install as an app'); b.onclick = async () => { b.disabled = true; await e.prompt(); inst.hidden = true; }; inst.replaceChildren(b); inst.hidden = false; });
  addEventListener('appinstalled', () => { inst.textContent = 'Installed. Open it from your Start menu or home screen.'; inst.hidden = false; });
}
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(reg => {
  let asked = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload(); });
  const ready = w => { if (!navigator.serviceWorker.controller) return; const use = () => { asked = true; w.postMessage('use-new-version'); };
    const u = $('#upd'), b = h('button', 'tb', 'Update now'), l = h('button', 'tb', 'Later'); b.onclick = use; l.onclick = () => { u.hidden = true; }; u.replaceChildren('A new version is ready. Your page is remembered; you will pick the PDF again.', b, l); u.hidden = false; };
  if (reg.waiting) ready(reg.waiting);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => w.state === 'installed' && ready(w)); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
}).catch(() => {});

/* ----- 2. read a page: its text, its picture, its ruled lines ----- */
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const box = (m, a, b, c, d) => { const xs = [], ys = []; for (const [x, y] of [[a, b], [c, b], [a, d], [c, d]]) { xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]); } return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };
function marks(ops, vp) {      // pictures and horizontal lines on the page
  let m = vp.transform; const st = [], img = [], hl = [];
  ops.fnArray.forEach((f, i) => {
    const a = ops.argsArray[i];
    if (f === O.save) st.push(m); else if (f === O.restore) m = st.pop() || m; else if (f === O.transform) m = mul(m, a);
    else if (f === O.paintFormXObjectBegin) { st.push(m); if (a && a[0]) m = mul(m, a[0]); } else if (f === O.paintFormXObjectEnd) m = st.pop() || m;
    else if (f === O.paintImageXObject || f === O.paintInlineImageXObject || f === O.paintImageMaskXObject || f === O.paintImageXObjectRepeat) img.push(box(m, 0, 0, 1, 1));
    else if (f === O.constructPath && a[1]) { // sub-paths: rectangles and straight lines
      const [op, co] = a; let k = 0, x = 0, y = 0;
      for (const o of op) {
        if (o === O.rectangle) { const r = box(m, co[k], co[k + 1], co[k] + co[k + 2], co[k + 1] + co[k + 3]); k += 4; hl.push({ x0: r.x0, x1: r.x1, y: r.y0 }); if (r.y1 - r.y0 > 5) hl.push({ x0: r.x0, x1: r.x1, y: r.y1 }); }
        else if (o === O.moveTo) { x = co[k++]; y = co[k++]; }
        else if (o === O.lineTo) { const X = co[k++], Y = co[k++], r = box(m, x, y, X, Y); if (r.y1 - r.y0 < 1.5) hl.push({ x0: r.x0, x1: r.x1, y: r.y0 }); x = X; y = Y; }
        else if (o === O.curveTo) { x = co[k + 4]; y = co[k + 5]; k += 6; } else if (o === O.curveTo2 || o === O.curveTo3) { x = co[k + 2]; y = co[k + 3]; k += 4; }
      }
    }
  });
  return { img, hl };
}
async function text(n) {       // light: words only, also used for the neighbours of the open pages
  let c = cache.get(n); if (c) return c;
  const page = await doc.getPage(n), tc = await page.getTextContent(), vp = page.getViewport({ scale: 1 });
  c = { n, page, tc, vp, ps: Layout.pieces(tc, vp, {}, n) }; cache.set(n, c);
  for (const p of c.ps) { const t = fontText.get(p.font) || ''; if (t.length < 6000) fontText.set(p.font, t + p.str); }
  return c;
}
async function full(n) {       // the page picture and everything drawn on it
  const c = await text(n); if (c.canvas) return c;
  const ops = await c.page.getOperatorList();
  for (const it of c.tc.items) if (it.fontName && !fontName.has(it.fontName)) { let nm = ''; try { nm = c.page.commonObjs.get(it.fontName).name || ''; } catch (e) { /* font not loaded: plain style */ } fontName.set(it.fontName, nm); }
  c.ps = Layout.pieces(c.tc, c.vp, Object.fromEntries(fontName), n);
  const k = Math.min(2.4, 1700 / c.vp.width, 2300 / c.vp.height), vp = c.page.getViewport({ scale: k });
  const cv = h('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
  await c.page.render({ canvasContext: cv.getContext('2d', { willReadFrequently: true }), viewport: vp }).promise;
  c.canvas = cv; c.k = k; Object.assign(c, marks(ops, c.vp)); return c;
}
function drop(keep) { for (const [n, c] of cache) { if (!keep.has(n) && c.canvas) { c.canvas.width = c.canvas.height = 0; c.canvas = null; } if (Math.abs(n - at) > 40) cache.delete(n); } }

// a font whose letters are stored in a private code gives nonsense when read as text
const badFont = new Map();
function bad(p) {
  if (/[\ue000-\uf8ff\ufffd\u0000-\u0008\u000e-\u001f]/.test(p.str) && !/^\s*[\uf0a7\uf0b7\uf0d8\uf0fc\uf076\uf02d]\s*$/.test(p.str)) return true;
  const t = fontText.get(p.font) || '', k = p.font + t.length; if (badFont.has(k)) return badFont.get(k);
  const l = t.replace(/[^\p{L}]/gu, ''), v = (l.match(/[etaoinETAOIN]/g) || []).length, latin = (l.match(/[A-Za-z]/g) || []).length;
  const odd = (t.match(/[\\^`{}|~_@&$]/g) || []).length;
  const r = latin >= 40 && (v < latin * .24 || (odd > t.length * .06 && v < latin * .4)); badFont.set(k, r); return r;
}

/* ----- 3. anything drawn on the page that is neither text nor a known picture (line drawings, words stored as shapes) ----- */
function leftovers(c, taken) {
  const s = 1.5, W = Math.round(c.vp.width * s), H = Math.round(c.vp.height * s), t = h('canvas'); t.width = W; t.height = H; const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c.canvas, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, mask = new Uint8Array(W * H);
  for (const r of taken) for (let y = Math.max(0, Math.floor(r.y0 * s)); y < Math.min(H, Math.ceil(r.y1 * s)); y++) mask.fill(1, y * W + Math.max(0, Math.floor(r.x0 * s)), y * W + Math.min(W, Math.ceil(r.x1 * s)));
  const C = 6, cw = Math.floor(W / C), ch = Math.floor(H / C), on = new Uint8Array(cw * ch);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { let lo = 255, hi = 0; for (let y = j * C; y < j * C + C; y++) for (let x = i * C; x < i * C + C; x++) { const o = y * W + x; if (mask[o]) continue; const L = d[o * 4] * .3 + d[o * 4 + 1] * .59 + d[o * 4 + 2] * .11; if (L < lo) lo = L; if (L > hi) hi = L; } if (hi - lo > 70) on[j * cw + i] = 1; }
  const out = [], seen = new Uint8Array(cw * ch);
  for (let q = 0; q < on.length; q++) { if (!on[q] || seen[q]) continue; const st = [q]; seen[q] = 1; let a = cw, b = 0, e = ch, f = 0, n = 0; while (st.length) { const z = st.pop(), x = z % cw, y = (z / cw) | 0; n++; a = Math.min(a, x); b = Math.max(b, x); e = Math.min(e, y); f = Math.max(f, y); for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy, w = Y * cw + X; if (X >= 0 && Y >= 0 && X < cw && Y < ch && on[w] && !seen[w]) { seen[w] = 1; st.push(w); } } }
    const w = b - a + 1, hh = f - e + 1; if (Math.min(w, hh) <= 1 || n < 5) continue; // thin rules and specks
    if (n < (w + hh) * 1.3 && Math.min(w, hh) > 4 && n < w * hh * .2) continue;     // the outline of a text box
    out.push({ kind: 'drawn', x0: a * C / s - 4, x1: (b + 1) * C / s + 4, y0: e * C / s - 4, y1: (f + 1) * C / s + 4 }); }
  return merge(out, 8);
}
function merge(rs, pad) { rs = rs.map(r => ({ ...r })); for (let again = true; again;) { again = false; for (let i = 0; i < rs.length && !again; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i], b = rs[j]; if (a.x0 - pad < b.x1 && b.x0 - pad < a.x1 && a.y0 - pad < b.y1 && b.y0 - pad < a.y1) { rs[i] = { ...a, kind: a.kind === 'table' ? 'table' : b.kind, x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }; rs.splice(j, 1); again = true; break; } } } return rs; }

/* ----- 4. pages → sections > groups > sentences ----- */
async function build(a, b, tk) {
  const near = []; for (let n = Math.max(1, a - 3); n <= Math.min(doc.numPages, b + 3); n++) { near.push(await text(n)); if (tk !== token) return null; }
  const pages = []; for (let n = a; n <= b; n++) { pages.push(await full(n)); if (tk !== token) return null; }
  const edges = new Map(), words = known;
  for (const c of near) { const s = new Set(); for (const r of Layout.runs(c.ps.filter(p => !p.rot))) if (r.y1 < c.vp.height * .1 || r.y0 > c.vp.height * .915) s.add(Layout.key(r.text)); for (const k of s) edges.set(k, (edges.get(k) || 0) + 1); if (!c.counted) for (const w of c.ps.map((p, i) => { let t = p.str; if (/[-\u2010\u00ad]\s*$/.test(t)) t = t.replace(/\S+\s*$/, ''); if (i && /[-\u2010\u00ad]\s*$/.test(c.ps[i - 1].str)) t = t.replace(/^\s*\S+/, ''); return t; }).join(' ').toLowerCase().match(/\p{L}+(?:[-\u2010]\p{L}+)*/gu) || []) words.set(w, (words.get(w) || 0) + 1); c.counted = true; }
  const info = { body: Layout.bodySize(near.flatMap(c => c.ps)), edges, bad };
  const flow = [];
  for (const c of pages) {
    const A = c.vp.width * c.vp.height, area = r => (r.x1 - r.x0) * (r.y1 - r.y0), clip = r => ({ ...r, x0: Math.max(0, r.x0), y0: Math.max(0, r.y0), x1: Math.min(c.vp.width, r.x1), y1: Math.min(c.vp.height, r.y1) });
    const letters = c.ps.reduce((s, p) => s + squash(p.str).length, 0);
    c.scan = letters < 25 || c.ps.filter(bad).reduce((s, p) => s + squash(p.str).length, 0) > letters * .5;
    const whole = { kind: 'page', x0: 0, y0: 0, x1: c.vp.width, y1: c.vp.height };
    if (c.scan) { flow.push({ type: 'pic', kind: letters < 25 ? 'scan' : 'coded', rect: whole, ps: c.ps.flatMap(Layout.withTwins), page: c.n }); continue; }
    const under = r => c.ps.filter(p => p.x + p.w / 2 > r.x0 && p.x + p.w / 2 < r.x1 && (p.y0 + p.y1) / 2 > r.y0 && (p.y0 + p.y1) / 2 < r.y1).reduce((s, p) => s + squash(p.str).length, 0);
    const lone = Layout.runs(c.ps.filter(p => !p.rot)); // lines around ordinary paragraphs (heading bars, boxes) do not make a table
    const tabular = r => { const q = lone.filter(l => l.x0 > r.x0 - 3 && l.x1 < r.x1 + 3 && l.base > r.y0 && l.base < r.y1), prose = q.filter(l => l.x1 - l.x0 > .72 * (r.x1 - r.x0) && l.n > 25).length; return prose < q.length * .4; };
    const bar1 = r => r.y1 - r.y0 < 80 && (t => t.length && t.every(p => p.fs > info.body * 1.08))(c.ps.filter(p => p.x < r.x1 + 6 && p.x + p.w > r.x0 - 6 && p.y0 < r.y1 && p.y1 > r.y0));
    let pics = merge(c.img.map(clip).filter(r => r.x1 - r.x0 > 14 && r.y1 - r.y0 > 14 && area(r) < A * .8 && under(r) < 220).map(r => ({ ...r, kind: 'picture' })), 1).filter(r => under(r) < 400);
    pics = merge([...pics, ...Layout.ruled(c.hl, c.vp.width).map(clip).filter(tabular)], 0);
    const txt = c.ps.map(p => ({ x0: p.x - 2, x1: p.x + p.w + 2, y0: p.y0 - 2, y1: p.y1 + 2 }));
    const extra = leftovers(c, [...txt, ...pics]).map(clip).filter(r => area(r) > 90);
    pics = merge([...pics, ...extra.filter(r => under(r) < 220 && !bar1(r))], 0);
    const loose = extra.filter(r => under(r) >= 220 || bar1(r)).map(r => ({ deco: bar1(r), type: 'pic', kind: 'drawn', rect: r, ps: [], page: c.n })); // drawing mixed with much text: shown as well as the text
    const bl = Layout.page(c.ps, c.vp, info, pics); bl.forEach(x => { x.page = c.n; }); flow.push(...bl, ...loose);
  }
  // sections and paragraphs; a paragraph cut by a column or page end is joined again
  const secs = []; let sec = null, lastP = null, n = 0; const margins = [], edgePics = [];
  const newSec = b => { sec = { head: b, title: '', items: [], pics: [], para: 0 }; secs.push(sec); lastP = null; };
  newSec(null);
  for (const b of flow) {
    if (b.type === 'margin') { margins.push(b); continue; }
    if (b.type === 'pic') { const c = pages.find(c => c.n === b.page), r = b.rect; if (b.deco || b.kind === 'drawn' && r.y1 - r.y0 < 42 && (r.y1 < c.vp.height * .1 || r.y0 > c.vp.height * .915)) edgePics.push(b); else sec.pics.push(b); continue; }
    if (b.type === 'h') { const t = Layout.textOf([b], words); newSec(b); Object.assign(sec, t, { title: clean(t.segs.filter(s => !s.hide).map(s => s.s).join('')), page: b.page }); continue; }
    if (b.type === 'cap' || b.type === 'small') { sec.items.push({ kind: b.type, bs: [b] }); continue; }
    if (lastP && (b.type === 'p') && Layout.runsOn(lastP.bs[lastP.bs.length - 1], b) && (b.page !== lastP.bs[lastP.bs.length - 1].page || /^\s*[\p{Ll}\d(]/u.test(b.lines[0].text) || b.lines[0].x0 > lastP.bs[lastP.bs.length - 1].lines[0].x1 - 20)) { lastP.bs.push(b); continue; }
    lastP = { kind: b.type, bs: [b] }; sec.items.push(lastP);
  }
  const fixes = (store.get('fixes', {})[docId] || {}).f || {};
  for (const s of secs) {
    const units = []; let para = 0, intro = false;
    const all = s.items.filter(i => i.kind !== 'cap').map(i => i.bs.map(b => b.lines.map(l => l.text).join(' ')).join(' ')).join(' ');
    if ((all.match(/\b(?:19|20)\d\d[a-z]?\s?[;:]\s?\d+/g) || []).length > Math.max(3, all.length / 280)) s.items.forEach(i => { if (i.kind !== 'cap') i.refs = true; });
    for (const it of s.items) {
      const t = Layout.textOf(it.bs, words), shown = t.segs.map(x => x.hide ? '\u0001'.repeat(x.s.length) : x.s).join(''); para++;
      const forCut = t.segs.map(x => x.hide ? '\u0001'.repeat(x.s.length) : x.up && /^[\d,\s–-]+$/.test(x.s) ? x.s.replace(/\S/g, '’') : x.s).join(''); // raised reference numbers must not glue two sentences together
      const pageAt = pos => { const g = t.segs.filter(x => x.at <= pos && x.page).pop() || t.segs.find(x => x.page); return g ? g.page : it.bs[0].page; };
      const follow = it.kind === 'li' && (intro || /^\s*(?:\(?\d{1,2}[.)]|\(?[a-z][.)])\s/.test(t.text));
      const isRef = refsAll(it, s); (isRef && shown.length < 600 ? [[0, shown.length]] : Engine.split(forCut)).forEach(([f, z], i) => {
        const prev = units[units.length - 1];
        if (!squash(t.text.slice(f, z)) && prev && prev.t === t) { prev.to = z; return; }
        units.push({ n: ++n, t, from: f, to: z, text: shown.slice(f, z), flat: shown.slice(f, z).replace(/\u0001/g, ''), para, kind: it.kind, refs: isRef, page: pageAt(f), pageTo: pageAt(z - 1), hang: follow || (it.kind === 'li' && i > 0) });
      });
      intro = /[:]\s*$/.test(t.text) || (intro && it.kind === 'li');
    }
    s.units = units; s.rule = s.title;
    const main = units.filter(u => (u.kind === 'p' || u.kind === 'li') && !u.refs);
    const as = Engine.assign(s.title, main.map(u => ({ text: u.text, para: u.para })), null);
    main.forEach((u, i) => { Object.assign(u, as[i]); if (u.hang && i && u.g !== 'plain') Object.assign(u, { g: main[i - 1].g, label: main[i - 1].label, fam: main[i - 1].fam, lean: true }); else if (u.lean && i) Object.assign(u, { g: main[i - 1].g, label: main[i - 1].label, fam: main[i - 1].fam }); u.auto = u.g; });
    main.forEach((u, i) => { u.fp = u.page + '|' + Engine.fp(u.flat); const f = fixes[u.fp]; if (f) { const gi = Engine.groupInfo(f[0]) || [f[0].replace(/^my:/, ''), 'sub']; Object.assign(u, { g: f[0], label: gi[0], fam: gi[1], lean: false, fixed: true }); } else if (u.lean && i) { const p = main[i - 1]; Object.assign(u, { g: p.g, label: p.label, fam: p.fam }); } });
    units.forEach(u => { if (u.kind === 'cap') Object.assign(u, { g: 'cap', label: 'Figure and table titles', fam: 'none', fixedOrder: true }); else if (u.refs) Object.assign(u, { g: 'refs', label: 'References', fam: 'none', fixedOrder: true }); else if (u.kind === 'small') Object.assign(u, { g: 'small', label: 'Small print', fam: 'none', fixedOrder: true }); });
  }
  const flowEnd = [...secs].reverse().flatMap(s => [...s.units].reverse()).find(u => u.kind === 'p');
  const first = secs.flatMap(s => s.units).find(u => u.kind === 'p');
  return { a, b, secs, edgePics, from: first && first.page === a && a > 1 && /^\s*\p{Ll}/u.test(first.text) && secs.findIndex(s => s.units.includes(first)) === secs.findIndex(s => s.head || s.units.length), margins: margins.map(m => ({ ...Layout.textOf([m], null), page: m.page })), pages, count: n, cont: flowEnd && b < doc.numPages && !/[.?!:][)\]”’"'\d,–\s]*$/.test(flowEnd.text) ? flowEnd : null };
}

const refsAll = (it, s) => it.refs || (it.kind !== 'cap' && /^(references|bibliography|further reading|suggested reading|selected (?:references|readings))/i.test(s.title));

/* ----- 5. draw ----- */
const NEG = /\b(?:not|no|negative|absent|absence|lacks?|lacking|without|never|rarely|usually absent|neither|nor|except|unlike|loss of)\b/gi;
const NUM = /(?:[<>≤≥~±]\s?)?\d+(?:[.,]\d+)*(?:\s?[–-]\s?\d+(?:\.\d+)?)?(?:\s?%|:\d+|\s?(?:mm²|mm|cm|µm|nm|years?|months?|days?|weeks?|hours?|kg|mg|g|mL|dL)\b)?/g;
function classes(t, mk) { const c = new Array(t.length).fill(''); const put = (a, b, k) => { for (let i = a; i < b; i++) c[i] = c[i] ? c[i] + ' ' + k : k; }; mk.forEach(([a, b]) => put(a, b, 'k')); for (const m of t.matchAll(NUM)) if (!/[A-Za-z\d]/.test(t[m.index - 1] || '') && !/[A-Za-z]/.test(t[m.index + m[0].length] || '')) put(m.index, m.index + m[0].length, 'n'); for (const m of t.matchAll(NEG)) put(m.index, m.index + m[0].length, 'x'); return c; }
function stretch(t, from, to, cl) {
  const f = document.createDocumentFragment();
  for (const s of t.segs) {
    const a = Math.max(from, s.at), b = Math.min(to, s.at + s.s.length); if (a >= b) continue;
    let i = a; while (i < b) { const k = cl ? cl[i - from] : ''; let j = i + 1; while (j < b && (cl ? cl[j - from] : '') === k) j++;
      const cs = [k, s.bold && 'b', s.ital && 'i', s.up && 'up', s.dn && 'dn', s.hide && 'hy'].filter(Boolean).join(' '), e = h('span', cs, s.s.slice(i - s.at, j - s.at));
      if (s.page) { e.dataset.i = s.page + ':' + s.item + ':' + (s.off + i - s.at); } f.append(e); i = j; }
  }
  return f;
}
function crop(c, r) {
  const k = c.k, x = Math.max(0, Math.floor(r.x0 * k)), y = Math.max(0, Math.floor(r.y0 * k)), w = Math.min(c.canvas.width - x, Math.ceil((r.x1 - r.x0) * k)), hh = Math.min(c.canvas.height - y, Math.ceil((r.y1 - r.y0) * k));
  const cv = h('canvas'); cv.width = Math.max(1, w); cv.height = Math.max(1, hh); cv.getContext('2d').drawImage(c.canvas, x, y, w, hh, 0, 0, w, hh); cv.style.maxWidth = (r.x1 - r.x0) * 1.7 + 'px'; return cv;
}
const KIND = { table: 'Table, shown as printed', picture: 'Picture', drawn: 'Drawing or figure on the page', scan: 'This page has no readable text, so it is shown as printed', coded: 'This part cannot be read as text, so it is shown as printed' };
function draw(m) {
  const bx = h('div', 'pg'), multi = m.b > m.a;
  const fig = p => { const w = h('figure', 'wh'), c = m.pages.find(c => c.n === p.page); w.dataset.p = p.page; w.dataset.r = [p.rect.x0, p.rect.y0, p.rect.x1, p.rect.y1].join(','); w.dataset.items = p.ps.map(x => x.i).join(','); w.append(h('figcaption', '', (KIND[p.kind] || 'Picture') + (multi ? ' (page ' + p.page + ')' : '')), crop(c, p.rect)); w.onclick = () => mark(p.page, [p.rect]); return w; };
  if (m.from) bx.append(h('p', 'cont', 'The first sentence starts on page ' + (m.a - 1) + '.'));
  for (const s of m.secs) {
    if (!s.head && !s.units.length && !s.pics.length) continue;
    const se = h('section');
    if (s.head) { const H = h('h2', Layout.oddCase(s.text) ? 'odd' : ''); H.append(stretch(s, 0, s.text.length)); se.append(H); }
    const g = new Map(); for (const u of s.units) { if (!g.has(u.g)) g.set(u.g, []); g.get(u.g).push(u); }
    const late = k => ({ other: 1, cap: 2, small: 3, refs: 4 })[k] || 0;
    for (const k of [...g.keys()].sort((a, b) => late(a) - late(b))) { const us = g.get(k), L = us[0].label, e = h('div', 'gr f-' + us[0].fam + (L ? '' : ' nol')); if (L) { const lb = h('div', 'lb'); lb.append(h('span', '', L)); e.append(lb); } const ls = h('div', 'ls'); us.forEach(u => ls.append(line(u, multi))); e.append(ls); se.append(e); }
    for (const p of s.pics) se.append(fig(p));
    bx.append(se);
  }
  if (m.cont) bx.append(h('p', 'cont', 'The last sentence runs on to page ' + (m.b + 1) + '. Use “pages at once” to see it whole.'));
  if (m.margins.length || m.edgePics.length) { const d = h('details', 'mg'); d.append(h('summary', '', 'Page headers, footers, side text and heading bars')); m.margins.forEach(x => { const p = h('p'); p.append(stretch(x, 0, x.text.length)); d.append(p); }); m.edgePics.forEach(p => d.append(fig(p))); bx.append(d); }
  return bx;
}
function line(u, multi) {
  const row = h('div', 'ln' + (u.lean ? ' lean' : '') + (u.kind === 'li' ? ' li' : '')); row.dataset.n = u.n;
  const no = h('button', 'no', u.n); no.title = 'Show this on page ' + u.page; no.onclick = () => jump(u);
  const tx = h('div', 'tx'), t = u.text, cl = u.fixedOrder ? null : classes(t, u.marks || []), cuts = [0];
  if (t.length > 130) for (let i = 0, d = 0; i < t.length; i++) { if ('([{'.includes(t[i])) d++; if (')]}'.includes(t[i])) d--; if (t[i] === ';' && d <= 0 && t.length - i > 12) cuts.push(i + 1); }
  cuts.push(t.length);
  for (let i = 0; i + 1 < cuts.length; i++) { const s = h('span', cuts.length > 2 ? 'pc' : ''); s.append(stretch(u.t, u.from + cuts[i], u.from + cuts[i + 1], cl && cl.slice(cuts[i], cuts[i + 1]))); tx.append(s); }
  if (multi) tx.append(h('small', 'pp', ' p. ' + u.page));
  row.append(no, tx);
  if (!u.fixedOrder && u.g !== 'plain') { const mv = h('button', 'mv', '⇄'); mv.title = 'Move to another group'; mv.onclick = () => menu(u, row); row.append(mv); if (u.fixed) row.classList.add('fixed'); }
  return row;
}

/* ----- 6. proof: read the page's text again, straight from the PDF, and find every character of it on the screen exactly once ----- */
async function prove(m, bx) {
  const got = new Map(), add = (k, o, s) => { if (!got.has(k)) got.set(k, []); got.get(k).push([o, s]); };
  bx.querySelectorAll('[data-i]').forEach(e => { const [p, i, o] = e.dataset.i.split(':'); add(p + ':' + i, +o, e.textContent); });
  let chars = 0, inPics = 0, bad = '';
  for (const c of m.pages) {
    const tc = await c.page.getTextContent(), figs = [...bx.querySelectorAll('figure[data-p="' + c.n + '"]')];
    const pic = new Map(); figs.forEach(f => f.dataset.items && f.dataset.items.split(',').forEach(i => pic.set(+i, (pic.get(+i) || 0) + 1)));
    const pos = new Map(c.ps.flatMap(Layout.withTwins).map(p => [p.i, p]));
    tc.items.forEach((it, i) => {
      const want = it.str === undefined ? '' : squash(it.str); if (!want || bad) return; chars += want.length;
      const parts = got.get(c.n + ':' + i);
      if (pic.has(i)) { inPics += want.length; if (parts || pic.get(i) > 1) bad = 'something is shown twice on page ' + c.n;
        const p = pos.get(i), f = figs.find(f => f.dataset.items.split(',').includes(String(i))).dataset.r.split(',').map(Number); if (!p || Math.max(0, p.x) < f[0] - 1 || Math.min(c.vp.width, p.x + p.w) > f[2] + 1 || Math.max(0, p.y0) < f[1] - 1 || Math.min(c.vp.height, p.y1) > f[3] + 1) bad = 'a picture misses part of page ' + c.n; return; }
      if (!parts) { bad = 'words are missing from page ' + c.n; return; }
      parts.sort((a, b) => a[0] - b[0]); let o = 0; for (const [q, s] of parts) { if (q !== o) { bad = 'a word is repeated or cut on page ' + c.n; return; } o += s.length; }
      if (squash(parts.map(x => x[1]).join('')) !== want) bad = 'a word differs on page ' + c.n;
      got.delete(c.n + ':' + i);
    });
  }
  if (!bad && got.size) { for (const v of got.values()) if (v.some(x => squash(x[1]))) bad = 'extra words are shown'; }
  const seen = bx.querySelectorAll('.ln').length; if (!bad && seen !== m.count) bad = 'a sentence is missing';
  return { ok: !bad, why: bad, chars, inPics, shown: seen, total: m.count };
}

/* ----- 7. moving around ----- */
async function go(n) {
  if (!doc) return; const tk = ++token; at = Math.min(doc.numPages, Math.max(1, n | 0 || 1)); const a = at, b = Math.min(doc.numPages, a + span - 1);
  const saved = store.get('at', {}); delete saved[docId]; saved[docId] = a; const ks = Object.keys(saved); if (ks.length > 60) delete saved[ks[0]]; store.set('at', saved);
  toolbar(null); left.replaceChildren(h('p', 'wait', 'Reading page ' + a + (b > a ? ' to ' + b : '') + '…')); right.replaceChildren();
  try {
    const m = await build(a, b, tk); if (!m || tk !== token) return;
    const bx = draw(m), p = await prove(m, bx); if (tk !== token) return;
    S = { m, p }; left.replaceChildren(p.ok ? bx : h('p', 'bad', 'The check failed: ' + p.why + '. The page is shown as printed instead. Tell Claude the PDF and page number.'));
    m.pages.forEach(c => { const w = h('div', 'op'); w.dataset.n = c.n; w.append(h('div', 'cap', pageName(c.n)), c.canvas); c.wrap = w; right.append(w); });
    toolbar(m, p); setView(p.ok ? view : 'original', true); left.scrollTop = right.scrollTop = 0; scrollTo(0, 0);
    drop(new Set(m.pages.map(c => c.n)));
  } catch (e) { if (tk === token) { console.error(e); left.replaceChildren(h('p', 'bad', 'This page could not be read (' + (e && e.message || e) + ').')); } }
}
const pageName = n => 'Page ' + n + (labels && labels[n - 1] && labels[n - 1] !== String(n) ? ' (printed ' + labels[n - 1] + ')' : '');
function setView(v, quiet) { if (!quiet) { view = v; store.set('view', v); } document.body.dataset.view = v; bar.querySelectorAll('.seg button').forEach(b => { const o = b.dataset.v === v; b.classList.toggle('on', o); b.setAttribute('aria-pressed', o); }); }
function toolbar(m, p) {
  bar.replaceChildren(); const B = (t, f, on) => { const b = h('button', 'tb' + (on ? ' on' : ''), t); b.onclick = f; return b; };
  const pv = B('‹', () => go(at - span)), nx = B('›', () => go(at + span)); pv.setAttribute('aria-label', 'Previous'); nx.setAttribute('aria-label', 'Next'); pv.disabled = at <= 1; nx.disabled = at + span > doc.numPages;
  const i = h('input', 'pn'); i.type = 'text'; i.inputMode = 'numeric'; i.value = at; i.setAttribute('aria-label', 'Page'); i.onkeydown = e => { if (e.key === 'Enter') { i.blur(); } }; i.onfocus = () => i.select(); i.onchange = () => go(parseInt(i.value, 10) || at);
  const sp = h('select'); sp.setAttribute('aria-label', 'Pages at once'); [1, 2, 3, 5].forEach(v => { const o = h('option', '', v + (v > 1 ? ' pages' : ' page') + ' at once'); o.value = v; o.selected = v === span; sp.append(o); }); sp.onchange = () => { span = +sp.value; store.set('span', span); go(at); };
  bar.append(B('Open', () => $('#file').click()), B('Contents', () => { toc.hidden = !toc.hidden; }), pv, i, h('span', 'of', 'of ' + doc.numPages), nx, sp);
  const seg = h('div', 'seg'); [['grouped', 'Grouped'], ['both', 'Side by side'], ['original', 'Original']].forEach(([v, t]) => { const b = h('button', '', t); b.dataset.v = v; b.onclick = () => (!S || S.p.ok) && setView(v); seg.append(b); }); bar.append(seg);
  if (p) { const t = p.ok ? (p.total ? '✓ ' + p.shown + ' of ' + p.total + ' sentences shown' : '✓ Shown as printed') : '✕ Check failed: showing the original'; const c = h('div', 'ct ' + (p.ok ? 'ok' : 'no'), t); c.title = p.chars.toLocaleString() + ' characters compared with the PDF' + (p.inPics ? ', ' + p.inPics.toLocaleString() + ' of them inside tables or pictures' : ''); bar.append(c); }
  bar.append(h('div', 'sp'));
  const f = store.get('fixes', {}), k = Object.values(f).reduce((s, d) => s + Object.keys(d.f).length, 0); if (k) { const c = B('Copy ' + k + ' correction' + (k > 1 ? 's' : '') + ' for Claude', () => copyFixes(c)); bar.append(c); }
  const hl = store.get('hl', true); left.classList.toggle('nohl', !hl); bar.append(B('Highlights', () => { store.set('hl', !store.get('hl', true)); toolbar(S && S.m, S && S.p); setView(document.body.dataset.view, true); }, hl));
  const size = d => { const v = Math.min(26, Math.max(13, store.get('fs', 17) + d)); store.set('fs', v); left.style.fontSize = v + 'px'; }; size(0);
  const mi = B('A−', () => size(-1)), pl = B('A+', () => size(1)); mi.setAttribute('aria-label', 'Smaller text'); pl.setAttribute('aria-label', 'Larger text'); bar.append(mi, pl);
}
function rects(u) { const by = {}; for (const s of u.t.segs) { if (!s.page || s.at + s.s.length <= u.from || s.at >= u.to) continue; const n = s.s.length || 1, a = Math.max(0, u.from - s.at) / n, b = Math.min(n, u.to - s.at) / n; (by[s.page] ||= []).push({ x0: s.x + s.w * a, x1: s.x + s.w * b, y0: s.y, y1: s.y + s.h }); } return by; }
function jump(u) { if (document.body.dataset.view === 'grouped') setView('original', true); const r = rects(u); right.querySelectorAll('.hl').forEach(e => e.remove()); let first = true; for (const p in r) { mark(+p, r[p], !first); first = false; } }
function mark(p, rs, add) {
  if (document.body.dataset.view === 'grouped') return; if (!add) right.querySelectorAll('.hl').forEach(e => e.remove()); const c = S.m.pages.find(c => c.n === p); if (!c) return; let f = null;
  for (const r of rs) { const e = h('div', 'hl'); Object.assign(e.style, { left: r.x0 / c.vp.width * 100 + '%', width: (r.x1 - r.x0) / c.vp.width * 100 + '%', top: 'calc(28px + (100% - 28px) * ' + r.y0 / c.vp.height + ')', height: 'calc((100% - 28px) * ' + (r.y1 - r.y0) / c.vp.height + ')' }); c.wrap.append(e); f ||= e; }
  if (f && !add) f.scrollIntoView({ block: 'center' });
}
addEventListener('keydown', e => { if (!doc || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === 'ArrowRight' || e.key === 'PageDown' && e.shiftKey) go(Math.min(at + span, doc.numPages)); else if (e.key === 'ArrowLeft') go(at - span); });
async function drawToc() {
  toc.replaceChildren(); toc.hidden = true; const o = await doc.getOutline().catch(() => null);
  if (!o || !o.length) { toc.append(h('p', 'note', 'This PDF has no list of contents.')); return; }
  const add = (list, into) => { for (const x of list) { const go1 = async () => { let d = x.dest; if (typeof d === 'string') d = await doc.getDestination(d); if (!d) return; const n = typeof d[0] === 'number' ? d[0] : await doc.getPageIndex(d[0]); if (innerWidth < 1000) toc.hidden = true; go(n + 1); };
      const b = h('button', 'ti', clean(x.title)); b.onclick = go1; if (x.items && x.items.length) { const d = h('details'), s = h('summary'); s.append(b); d.append(s); d.addEventListener('toggle', () => { if (d.open && d.children.length === 1) { const k = h('div', 'in'); add(x.items, k); d.append(k); } }); into.append(d); } else into.append(b); } };
  add(o, toc);
}

/* ----- 8. corrections: kept in this browser; the copied list holds the file name, page, groups and a fingerprint, never the text ----- */
function setFix(u, g) { const f = store.get('fixes', {}), d = f[docId] ||= { name: docName, f: {} }; if (g === u.auto) delete d.f[u.fp]; else d.f[u.fp] = [g, u.auto, u.sec || '']; if (!Object.keys(d.f).length) delete f[docId]; store.set('fixes', f); const y = [left.scrollTop, scrollY]; go(at).then(() => { left.scrollTop = y[0]; scrollTo(0, y[1]); }); }
function menu(u, row) {
  const old = left.querySelector('.mn'); if (old) { const same = old.parentNode === row; old.remove(); if (same) return; }
  const m = h('div', 'mn'); m.append(h('b', '', 'Move sentence ' + u.n + ' to')); const seen = new Set(), add = (g, l, f) => { if (seen.has(g)) return; seen.add(g); const b = h('button', 'f-' + f + (g === u.g ? ' on' : ''), l); b.onclick = () => setFix(u, g); m.append(b); };
  const s = S.m.secs.find(s => s.units.includes(u)); s.units.forEach(i => !i.fixedOrder && i.g !== 'plain' && add(i.g, i.label || 'Other', i.fam)); Engine.labels(s.title).forEach(x => add(...x));
  const i = h('input'); i.placeholder = 'New group name'; i.onkeydown = e => { if (e.key === 'Enter' && i.value.trim()) setFix(u, 'my:' + i.value.trim()); }; const ok = h('button', '', 'Add'); ok.onclick = () => i.value.trim() && setFix(u, 'my:' + i.value.trim()); m.append(i, ok); row.append(m);
}
async function copyFixes(b) { const f = store.get('fixes', {}); let t = 'PDF regroup corrections (v' + VERSION + ')\n'; for (const d in f) for (const k in f[d].f) t += f[d].name + ' | page ' + k.split('|')[0] + ' | ' + f[d].f[k][1] + ' → ' + f[d].f[k][0] + ' | ' + k.split('|')[1] + '\n'; try { await navigator.clipboard.writeText(t); b.textContent = 'Copied. Paste it to Claude'; } catch (e) { const a = h('textarea', 'ta'); a.value = t; bar.append(a); a.select(); } }
window.__pdfr = { prove, go, open, state: () => S, busy: () => !!left.querySelector('.wait'), marks: n => { const c = cache.get(n); return { r: Layout.ruled(c.hl, c.vp.width), hl: c.hl.length, s: c.hl.slice(0, 400).map(l => [l.x0, l.x1, l.y].map(Math.round).join(',')) }; }, setSpan: v => { span = v; }, pages: () => doc && doc.numPages };
