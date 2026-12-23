/* ---------- PAGE: reads the WHO page, draws the grouped view beside it, proves nothing is missing ---------- */
(() => {
  if (typeof document === 'undefined') return;
  // helper apps may hand the script a wrapped window, so ask for the frame instead of comparing window objects
  try { if (window.frameElement) return; } catch (e) { return; }
  if (document.documentElement.dataset.whoRegroup) return;
  document.documentElement.dataset.whoRegroup = 'on';
  const VERSION = '__VERSION__';
  // Corrections Claude has built in: {'/chaptercontent/45/38': {'Histopathology|7': ['nuc', fingerprint]}}
  const BUILTIN = __FIXES__;
  const ATOMIC = 'table,img,svg,figure,video,canvas,iframe,object,button,input,select,textarea';
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/;
  const norm = s => s.replace(/[\s\u200b\ufeff]+/g, '');          // compare every visible character; ignore only blank space
  const clean = s => s.replace(/\s+/g, ' ').trim();
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('whoRegroup.' + k)) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('whoRegroup.' + k, JSON.stringify(v)); } catch (e) { /* private window: settings last for this page only */ } } };
  const page = () => location.pathname.replace(/\/$/, '');
  const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  /* ----- 1. read the page ----- */
  const INLINE = /^(A|ABBR|B|BDI|BDO|CITE|CODE|EM|FONT|I|LABEL|MARK|Q|S|SMALL|SPAN|STRONG|SUB|SUP|TIME|U|VAR|WBR|BR)$/;
  const isInline = e => INLINE.test(e.tagName) && !e.querySelector('p,div,ul,ol,li,dl,table,h1,h2,h3,h4,h5,h6,section,article');
  // WHO writes each section as <div class="description"><p>heading</p><span class="description">text</span></div>
  function findRoot() {
    const d = [...document.querySelectorAll('div.description')].filter(x => x.firstElementChild && !x.parentElement.closest('.modal'));
    if (!d.length) return null;
    let r = d[0].parentElement; while (r && !d.every(x => r.contains(x))) r = r.parentElement;
    if (!r || r === document.body) return null;
    return { root: r, hs: new Set(d.map(x => x.firstElementChild).filter(x => clean(x.textContent) && clean(x.textContent).length < 120 && x.nextElementSibling)) };
  }
  // the section list WHO shows at the left of the page: every name on it must have arrived in the text
  const navNames = () => [...document.querySelectorAll('.chapcon-nav-tabs li')].map(x => clean(x.textContent)).filter(Boolean);
  // cut the content into blocks. Every text node lands in exactly one block.
  function blocks(root, hs) {
    const out = []; let run = null;
    const flush = () => { if (run) { if (run.nodes.some(n => norm(n.textContent) || (n.querySelector && n.querySelector(ATOMIC)))) out.push(run); run = null; } };
    const visit = (el, li) => {
      for (const c of [...el.childNodes]) {
        if (c.nodeType === 3) { if (!run) run = { type: 'p', nodes: [], el, li }; run.nodes.push(c); continue; }
        if (c.nodeType !== 1 || SKIP.test(c.tagName)) continue;
        if (c.matches(ATOMIC)) { flush(); out.push({ type: 'whole', nodes: [c], el: c }); continue; }
        if (isInline(c) && !c.querySelector(ATOMIC)) { if (!run) run = { type: 'p', nodes: [], el, li }; run.nodes.push(c); continue; }
        flush();
        if (hs.has(c)) { out.push({ type: 'h', nodes: [c], el: c }); continue; }
        visit(c, c.tagName === 'LI' ? c : li); flush();
      }
    };
    visit(root, null); flush();
    for (const b of out) {
      b.text = b.nodes.map(n => n.textContent).join('');
      if (b.type !== 'p') continue;
      const t = clean(b.text); if (!t) continue;
      if (/^H[1-6]$/.test(b.el.tagName) || (t.length < 90 && !/[.;:,]$/.test(t) && !b.li && allBold(b))) b.type = 'sub';
    }
    return out;
  }
  function allBold(b) { return b.nodes.every(n => n.nodeType === 3 ? !norm(n.data) || weight(n.parentElement) >= 600 : !norm(n.textContent) || weight(deep(n)) >= 600); }
  const deep = e => { while (e.children.length === 1 && clean(e.children[0].textContent) === clean(e.textContent)) e = e.children[0]; return e; };
  const weight = e => parseInt(getComputedStyle(e).fontWeight, 10) || 400;

  /* ----- 2. copy one stretch of a block, keeping WHO's italics, links and superscripts ----- */
  let links = new WeakMap();
  function cloneStretch(nodes, from, to, cls) {
    let pos = 0; const frag = document.createDocumentFragment();
    const walk = (n, into) => {
      if (n.nodeType === 3) {
        const a = pos, b = pos + n.data.length; pos = b;
        const s = Math.max(a, from), e = Math.min(b, to); if (s >= e) return;
        let i = s; while (i < e) { const c = cls ? cls[i - from] : ''; let j = i + 1; while (j < e && (cls ? cls[j - from] : '') === c) j++; const piece = document.createTextNode(n.data.slice(i - a, j - a)); if (c) { const sp = h('span', c); sp.append(piece); into.append(sp); } else into.append(piece); i = j; }
        return;
      }
      if (n.nodeType !== 1) return;
      const len = n.textContent.length; if (len && (pos + len <= from || pos >= to)) { pos += len; return; }
      if (!len && !(pos >= from && pos < to)) return;
      const c = n.cloneNode(false); c.removeAttribute('id'); if (n.tagName === 'A' || n.onclick) links.set(c, n);
      for (const k of n.childNodes) walk(k, c);
      into.append(c);
    };
    nodes.forEach(n => walk(n, frag));
    return frag;
  }
  function cloneWhole(node) {
    const c = node.cloneNode(true); links.set(c, node);
    const a = node.querySelectorAll ? [...node.querySelectorAll('*')] : [], b = c.querySelectorAll ? [...c.querySelectorAll('*')] : [];
    a.forEach((x, i) => links.set(b[i], x)); return c;
  }

  /* ----- 3. build the model: sections > WHO sub-headings > groups > sentences ----- */
  const NEG = /\b(?:not|no|negative|absent|absence|lacks?|lacking|without|never|rarely|usually absent|neither|nor|except|unlike|loss of)\b/gi;
  const NUM = /(?:[<>≤≥~±]\s?)?\d+(?:[.,]\d+)*(?:\s?[–-]\s?\d+(?:\.\d+)?)?(?:\s?%|:\d+|\s?(?:mm²|mm|cm|years?|months?|kg|g)\b)?/g;
  const REFS = /\{[\s\d;,]+\}/g;                                  // WHO's PubMed numbers
  const blank = t => t.replace(REFS, m => ' '.repeat(m.length));  // same length, so positions still match
  function classes(t, marks) {
    const c = new Array(t.length).fill('');
    const put = (a, b, k) => { for (let i = a; i < b; i++) c[i] = c[i] ? c[i] + ' ' + k : k; };
    for (const m of t.matchAll(REFS)) put(m.index, m.index + m[0].length, 'r');
    t = blank(t); marks.forEach(([a, b]) => put(a, b, 'k'));
    for (const m of t.matchAll(NUM)) if (!/[A-Za-z\d]/.test(t[m.index - 1] || '') && !/[A-Za-z]/.test(t[m.index + m[0].length] || '')) put(m.index, m.index + m[0].length, 'n');
    for (const m of t.matchAll(NEG)) put(m.index, m.index + m[0].length, 'x');
    return c;
  }
  function model(root, hs) {
    const bl = blocks(root, hs), secs = []; let sec = null, part = null, n = 0;
    const newPart = b => { part = { head: b, title: b ? clean(b.text) : '', items: [], para: 0 }; sec.parts.push(part); };
    const newSec = b => { sec = { head: b, title: b ? clean(b.text) : '', parts: [] }; secs.push(sec); newPart(null); };
    newSec(null);
    bl.forEach((b, bi) => {
      b.order = bi;
      if (b.type === 'h') return newSec(b);
      if (b.type === 'sub') return newPart(b);
      part.para++;
      if (b.type === 'whole' || !sec.head) { part.items.push({ whole: true, b, para: part.para }); return; }
      const cuts = Engine.split(b.text);
      cuts.forEach(([a, z]) => { const text = b.text.slice(a, z); if (!norm(text) && part.items.length) { const p = part.items[part.items.length - 1]; if (p.b === b) { p.to = z; p.text = b.text.slice(p.from, z); return; } }
        part.items.push({ n: ++n, b, from: a, to: z, text, para: part.para }); });
    });
    // names of subtypes come from WHO's own Subtype(s) section on this page
    const st = secs.find(s => /^subtype/i.test(s.title));
    const names = st ? st.parts.flatMap(p => p.items.filter(i => !i.whole).map(i => i.text.trim())) : [];
    const subs = Engine.subtypeNames(names, clean((document.querySelector('h1') || {}).textContent || ''));
    const fixes = { ...(BUILTIN[page()] || {}), ...((store.get('fixes', {}))[page()] || {}) };
    let moved = 0;
    secs.forEach(s => s.parts.forEach(p => {
      const its = p.items.filter(i => !i.whole);
      const title = p.title && Engine.known(p.title) ? p.title : s.title;
      p.rule = title;
      const as = Engine.assign(title, its.map(i => ({ text: blank(i.text), para: i.para })), subs); its.forEach((it, i) => { Object.assign(it, as[i]); it.auto = it.g; });
      its.forEach((it, i) => {
        it.key = s.title + '|' + it.n; it.code = /^icd/i.test(s.title); const f = fixes[it.key];
        if (f && f[1] === Engine.fp(it.text)) { const gi = Engine.groupInfo(f[0]) || [f[0].replace(/^my:/, ''), 'sub']; it.g = f[0]; it.label = gi[0]; it.fam = gi[1]; it.lean = false; it.fixed = true; moved++; }
        else if (it.lean && i && !it.fixed) { it.g = its[i - 1].g; it.label = its[i - 1].label; it.fam = its[i - 1].fam; }
      });
    }));
    return { secs, count: n, blocks: bl, moved, root };
  }

  /* ----- 4. draw ----- */
  function line(it) {
    const row = h('div', 'ln' + (it.lean ? ' lean' : '')); row.dataset.n = it.n;
    const no = h('button', 'no', it.n); no.title = 'Show this sentence in the original page'; no.onclick = () => jump(it);
    const tx = h('div', 'tx'); const t = it.text, cl = it.code ? null : classes(t, it.marks || []);
    // long sentences break onto a new row after each semicolon; no character is touched
    const cuts = [0]; if (t.length > 130) for (let i = 0, d = 0; i < t.length; i++) { if ('([{'.includes(t[i])) d++; if (')]}'.includes(t[i])) d--; if (t[i] === ';' && d <= 0 && t.length - i > 12) cuts.push(i + 1); }
    cuts.push(t.length);
    for (let i = 0; i + 1 < cuts.length; i++) { const s = h('span', cuts.length > 2 ? 'pc' : ''); s.append(cloneStretch(it.b.nodes, it.from + cuts[i], it.from + cuts[i + 1], cl && cl.slice(cuts[i], cuts[i + 1]))); tx.append(s); }
    row.append(no, tx);
    if (it.g !== 'plain') { const mv = h('button', 'mv', '⇄'); mv.title = 'Move to another group'; mv.onclick = () => menu(it, row); row.append(mv); if (it.fixed) row.classList.add('fixed'); }
    return row;
  }
  function draw(m) {
    links = new WeakMap(); const box = h('div', 'pg');
    m.secs.forEach(s => {
      const se = h('section'); if (s.head) { const H = h('h2'); H.dataset.o = s.head.order; H.append(cloneStretch(s.head.nodes, 0, s.head.text.length)); se.append(H); }
      s.parts.forEach(p => {
        if (p.head) { const H = h('h3'); H.dataset.o = p.head.order; H.append(cloneStretch(p.head.nodes, 0, p.head.text.length)); se.append(H); }
        const g = new Map(); const wholes = [];
        p.items.forEach(it => { if (it.whole) { wholes.push(it); return; } if (!g.has(it.g)) g.set(it.g, []); g.get(it.g).push(it); });
        // "Other" always last, everything else in the order WHO first mentions it
        const keys = [...g.keys()].sort((a, b) => (a === 'other') - (b === 'other'));
        keys.forEach(k => { const its = g.get(k), L = its[0].label; const e = h('div', 'gr f-' + its[0].fam + (L ? '' : ' nol')); if (L) { const lb = h('div', 'lb'); lb.append(h('span', '', L)); e.append(lb); } const l = h('div', 'ls'); its.forEach(i => l.append(line(i))); e.append(l); se.append(e); });
        wholes.forEach(it => { const w = h('div', 'wh'); w.dataset.o = it.b.order; if (it.b.type === 'whole') w.append(cloneWhole(it.b.nodes[0])); else w.append(cloneStretch(it.b.nodes, 0, it.b.text.length)); se.append(w); });
      });
      if (se.childNodes.length) box.append(se);
    });
    return box;
  }

  /* ----- 5. proof: rebuild the page's full text from what is on screen and compare it with WHO's, character by character ----- */
  function prove(m, box) {
    const raw = []; const w = document.createTreeWalker(m.root, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) if (!n.parentElement.closest('script,style,noscript,template')) raw.push(n.data);
    const want = norm(raw.join(''));
    const byBlock = new Map(), add = (o, k, t) => { if (!byBlock.has(o)) byBlock.set(o, []); byBlock.get(o).push([k, t]); };
    box.querySelectorAll('[data-o]').forEach(e => add(+e.dataset.o, 0, e.textContent));
    const its = new Map(); m.secs.forEach(s => s.parts.forEach(p => p.items.forEach(i => { if (!i.whole) its.set(i.n, i); })));
    const seen = new Set(); let dup = 0;
    box.querySelectorAll('.ln').forEach(e => { const k = +e.dataset.n; if (seen.has(k)) dup++; seen.add(k); add(its.get(k).b.order, k, e.querySelector('.tx').textContent); });
    const got = norm([...byBlock.keys()].sort((a, b) => a - b).map(o => byBlock.get(o).sort((a, b) => a[0] - b[0]).map(x => x[1]).join('')).join(''));
    const cnt = (e, q) => e.querySelectorAll(q).length;
    const pics = ['img', 'table', 'a'].every(q => cnt(m.root, q) <= cnt(box, q));
    let at = -1; if (want !== got) { at = 0; while (want[at] === got[at]) at++; }
    return { ok: want === got && !dup && seen.size === m.count && pics, shown: seen.size, total: m.count, chars: want.length, at, why: want !== got ? 'text differs at character ' + at : dup ? 'a sentence appears twice' : !pics ? 'a picture, table or link is missing' : '' };
  }

  /* ----- 6. toolbar and behaviour ----- */
  let host, sh, bar, body, cur = null, state = null, watcher = null, orig = false;
  function mount() {
    host = h('div'); host.id = 'who-regroup'; sh = host.attachShadow({ mode: 'open' });
    const st = h('style'); st.textContent = CSS_TEXT; bar = h('div', 'bar'); body = h('div', 'bd'); sh.append(st, bar, body);
    sh.addEventListener('click', e => {   // links and thumbnails still do what they do on the WHO page
      const path = e.composedPath(); for (const x of path) { if (x === sh) break; const o = links.get(x); if (o) { if (x.tagName === 'A' && x.href && x.target === '_blank') return; e.preventDefault(); o.click(); return; } }
    });
  }
  const fab = h('button'); fab.textContent = 'Group this page'; fab.id = 'who-regroup-start';
  fab.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483000;padding:12px 18px;border:0;border-radius:24px;background:#17506b;color:#fff;font:600 16px system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.25);cursor:pointer';
  fab.onclick = () => { store.set('on', true); start(); };

  // a small sign on WHO pages that have no tumour text, so it is clear the add-on is running
  const sign = h('div', '', 'WHO regrouper is on. Open a tumour page to use it.'); sign.id = 'who-regroup-sign';
  sign.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483000;padding:9px 14px;border-radius:20px;background:#e6eff3;color:#17506b;border:1px solid #17506b;font:14px system-ui,sans-serif;pointer-events:none';
  const place = e => { if (!e.isConnected) (document.body || document.documentElement).append(e); };

  const stamp = r => norm(r.textContent).length;
  async function settle() {           // wait until WHO has stopped adding text
    let last = -1, same = 0; for (let i = 0; i < 60; i++) { const f = findRoot(); const v = f && f.root ? stamp(f.root) : -2; same = v === last && v > 0 ? same + 1 : 0; if (same >= 3) return f; last = v; await new Promise(r => setTimeout(r, 250)); } return findRoot();
  }
  let busy = false;
  async function start() {
    if (busy) return; busy = true; const at = page();
    try {
      fab.textContent = 'Reading the page…'; const f = await settle(); fab.textContent = 'Group this page';
      if (!f || !f.root || page() !== at) return;
      show(f);
    } finally { busy = false; }
  }
  function show(f) {
    const keep = host && host.isConnected ? host.scrollTop : null;
    const root = f.root, m = model(root, f.hs), box = draw(m), p = prove(m, box);
    if (!host) mount();
    state = { root, m, p, f }; cur = page(); fab.remove();
    root.before(host); body.replaceChildren(p.ok ? box : h('div', 'bad', 'The check failed (' + p.why + '), so this page is left exactly as WHO shows it. Tell Claude the page address.'));
    toolbar(m, p);  setOriginal(!p.ok); body.style.setProperty('--bar', bar.offsetHeight + 6 + 'px');
    if (keep !== null) host.scrollTop = keep; else if (p.ok) host.scrollIntoView({ block: 'start' });
    if (watcher) watcher.disconnect(); let t; const size = stamp(root);
    watcher = new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { if (page() !== cur || !root.isConnected) return; if (stamp(root) !== size) { const g = findRoot(); if (g && g.root) show(g); } }, 600); });
    watcher.observe(root, { childList: true, characterData: true, subtree: true });
  }
  function setOriginal(v) { orig = v; if (!state) return; state.root.style.display = v ? '' : 'none'; body.style.display = v && state.p.ok ? 'none' : ''; host.classList.toggle('o', v); sh.querySelectorAll('.seg button').forEach((b, i) => b.classList.toggle('on', (i === 1) === v)); }
  function stop() { store.set('on', false); setOriginal(true); if (watcher) watcher.disconnect(); host.remove(); state = null; cur = null; document.body.append(fab); }
  function toolbar(m, p) {
    bar.replaceChildren();
    const seg = h('div', 'seg'); const a = h('button', '', 'Grouped'), b = h('button', '', 'Original'); a.onclick = () => p.ok && setOriginal(false); b.onclick = () => setOriginal(true); seg.append(a, b);
    const ct = h('div', 'ct ' + (p.ok ? 'ok' : 'no'), p.ok ? '✓ ' + p.shown + ' of ' + p.total + ' sentences shown' : '✕ Check failed: showing the original'); ct.title = p.chars.toLocaleString() + ' characters compared with the WHO page';
    bar.append(seg, ct);
    const titles = m.secs.map(s => s.title.toLowerCase()), miss = navNames().filter(x => !titles.includes(x.toLowerCase()));
    if (miss.length) bar.append(h('div', 'warn', 'WHO has not loaded: ' + miss.join(', ') + '. Reload the page.'));
    const at = [...new Map([...m.root.querySelectorAll('a[href*="/attachment/"]')].map(a => [a.getAttribute('href'), a])).values()];
    if (at.length) { const w = h('div', 'box', 'On separate WHO pages: '); at.forEach((a, i) => { const l = h('a', '', clean(a.textContent)); l.href = a.href; l.target = '_blank'; l.rel = 'noopener'; const nx = a.nextSibling && a.nextSibling.nodeType === 3 ? (a.nextSibling.data.match(/^\s*((?:Box|Table|Fig\.?)\s*\d+(?:\.\d+)*)/) || [])[1] : ''; if (nx) l.textContent = clean(nx); w.append(i ? ', ' : '', l); }); bar.append(w); }
    const sp = h('div', 'sp'); bar.append(sp);
    const fx = countFixes(); if (fx) { const c = h('button', 'tb', 'Copy ' + fx + ' correction' + (fx > 1 ? 's' : '') + ' for Claude'); c.onclick = () => copyFixes(c); bar.append(c); }
    const mk = h('button', 'tb', 'Highlights'); const hl = store.get('hl', true); body.classList.toggle('nohl', !hl); mk.classList.toggle('on', hl); mk.onclick = () => { const v = body.classList.toggle('nohl'); store.set('hl', !v); mk.classList.toggle('on', !v); };
    const rf = h('button', 'tb', 'References'); const sr = store.get('rf', true); body.classList.toggle('noref', !sr); rf.classList.toggle('on', sr); rf.onclick = () => { const v = body.classList.toggle('noref'); store.set('rf', !v); rf.classList.toggle('on', !v); };
    const size = d => { const v = Math.min(26, Math.max(13, store.get('fs', 17) + d)); store.set('fs', v); body.style.fontSize = v + 'px'; }; size(0);
    const mi = h('button', 'tb', 'A−'), pl = h('button', 'tb', 'A+'); mi.setAttribute('aria-label', 'Smaller text'); pl.setAttribute('aria-label', 'Larger text'); mi.onclick = () => size(-1); pl.onclick = () => size(1);
    const x = h('button', 'tb', 'Turn off'); x.onclick = stop; bar.append(mk, rf, mi, pl, x);
  }
  function jump(it) {
    setOriginal(true); const r = document.createRange(); let pos = 0, s, e; const from = it.from + (it.text.length - it.text.trimStart().length), to = it.from + it.text.trimEnd().length;
    const walk = n => { if (n.nodeType === 3) { const a = pos; pos += n.data.length; if (!s && from < pos) s = [n, from - a]; if (!e && to <= pos) e = [n, to - a]; } else n.childNodes && n.childNodes.forEach(walk); };
    it.b.nodes.forEach(walk); if (!s || !e) return; r.setStart(...s); r.setEnd(...e);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); s[0].parentElement.scrollIntoView({ block: 'center' });
    const box = state.root.closest('.scrollRow'), y = r.getBoundingClientRect(); if (box) box.scrollTop += y.top - box.getBoundingClientRect().top - box.clientHeight / 3;
  }

  /* ----- 7. corrections: kept in this browser; what is copied for Claude holds page, number and group only, never WHO text ----- */
  function allFixes() { return store.get('fixes', {}); }
  const countFixes = () => Object.values(allFixes()).reduce((a, p) => a + Object.keys(p).length, 0);
  function setFix(it, g) { const f = allFixes(), p = f[page()] ||= {}; if (g === it.auto) delete p[it.key]; else p[it.key] = [g, Engine.fp(it.text), it.auto]; if (!Object.keys(p).length) delete f[page()]; store.set('fixes', f); show(findRoot() || state.f); }
  function menu(it, row) {
    const old = sh.querySelector('.mn'); if (old) { const same = old.parentNode === row; old.remove(); if (same) return; }
    const m = h('div', 'mn'); m.append(h('b', '', 'Move sentence ' + it.n + ' to'));
    const seen = new Set(), add = (g, l, f) => { if (seen.has(g)) return; seen.add(g); const b = h('button', 'f-' + f + (g === it.g ? ' on' : ''), l); b.onclick = () => setFix(it, g); m.append(b); };
    Object.values(state.m.secs).forEach(s => s.parts.forEach(p => { if (p.items.includes(it)) { p.items.forEach(i => !i.whole && i.g !== 'plain' && add(i.g, i.label || 'Other', i.fam)); Engine.labels(p.rule).forEach(x => add(...x)); } }));
    const inp = h('input'); inp.placeholder = 'New group name'; inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && inp.value.trim()) setFix(it, 'my:' + inp.value.trim()); }; const ok = h('button', '', 'Add'); ok.onclick = () => inp.value.trim() && setFix(it, 'my:' + inp.value.trim());
    m.append(inp, ok); row.append(m);
  }
  async function copyFixes(btn) {
    const f = allFixes(); let t = 'WHO regroup corrections (v' + VERSION + ')\n';
    for (const p in f) for (const k in f[p]) t += p + ' | ' + k.replace('|', ' | sentence ') + ' | ' + f[p][k][2] + ' → ' + f[p][k][0] + ' | ' + f[p][k][1] + '\n';
    try { await navigator.clipboard.writeText(t); btn.textContent = 'Copied. Paste it to Claude'; } catch (e) { const a = h('textarea'); a.value = t; a.className = 'ta'; bar.append(a); a.select(); }
  }

  const CSS_TEXT = `__CSS__`;

  document.addEventListener('click', e => {
    const li = e.target.closest && e.target.closest('.chapcon-nav-tabs li'); if (!li || !state || orig) return;
    const name = clean(li.textContent).toLowerCase(), H = [...sh.querySelectorAll('h2')].find(x => clean(x.textContent).toLowerCase() === name);
    if (H) setTimeout(() => H.scrollIntoView({ block: 'start' }), 60);
  }, true);

  // WHO changes page without reloading, so keep an eye on the address
  let lastPath = null;
  function tick() {
    if (page() !== lastPath) { lastPath = page(); if (state) { state.root.style.display = ''; if (watcher) watcher.disconnect(); host.remove(); state = null; cur = null; } fab.remove(); }
    if (state && !state.root.isConnected) { host.remove(); state = null; }
    if (!state && !busy) { const f = findRoot(); if (f && f.root) { sign.remove(); if (store.get('on', false)) start(); else place(fab); } else { fab.remove(); if (!document.querySelector('.modal.show')) place(sign); } }
  }
  setInterval(tick, 700); tick();
})();
