#!/usr/bin/env python3
"""Attach local E:/文献 files and EndNote metadata to literature records."""
import os
import re
import json

WORK = r'E:/Codes/DCTM-work'
OUT = os.path.join(WORK, 'out')
STOP = {'the', 'and', 'for', 'with', 'from', 'new', 'species', 'taxa', 'genus', 'china', 'chinese', 'revision', 'notes', 'some', 'studies', 'study', 'on', 'of', 'in', 'to', 'a', 'an'}


def norm(s):
    return re.sub(r'\s+', ' ', (s or '').strip().lower())


def author_surnames(authors):
    out = []
    for part in re.split(r'[;,]| and | & ', authors or ''):
        part = part.strip()
        if not part:
            continue
        if re.search(r'[A-Za-z]', part):
            # "Gredler" from "Gredler, V. M." or "H. Nordsieck"
            toks = re.findall(r"[A-Z][A-Za-z'\-]{2,}", part)
            if toks:
                out.append(toks[0].lower())
    return out


def match_files(lit, files):
    matched = []
    year = lit.get('year_int')
    if not year:
        m = re.search(r'\b(1[5-9]\d{2}|20[0-2]\d)\b', str(lit.get('year') or ''))
        year = int(m.group(1)) if m else None
    title = norm(lit.get('title'))
    title_words = [w for w in re.findall(r'[a-z]{4,}', title) if w not in STOP]
    authors = author_surnames(lit.get('authors'))
    # Chinese substrings
    zh_chunks = re.findall(r'[\u4e00-\u9fff]{2,}', lit.get('title') or '')
    for f in files:
        fname = f['name'].lower()
        if year and f.get('year'):
            if f['year'] == year:
                year_score = 2
            elif abs(f['year'] - year) <= 1:
                year_score = 1
            else:
                continue
        else:
            year_score = 0
        author_hit = any(a and a in fname for a in authors)
        title_hits = sum(1 for w in title_words[:8] if w in fname)
        zh_hits = sum(1 for c in zh_chunks if c in fname)
        if not (author_hit or title_hits >= 2 or zh_hits >= 1):
            continue
        score = year_score + (1 if author_hit else 0) + 2 * title_hits + 3 * zh_hits
        if score >= 5:
            matched.append((score, f['rel']))
    matched.sort(key=lambda x: (-x[0], x[1]))
    return [m[1] for m in matched[:5]]


def main():
    lit = json.load(open(os.path.join(OUT, 'literature.json'), encoding='utf-8'))
    files = json.load(open(os.path.join(WORK, 'cache', 'local_literature_files.json'), encoding='utf-8'))
    endnote = json.load(open(os.path.join(WORK, 'cache', 'endnote_refs.json'), encoding='utf-8'))
    by_doi = {}
    by_title = {}
    for r in endnote:
        if r.get('doi'):
            by_doi[norm(r['doi'])] = r
        if r.get('title'):
            by_title[norm(r['title'])] = r
    hits = 0
    for l in lit:
        fs = match_files(l, files)
        if fs:
            l['local_files'] = fs
            hits += 1
        doi = norm(l.get('doi'))
        e = by_doi.get(doi) or by_title.get(norm(l.get('title')))
        if e and not l.get('abstract') and e.get('abstract'):
            l['abstract'] = e['abstract']
        if e and not l.get('url') and e.get('url'):
            l['url'] = e['url']
    json.dump(lit, open(os.path.join(OUT, 'literature.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print('literature', len(lit), 'local file hits', hits)
    for l in lit:
        if l.get('local_files'):
            print(l.get('year'), (l.get('authors') or '')[:30], '|', (l.get('title') or '')[:50], '=>', l['local_files'][0])
            if hits <= 0:
                break


if __name__ == '__main__':
    main()
