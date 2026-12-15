#!/usr/bin/env python3
"""Resolve legacy post accepted names against MolluscaBase."""
import os
import re
import json
import time
import sys
sys.path.insert(0, r'E:/Codes/DCTM-work/scripts')
import mb_client as mb

WORK = r'E:/Codes/DCTM-work'
TARGET_FAMILIES = {'Clausiliidae', 'Camaenidae', 'Enidae'}


def norm(s):
    return re.sub(r'\s+', ' ', (s or '').strip().lower())


def candidate_names(name):
    n = re.sub(r'\s+', ' ', (name or '').strip())
    out = [n]
    # remove subgenus parentheses: "Aegista (Plectotropis) applanata" -> "Aegista applanata"
    n2 = re.sub(r'\([^)]*\)', '', n)
    n2 = re.sub(r'\s+', ' ', n2).strip(' ,')
    if n2 and n2 not in out:
        out.append(n2)
    # drop trailing cf./?
    n3 = re.sub(r'\s+(cf\.?|sp\.?|spp\.?|\?)\s*$', '', n).strip()
    if n3 and n3 not in out:
        out.append(n3)
    return out


def main():
    parsed = json.load(open(os.path.join(WORK, 'cache', 'xoi_parsed.json'), encoding='utf-8'))
    items = [p for p in parsed if p.get('family_latin') in TARGET_FAMILIES]
    # unique names with best post info
    by_name = {}
    for p in items:
        name = p.get('accepted_name')
        if not name:
            continue
        key = norm(name)
        if key not in by_name:
            by_name[key] = {'name': name, 'family': p.get('family_latin'), 'posts': []}
        by_name[key]['posts'].append({'id': p['post_id'], 'title': p['title'], 'url': p['url']})

    resolved = []
    unresolved = []
    t0 = time.time()
    for i, (key, info) in enumerate(sorted(by_name.items(), key=lambda kv: kv[1]['name'])):
        rec = None
        tried = []
        for cand in candidate_names(info['name']):
            recs = mb.search_records(cand)
            tried.append((cand, len(recs)))
            if not recs:
                continue
            # prefer exact name match, accepted, in target family
            exact = [r for r in recs if norm(r.get('scientificname')) == norm(cand)]
            pool = exact or recs
            accepted = [r for r in pool if r.get('status') == 'accepted']
            if accepted:
                rec = accepted[0]
                break
            # follow valid_AphiaID
            valid_id = pool[0].get('valid_AphiaID')
            if valid_id:
                vr = mb.record_by_id(valid_id)
                if vr:
                    rec = vr
                    break
            rec = pool[0]
            break
        entry = {
            'legacy_name': info['name'],
            'family': info['family'],
            'posts': info['posts'],
            'tried': tried,
            'record': rec,
        }
        if rec:
            resolved.append(entry)
        else:
            unresolved.append(entry)
        if (i + 1) % 20 == 0:
            print('resolved', len(resolved), 'unresolved', len(unresolved), 'progress', i + 1, '/', len(by_name), 'elapsed %.1fs' % (time.time() - t0), flush=True)

    out = os.path.join(WORK, 'cache', 'legacy_resolved.json')
    json.dump({'resolved': resolved, 'unresolved': unresolved}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print('done total', len(by_name), 'resolved', len(resolved), 'unresolved', len(unresolved), 'elapsed %.1fs' % (time.time() - t0))
    # summary family/status
    from collections import Counter
    print('families', Counter(e['family'] for e in resolved))
    print('unresolved names', [e['legacy_name'] for e in unresolved][:40])


if __name__ == '__main__':
    main()
