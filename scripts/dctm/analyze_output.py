#!/usr/bin/env python3
"""Quality checks for built DCTM literature network output."""
import os
import json
import re
from collections import Counter

WORK = r'E:/Codes/DCTM-work'
OUT = os.path.join(WORK, 'out')


def main():
    lit = json.load(open(os.path.join(OUT, 'literature.json'), encoding='utf-8'))
    taxa = json.load(open(os.path.join(OUT, 'taxonomy.json'), encoding='utf-8'))
    net = json.load(open(os.path.join(OUT, 'literature_network.json'), encoding='utf-8'))
    lit_by_id = {l['id']: l for l in lit}
    print('literature', len(lit), 'taxa', len(taxa))
    print('summary', net.get('meta', {}).get('summary'))
    # anomalies
    ml = net.get('mother_links', [])
    anomalies = [l for l in ml if l.get('mother_year') and l.get('child_year') and l['child_year'] < l['mother_year']]
    print('mother_links', len(ml), 'year anomalies child<mother', len(anomalies))
    for l in anomalies[:10]:
        print('  ANOM', l['via_taxon_name'], l['relation'], l['mother_year'], '->', l['child_year'],
              '| mother', (lit_by_id.get(l['mother_lit_id'], {}).get('title') or '')[:60],
              '| child', (lit_by_id.get(l['child_lit_id'], {}).get('title') or '')[:60])
    # missing years
    no_year = [l for l in lit if not l.get('year_int')]
    print('literature without year_int', len(no_year))
    for l in no_year[:5]:
        print('  NOYEAR', l.get('title')[:80], l.get('year'))
    # missing lit_id taxa
    seed_like = [t for t in taxa if t.get('aphia_id') and t.get('level') in ('Species', 'Subspecies', 'Genus')]
    no_lit = [t for t in seed_like if not t.get('lit_id')]
    print('species/genus without lit_id', len(no_lit), '/', len(seed_like))
    for t in no_lit[:10]:
        print('  NOLIT', t.get('name'), t.get('level'), t.get('status'))
    # family counts
    print('family counts', Counter(t.get('family') for t in taxa).most_common(10))
    print('legacy', sum(1 for t in taxa if t.get('legacy')), 'chinese_name', sum(1 for t in taxa if t.get('chinese_name')))
    print('local_files literature', sum(1 for l in lit if l.get('local_files')))
    print('name_changes', len(net.get('name_changes', [])), 'timeline', len(net.get('timeline', [])))
    # sample name changes
    for nc in net.get('name_changes', [])[:5]:
        print('  NC', nc.get('year'), nc.get('use'), nc.get('chain_names'))
    # duplicate lit titles
    titles = Counter((l.get('title') or '').strip().lower() for l in lit if l.get('title'))
    dups = [(t, c) for t, c in titles.items() if c > 1]
    print('duplicate titles', len(dups), dups[:5])


if __name__ == '__main__':
    main()
