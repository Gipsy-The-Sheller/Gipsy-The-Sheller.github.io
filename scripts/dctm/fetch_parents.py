#!/usr/bin/env python3
"""Fetch ancestor records for seed taxa (genus/family/subfamily/tribe etc.)."""
import os
import sys
import json
import time
sys.path.insert(0, r'E:/Codes/DCTM-work/scripts')
import mb_client as mb

WORK = r'E:/Codes/DCTM-work'
STATE_PATH = os.path.join(WORK, 'cache', 'network_state.json')
OUT = os.path.join(WORK, 'cache', 'parent_taxa.json')
OUT_SRC = os.path.join(WORK, 'cache', 'parent_sources.json')
OUT_DETAIL = os.path.join(WORK, 'cache', 'parent_source_details.json')


def main():
    state = json.load(open(STATE_PATH, encoding='utf-8'))
    taxa = state.get('taxa', {})
    seed_ids = list(state.get('seed_taxa', {}).keys())
    parents = {}
    if os.path.exists(OUT):
        parents = json.load(open(OUT, encoding='utf-8'))
    parent_sources = {}
    if os.path.exists(OUT_SRC):
        parent_sources = json.load(open(OUT_SRC, encoding='utf-8'))
    todo = set()
    for sid in seed_ids:
        rec = taxa.get(str(sid)) or state['seed_taxa'].get(str(sid))
        if not rec:
            continue
        pid = rec.get('parentNameUsageID')
        if pid is not None:
            todo.add(str(pid))
    processed = set(parents.keys())
    print('seed parents to inspect:', len(todo), 'already cached:', len(processed), flush=True)
    count = 0
    while todo:
        pid = todo.pop()
        if pid in processed:
            continue
        rec = mb.record_by_id(int(pid))
        if not rec:
            processed.add(pid)
            continue
        parents[pid] = rec
        processed.add(pid)
        if pid not in parent_sources:
            try:
                parent_sources[pid] = mb.sources_by_id(int(pid))
            except Exception:
                parent_sources[pid] = []
        count += 1
        p2 = rec.get('parentNameUsageID')
        if p2 is not None and str(p2) not in processed:
            todo.add(str(p2))
        if count % 20 == 0:
            json.dump(parents, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
            json.dump(parent_sources, open(OUT_SRC, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
            print('fetched parents', count, 'remaining', len(todo), flush=True)
    json.dump(parents, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    json.dump(parent_sources, open(OUT_SRC, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    # fetch source detail pages for any sources newly discovered via parent taxa
    details = json.load(open(OUT_DETAIL, encoding='utf-8')) if os.path.exists(OUT_DETAIL) else {}
    sids = set()
    for stubs in parent_sources.values():
        for st in stubs or []:
            if st.get('source_id') is not None:
                sids.add(int(st['source_id']))
    print('parent source details to fetch:', len(sids), 'cached:', len(details), flush=True)
    for i, sid in enumerate(sorted(sids)):
        if str(sid) in details:
            continue
        details[str(sid)] = mb.source_detail(sid)
        if (i + 1) % 20 == 0:
            json.dump(details, open(OUT_DETAIL, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
            print('detail', i + 1, '/', len(sids), flush=True)
    json.dump(details, open(OUT_DETAIL, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print('done parents', len(parents), 'details', len(details))


if __name__ == '__main__':
    main()
