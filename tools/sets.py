#!/usr/bin/env python3
"""Build a sticker-sets file for the Sticker Browser: for each entity in the
fact DB, the stickers its card mentions, in card order, with the line that
mentions each one.

  python3 sets.py --factdb factdb-full.json \
      --index Sticker_Index.csv --index Location_Index.csv \
      --scan "Goodnotes Stickers" --scan "Location stickers" \
      --out "Sticker sets.json"

--index  CSV with a sticker code and label (columns id,label or
         "LOC id","Location term (sticker label)"). A column "Entities"
         ("Name (L01); Name (L05)") links stickers to entities directly.
--scan   folders (or .zip files) searched for CODE_LABEL.png, so stickers that
         are not in any index yet are picked up too.
The output file holds card text snippets: keep it private (import it into the
app; do not put it in the public repository).
"""
import argparse, csv, json, os, re, zipfile, collections, datetime

ID_RE = re.compile(r'^([A-Za-z]+(?:-[A-Za-z0-9]+)*?-[A-Za-z]?\d+[A-Za-z]?)_(.+)$')
SPELL = [('tumour', 'tumor'), ('haem', 'hem'), ('anaem', 'anem'), ('oedem', 'edem'), ('oesoph', 'esoph'),
         ('paed', 'ped'), ('foet', 'fet'), ('ischaem', 'ischem'), ('leukaem', 'leukem'), ('colour', 'color'),
         ('aetiol', 'etiol'), ('diarrhoea', 'diarrhea'), ('oestr', 'estr'), ('gynaec', 'gynec'), ('dyspnoea', 'dyspnea')]
RANK = {'Identity': 1, 'Gross & microscopy': 2, 'Stains, IHC, cytology': 3, 'Diagnosis & DDx': 4,
        'Pathogenesis & molecular': 5, 'Outcome': 6}
SKIP = ('Page text', 'Compare', 'Connections', '🔗', 'Source differences', 'Edition changes')
# Other words the cards use for a sticker's label (label -> extra terms).
SYN = {'DIAPHORESIS': ['sweating', 'sweats'], 'UNINTENTIONAL WEIGHT LOSS': ['weight loss'],
       'UNINTENTIONAL WEIGHT GAIN': ['weight gain'], 'CONVULSIVE SEIZURE': ['seizure', 'convulsion'],
       'PRURITUS': ['itch', 'itching', 'pruritic'], 'DYSPNOEA': ['shortness of breath', 'breathlessness'],
       'EPISTAXIS': ['nosebleed'], 'HAEMOPTYSIS': ['coughing blood'], 'JAUNDICE': ['icterus'],
       'LYMPHADENOPATHY': ['lymph node enlargement', 'enlarged lymph nodes'], 'ASTHENIA': ['weakness'],
       'MALAISE': ['tiredness'], 'FATIGUE': ['tiredness'], 'HEADACHE': ['headaches']}
SX_PREFIXES = set()        # code prefixes of symptom/sign stickers (collection "Sx ..." in the index)
# Symptom and sign stickers count only on clinical lines, not in histology, stains or pathogenesis
# ("pale oedema fluid" in microcysts is not the oedema sign).
SX_RANKS = {1, 4, 6, 7}
# Gross-description stickers (Family "Gross" in the label CSV) count only on gross lines
# ("Black / pigmented" must not come from "higher in Black people").
GROSS_CODES = set()
NEG = re.compile(r' (?:no|not|absent|without|lacks?|lacking|never|unlike|rather than|instead of) ')
QUAL = ('unintentional ', 'convulsive ', 'persistent ', 'recurrent ')
GENERIC_SHARE = 0.08   # a term found on more than this share of cards counts only in definitions


def norm(s):
    s = re.sub(r'[^a-z0-9]+', ' ', (s or '').lower()).strip()
    for a, b in SPELL:
        s = s.replace(a, b)
    return s


def label_terms(label, extra=()):
    out = set()
    for t in [label, *extra, *SYN.get((label or '').upper(), [])]:
        t = re.sub(r'\(.*?\)', ' ', t or '')
        for part in re.split(r'\s*/\s*', t):
            p = norm(part)
            if len(p) >= 3:
                out.add(p)
                for q in QUAL:
                    if p.startswith(q) and len(p) - len(q) >= 4:
                        out.add(p[len(q):])
    return out


def read_index(path, stickers, links):
    with open(path, encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f):
            code = (row.get('id') or row.get('ID') or row.get('LOC id') or '').strip()
            label = (row.get('label') or row.get('Label') or row.get('Location term (sticker label)') or '').strip()
            if not code or not label:
                continue
            s = stickers.setdefault(code, {'label': label, 'alias': set(), 'loc': code.startswith('LOC-')})
            s['label'] = label
            s['sx'] = (row.get('collection') or '').startswith('Sx ')
            for a in re.split(r'[;|]', row.get('aliases') or ''):
                if a.strip():
                    s['alias'].add(a.strip())
            for part in re.split(r';\s*', row.get('Entities') or ''):
                m = re.match(r'(.*?)\s*\((L\d+)\)\s*$', part.strip())
                name = (m.group(1) if m else part).strip()
                if name:
                    links[name].add(code)


def scan(path, stickers, labels=None):
    def add(name):
        stem = os.path.splitext(os.path.basename(name))[0]
        m = ID_RE.match(stem)
        if m and name.lower().endswith('.png') and m.group(1) not in stickers:
            code = m.group(1); pre = code.rsplit('-', 1)[0]
            in_sx = any(part.startswith('Sx ') for part in name.replace('\\', '/').split('/'))
            stickers[code] = {'label': (labels or {}).get(code) or m.group(2).replace('_', ' ').replace(' - ', ' '),
                              'alias': set(), 'loc': code.startswith('LOC-'), 'sx': in_sx or pre in SX_PREFIXES}

    def walk_zip(zf):
        for n in zf.namelist():
            if n.lower().endswith('.zip'):
                import io
                walk_zip(zipfile.ZipFile(io.BytesIO(zf.read(n))))
            else:
                add(n)
    if os.path.isfile(path) and path.lower().endswith('.zip'):
        walk_zip(zipfile.ZipFile(path))
        return
    for root, _, files in os.walk(path):
        for fn in files:
            p = os.path.join(root, fn)
            if fn.lower().endswith('.zip'):
                try:
                    walk_zip(zipfile.ZipFile(p))
                except zipfile.BadZipFile:
                    pass
            else:
                add(os.path.relpath(p, path))


def snip(t, n=110):
    t = ' '.join(t.split())
    return t if len(t) <= n else t[:n - 1].rstrip() + '…'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--factdb', required=True)
    ap.add_argument('--index', action='append', default=[])
    ap.add_argument('--scan', action='append', default=[])
    ap.add_argument('--labels', action='append', default=[],
                    help='CSV (ID,Label) giving names for scanned stickers only; codes not drawn yet are left out')
    ap.add_argument('--out', required=True)
    a = ap.parse_args()

    stickers, links = {}, collections.defaultdict(set)
    for p in a.index:
        read_index(p, stickers, links)
    SX_PREFIXES.update(c.rsplit('-', 1)[0] for c, s in stickers.items() if s.get('sx'))
    labels = {}
    for p in a.labels:
        with open(p, encoding='utf-8-sig', newline='') as f:
            for row in csv.DictReader(f):
                c = (row.get('ID') or row.get('id') or '').strip(); l = (row.get('Label') or row.get('label') or '').strip()
                if c and l:
                    labels[c] = l
                if c and (row.get('Family') or '').strip().lower() == 'gross':
                    GROSS_CODES.add(c)
    for p in a.scan:
        scan(p, stickers, labels)

    db = json.load(open(a.factdb, encoding='utf-8'))
    ents = [e for e in db['ents'] if e.get('kind') == 'entity']
    byname = {e['e']: e for e in ents}
    nname = {norm(e['e']): e['e'] for e in ents}
    lines = collections.defaultdict(list)          # entity -> [(rank, i, group, text, normtext)]
    for i, r in enumerate(db['recs']):
        if r['e'] not in byname or r.get('kind') in ('ddx', 'conn') or r['sec'].startswith(SKIP):
            continue
        top = r['sec'].split(' › ')[0]
        sub = r['sec'].split(' › ')[1] if ' › ' in r['sec'] else (r.get('tag') or '')
        if sub.startswith('UPDATE'):
            sub = '6th ed update'
        grp = top if not sub or sub in ('WHO',) else top + ' · ' + sub
        lines[r['e']].append((RANK.get(top, 7), i, grp, r['t'], ' ' + norm(r['t']) + ' '))

    # direct links (Location_Index "Entities"), names matched exactly or by words
    def find_entity(name):
        k = norm(name)
        if k in nname:
            return nname[k]
        w = set(k.split())
        best, sc = None, 0
        for nk, e in nname.items():
            ww = set(nk.split())
            j = len(w & ww) / max(1, len(w | ww))
            if j > sc:
                best, sc = e, j
        return best if sc >= 0.75 else None

    out = collections.defaultdict(dict)            # entity -> code -> (rank, i, group, why)
    extra_names = {}
    for name, codes in links.items():
        e = find_entity(name) or name
        if e not in byname:
            extra_names[e] = True
        for c in codes:
            out[e][c] = (1, -1, 'Identity · Site', 'Location sticker for this entity')

    pats = {}
    for code, s in stickers.items():
        if s['loc']:
            continue                                   # locations come from the index links
        terms = label_terms(s['label'], s['alias'])
        if terms:
            pats[code] = re.compile(' (?:' + '|'.join(re.escape(t) for t in sorted(terms, key=len, reverse=True)) + ')(?:s|es)? ')
    hits = collections.defaultdict(dict)
    for e, ls in lines.items():
        for code, pat in pats.items():
            best = None
            sx = stickers[code].get('sx'); gross = code in GROSS_CODES
            for rk, i, grp, t, nt in ls:
                if sx and rk not in SX_RANKS:
                    continue
                sub = grp.split(' · ', 1)[1].lower() if ' · ' in grp else ''
                if gross and rk != 7 and not (rk == 2 and (not sub or 'gross' in sub or 'macro' in sub)):
                    continue
                if 'ddx' in grp.lower() or 'differential' in grp.lower() or nt.startswith(' differential'):
                    continue                           # differential lines describe the look-alike, not this entity
                mm = pat.search(nt)
                if mm and NEG.search(nt[max(0, mm.start() - 40):mm.end() + 40]):
                    continue                           # "rosettes usually absent", "no pain"
                if mm and (best is None or (rk, i) < best[:2]):
                    best = (rk, i, grp, snip(t))
            if best:
                hits[code][e] = best
    limit = GENERIC_SHARE * len(ents)
    for code, per in hits.items():
        generic = len(per) > limit
        for e, b in per.items():
            if generic and not re.search(r'definition|what', b[2], re.I):
                continue
            out[e].setdefault(code, b)

    # two stickers with the same name on one card (e.g. the oedema sign and the oedema core term): keep one,
    # the sign on clinical lines and the core term elsewhere
    for e, items in out.items():
        bylab = collections.defaultdict(list)
        for c in items:
            bylab[norm(stickers[c]['label']) if c in stickers else c].append(c)
        for cs in bylab.values():
            if len(cs) < 2:
                continue
            def pref(c):
                rk = items[c][0]
                clin = rk in (1, 6, 7)
                return (0 if bool(stickers.get(c, {}).get('sx')) == clin else 1, items[c][0], items[c][1], c)
            for c in sorted(cs, key=pref)[1:]:
                del items[c]

    # a short sticker inside a longer one on the same line ("ACUTE" inside "ACUTE PAIN"): keep the longer one
    for e, items in out.items():
        byline = collections.defaultdict(list)
        for c, v in items.items():
            if v[1] >= 0 and c in stickers:
                byline[v[1]].append(c)
        for cs in byline.values():
            labs = {c: ' ' + norm(stickers[c]['label']) + ' ' for c in cs}
            for c in cs:
                if any(o != c and len(labs[o]) > len(labs[c]) and labs[c] in labs[o] for o in cs):
                    items.pop(c, None)

    groups, gi = [], {}
    def g(name):
        if name not in gi:
            gi[name] = len(groups); groups.append(name)
        return gi[name]
    sets = []
    for e in sorted(out, key=lambda x: x.lower()):
        meta = byname.get(e, {'short': '', 'sys': ''})
        items = sorted(out[e].items(), key=lambda kv: (kv[1][0], kv[1][1], kv[0]))
        sets.append({'e': e, 's': meta.get('short') or '', 'sys': meta.get('sys') or '',
                     'items': [[c, g(v[2]), v[3]] for c, v in items]})
    res = {'format': 'sticker-sets', 'version': 1, 'built': datetime.date.today().isoformat(),
           'stickers': {c: s['label'] for c, s in sorted(stickers.items())}, 'groups': groups, 'sets': sets}
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, separators=(',', ':'))
    n = sum(len(s['items']) for s in sets)
    print(f'{len(sets)} sets, {n} sticker links, {len(stickers)} stickers known, '
          f'{len(extra_names)} entities only in an index, {os.path.getsize(a.out)/1e6:.1f} MB')


if __name__ == '__main__':
    main()
