#!/usr/bin/env python3
"""Sticker Browser pack maker.

Turns folders of transparent PNG stickers into one import pack (ZIP) for the
iPad Sticker Browser. Originals are copied byte-for-byte; nothing is edited.

Usage:
  python pack.py --name "Symptoms" --out "Symptoms pack.zip" \
      --src "D:/stickers/Signs and Symptoms=>Clinical findings/Symptoms and signs" \
      [--src "other/folder=>Some/Path"] [--index Sticker_Index.csv] [--thumb 256]

Each --src is  <folder>=><folder path shown in the app>[=><id prefix>]
(an id prefix keeps two sets that reuse the same sticker ids apart). Sub-folders inside
<folder> become sub-folders in the app. A file named "ABC-001_SOME_LABEL.png"
gets id ABC-001 and label "SOME LABEL". --index (CSV with id,label columns)
overrides labels. Pack id = slug of --name; importing a pack with the same id
replaces the old one on the iPad (favourites are kept).
"""
import argparse, csv, hashlib, io, json, re, sys, zipfile, datetime
from pathlib import Path
from PIL import Image

ID_RE = re.compile(r'^([A-Za-z]+(?:-[A-Za-z0-9]+)*?-[A-Za-z]?\d+[A-Za-z]?)_(.+)$')

def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')

def parse_name(stem):
    m = ID_RE.match(stem)
    if m:
        return m.group(1), m.group(2).replace('__', ' · ').replace('_', ' ').strip()
    return None, stem.replace('__', ' · ').replace('_', ' ').strip()

def alpha_info(im):
    if im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info):
        a = im.convert('RGBA').getchannel('A')
        lo, hi = a.getextrema()
        return True, lo < 255
    return False, False

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--name', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--src', action='append', required=True)
    ap.add_argument('--index', action='append', default=[])
    ap.add_argument('--thumb', type=int, default=256)
    ap.add_argument('--alias', action='append', default=[], help='CSV id,alias1;alias2')
    a = ap.parse_args()

    labels = {}
    for ix in a.index:
        with open(ix, encoding='utf-8-sig', newline='') as f:
            for r in csv.DictReader(f):
                if r.get('id') and r.get('label'):
                    labels[r['id'].strip()] = r['label'].strip()
    aliases = {}
    for ax in a.alias:
        with open(ax, encoding='utf-8-sig', newline='') as f:
            for r in csv.reader(f):
                if len(r) >= 2:
                    aliases[r[0].strip()] = [x.strip() for x in r[1].split(';') if x.strip()]

    recs, seen, problems = [], set(), []
    out = Path(a.out)
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_STORED, allowZip64=False) as z:
        for spec in a.src:
            folder, _, rest = spec.partition('=>')
            prefix, _, idpre = rest.partition('=>')
            root = Path(folder)
            if not root.is_dir():
                sys.exit(f'Not a folder: {root}')
            base = [p for p in prefix.split('/') if p.strip()]
            for p in sorted(root.rglob('*.png')):
                if any(part.startswith(('.', '_')) for part in p.relative_to(root).parts):
                    continue
                raw = p.read_bytes()
                try:
                    im = Image.open(io.BytesIO(raw)); im.load()
                except Exception as e:
                    problems.append(f'unreadable {p}: {e}'); continue
                has_a, has_t = alpha_info(im)
                if not has_t:
                    problems.append(f'no transparent pixels: {p}')
                sid, label = parse_name(p.stem)
                rid = sid or slug('/'.join(([p.parent.name] if p.parent != root else base[-1:]) + [p.stem]))
                if idpre:
                    rid = idpre + ':' + rid
                if rid in seen:
                    problems.append(f'duplicate id {rid}: {p} (kept first)'); continue
                seen.add(rid)
                label = labels.get(rid, label)
                th = im.convert('RGBA'); th.thumbnail((a.thumb, a.thumb), Image.LANCZOS)
                tb = io.BytesIO(); th.save(tb, 'WEBP', quality=82, method=4)
                fn = re.sub(r'[^A-Za-z0-9._-]', '_', rid)
                z.writestr(f'img/{fn}.png', raw)
                z.writestr(f'th/{fn}.webp', tb.getvalue())
                recs.append({
                    'id': rid, 'label': label,
                    'path': base + list(p.relative_to(root).parent.parts),
                    'aliases': aliases.get(rid, []) + ([sid] if sid and sid != rid else []),
                    'img': f'img/{fn}.png', 'th': f'th/{fn}.webp',
                    'sha256': hashlib.sha256(raw).hexdigest(),
                    'w': im.width, 'h': im.height, 'bytes': len(raw),
                    'alpha': has_t, 'src': str(p.relative_to(root)).replace('\\', '/'),
                })
        manifest = {
            'format': 'sticker-pack', 'version': 1,
            'packId': slug(a.name), 'name': a.name,
            'created': datetime.datetime.now().isoformat(timespec='seconds'),
            'count': len(recs), 'bytes': sum(r['bytes'] for r in recs),
            'records': recs,
        }
        z.writestr('pack.json', json.dumps(manifest, ensure_ascii=False, indent=0))
    print(f'{out}: {len(recs)} stickers, {manifest["bytes"]/1e6:.1f} MB originals, '
          f'zip {out.stat().st_size/1e6:.1f} MB')
    for pr in problems:
        print('  !', pr)
    if out.stat().st_size > 3.9e9:
        print('  ! pack over 3.9 GB: split it (--src per folder)')

if __name__ == '__main__':
    main()
