#!/usr/bin/env python3
"""Build DCTM literature/taxonomy/network data from crawled MolluscaBase state.

Outputs (in E:/Codes/DCTM-work/out):
  literature.json
  taxonomy.json
  literature_network.json
"""
import os
import re
import json
import html
import uuid
import time
from collections import defaultdict, Counter
sys_path = r'E:/Codes/DCTM-work/scripts'
import sys
sys.path.insert(0, sys_path)
import mb_client as mb

WORK = r'E:/Codes/DCTM-work'
REPO = r'E:/Codes/Gipsy-The-Sheller.github.io'
OUT = os.path.join(WORK, 'out')
os.makedirs(OUT, exist_ok=True)

TARGET_FAMILIES = {'Clausiliidae', 'Camaenidae', 'Enidae'}
NS_SOURCE = uuid.UUID('8f4e6c7a-3f2b-4f0b-9a5e-6b1d2c3e4f50')
NS_TAXON = uuid.UUID('a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b')


def norm(s):
    return re.sub(r'\s+', ' ', (s or '').strip().lower())


def clean_doi(doi):
    if not doi:
        return ''
    doi = doi.strip()
    doi = re.sub(r'\s*\[.*?\]\s*$', '', doi).strip()
    doi = re.sub(r'^https?://(dx\.)?doi\.org/', '', doi, flags=re.I)
    m = re.search(r'10\.\d{4,9}/[^\s\[]+', doi)
    if m:
        doi = m.group(0)
    return doi.lower().rstrip(' .')


def lit_id_for_source(sid):
    return 'LIT-' + str(uuid.uuid5(NS_SOURCE, 'molluscabase-source-%s' % sid))


def tax_id_for_aphia(aid):
    return 'TAX-' + str(uuid.uuid5(NS_TAXON, 'molluscabase-aphia-%s' % aid))


def parse_year(reference):
    reference = reference or ''
    ys = [int(x) for x in re.findall(r'\((1[5-9]\d{2}|20[0-2]\d)\)', reference)]
    if not ys:
        ys = [int(x) for x in re.findall(r'\b(1[5-9]\d{2}|20[0-2]\d)\b', reference)]
    return ys


def strip_tags(text):
    text = html.unescape(text or '')
    return re.sub(r'<[^>]+>', '', text).strip()


def main():
    state = json.load(open(os.path.join(WORK, 'cache', 'network_state.json'), encoding='utf-8'))
    base_dir = os.path.join(WORK, 'base')
    lit_src = os.path.join(base_dir, 'literature.json') if os.path.exists(os.path.join(base_dir, 'literature.json')) else os.path.join(REPO, 'literature.json')
    tax_src = os.path.join(base_dir, 'taxonomy.json') if os.path.exists(os.path.join(base_dir, 'taxonomy.json')) else os.path.join(REPO, 'taxonomy.json')
    existing_lit = json.load(open(lit_src, encoding='utf-8'))
    existing_tax = json.load(open(tax_src, encoding='utf-8'))
    legacy_parsed = json.load(open(os.path.join(WORK, 'cache', 'xoi_parsed.json'), encoding='utf-8'))
    legacy_resolved = json.load(open(os.path.join(WORK, 'cache', 'legacy_resolved.json'), encoding='utf-8'))

    source_details = dict(state.get('sources', {}))
    api_sources = dict(state.get('api_sources', {}))
    taxa_state = state.get('taxa', {})
    seed_taxa = state.get('seed_taxa', {})
    synonyms_state = state.get('synonyms', {})
    parent_sources_path = os.path.join(WORK, 'cache', 'parent_sources.json')
    if os.path.exists(parent_sources_path):
        parent_sources = json.load(open(parent_sources_path, encoding='utf-8'))
        for pid, stubs in parent_sources.items():
            if pid not in api_sources:
                api_sources[pid] = stubs
    parent_detail_path = os.path.join(WORK, 'cache', 'parent_source_details.json')
    if os.path.exists(parent_detail_path):
        for sid_s, det in json.load(open(parent_detail_path, encoding='utf-8')).items():
            if sid_s not in source_details:
                source_details[sid_s] = det

    # ---- source stubs lookup (fallback metadata) ----
    stub_by_sid = {}
    for aid_s, stubs in api_sources.items():
        for st in stubs or []:
            sid = st.get('source_id')
            if sid is not None and int(sid) not in stub_by_sid:
                stub_by_sid[int(sid)] = st

    # ---- existing literature lookup for dedupe ----
    existing_lit_by_doi = {}
    existing_lit_by_title = {}
    for lit in existing_lit:
        d = clean_doi(lit.get('doi'))
        if d:
            existing_lit_by_doi[d] = lit
        t = norm(lit.get('title'))
        if t:
            existing_lit_by_title[t] = lit

    def source_meta(sid):
        sid = int(sid)
        det = source_details.get(str(sid)) or {}
        stub = stub_by_sid.get(sid) or {}
        ok = det and not det.get('error')
        reference = (det.get('name_ref') if ok else '') or stub.get('reference') or ''
        authors = strip_tags(det.get('authors')) if ok else ''
        title = strip_tags(det.get('title')) if ok else ''
        journal = strip_tags(det.get('journal')) if ok else ''
        year_raw = strip_tags(det.get('year_raw')) if ok else ''
        years = list(det.get('years') or []) if ok else []
        if not years:
            years = parse_year(year_raw or reference)
        if not title or len(title) <= 2:
            # try to parse from reference: authors (year). title. journal ...
            m = re.match(r'^(.*?)\s*\((\d{4}[^)]*)\)\.\s*(.*?)(?:\.\s|$)', reference)
            if m:
                authors = authors or m.group(1).strip()
                title = m.group(3).strip()
                if not year_raw:
                    year_raw = m.group(2).strip()
            elif len(title) <= 2:
                title = reference
        year_start = min(years) if years else None
        year_display = year_raw or (str(year_start) if year_start else '')
        doi = clean_doi(det.get('doi') if ok else '')
        if not doi and stub.get('doi'):
            doi = clean_doi(stub.get('doi'))
        link = (det.get('link') if ok else '') or ''
        fulltext = stub.get('fulltext') or ''
        url = link
        if not url and doi:
            url = 'https://doi.org/' + doi
        if not url and fulltext:
            url = fulltext
        return {
            'source_id': sid,
            'reference': reference,
            'authors': authors,
            'title': title or reference,
            'journal': journal,
            'year_raw': year_raw,
            'year_display': year_display,
            'year_start': year_start,
            'years': sorted(set(years)),
            'doi': doi,
            'url': url,
            'link': link,
            'fulltext': fulltext,
            'type': det.get('type') if ok else '',
            'suffix': det.get('suffix') if ok else '',
            'zoobank': det.get('zoobank') if ok else '',
        }

    # Collect all relevant source IDs: api sources + source details
    source_ids = set()
    for stubs in api_sources.values():
        for st in stubs or []:
            if st.get('source_id') is not None:
                source_ids.add(int(st['source_id']))
    for k, det in source_details.items():
        if det and not det.get('error'):
            source_ids.add(int(k))

    # ---- build literature records ----
    lit_entries = {}
    for lit in existing_lit:
        entry = dict(lit)
        entry.setdefault('source', 'dctm')
        if not entry.get('year_int'):
            ys = parse_year(str(entry.get('year') or ''))
            if ys:
                entry['year_int'] = min(ys)
        lit_entries[lit['id']] = entry

    source_to_lit_id = {}
    source_meta_cache = {}
    for sid in sorted(source_ids):
        meta = source_meta(sid)
        source_meta_cache[sid] = meta
        # dedupe to existing by doi / title
        matched = None
        if meta['doi'] and meta['doi'] in existing_lit_by_doi:
            matched = existing_lit_by_doi[meta['doi']]
        elif meta['title'] and norm(meta['title']) in existing_lit_by_title:
            matched = existing_lit_by_title[norm(meta['title'])]
        if matched:
            lid = matched['id']
            entry = lit_entries[lid]
            entry.setdefault('molluscabase_source_ids', [])
            if sid not in entry['molluscabase_source_ids']:
                entry['molluscabase_source_ids'].append(sid)
            entry['source'] = entry.get('source', 'dctm') + '+molluscabase' if 'molluscabase' not in entry.get('source', '') else entry.get('source')
        else:
            lid = lit_id_for_source(sid)
            entry = {
                'id': lid,
                'title': meta['title'],
                'authors': meta['authors'],
                'journal': meta['journal'],
                'year': meta['year_display'],
                'doi': meta['doi'],
                'url': meta['url'],
                'abstract': '',
                'is_oa': False,
                'source': 'molluscabase',
                'molluscabase_source_id': sid,
                'reference': meta['reference'],
                'suffix': meta['suffix'],
                'link': meta['link'],
                'fulltext': meta['fulltext'],
                'zoobank': meta['zoobank'],
                'year_int': meta['year_start'],
            }
        lit_entries[lid] = entry
        source_to_lit_id[sid] = lid

    # ---- collect target taxa records ----
    all_taxa = {}
    for k, rec in taxa_state.items():
        if rec:
            all_taxa[str(rec.get('AphiaID'))] = rec
    for k, rec in seed_taxa.items():
        if rec and str(rec.get('AphiaID')) not in all_taxa:
            all_taxa[str(rec.get('AphiaID'))] = rec

    target_taxa = {}
    for aid_s, rec in all_taxa.items():
        fam = rec.get('family')
        if fam in TARGET_FAMILIES or aid_s in seed_taxa:
            target_taxa[aid_s] = rec

    # add parent genus/family records if a cache file was produced
    parent_cache_path = os.path.join(WORK, 'cache', 'parent_taxa.json')
    parent_taxa = {}
    if os.path.exists(parent_cache_path):
        parent_taxa = json.load(open(parent_cache_path, encoding='utf-8'))

    # ---- legacy enrichment index ----
    legacy_by_post_id = {str(p['post_id']): p for p in legacy_parsed}
    legacy_by_aphia = defaultdict(list)
    for entry in legacy_resolved.get('resolved', []):
        rec = entry.get('record') or {}
        aid = rec.get('AphiaID')
        if aid is None:
            continue
        for post in entry.get('posts', []):
            pid = str(post.get('id'))
            p = legacy_by_post_id.get(pid)
            if p:
                legacy_by_aphia[str(aid)].append(p)

    # ---- build TAXid entries ----
    existing_tax_by_name = {}
    for tax in existing_tax:
        existing_tax_by_name[(norm(tax.get('name')), (tax.get('level') or '').lower())] = tax

    taxa_entries = []
    used_existing_ids = set()
    aphia_to_tax_id = {}
    # Internal-only mapping for building literature_network edges. The legacy
    # taxonomy `source_uses` field is deprecated and no longer persisted.
    source_uses_by_tid = {}

    def make_tax_entry(aid_s, rec, is_parent=False):
        aid = int(rec.get('AphiaID'))
        rank = (rec.get('rank') or '').lower()
        level = rec.get('rank') or 'Taxon'
        name = rec.get('scientificname') or ''
        key = (norm(name), level.lower())
        existing = existing_tax_by_name.get(key)
        reused_existing = False
        if existing and existing.get('id') not in used_existing_ids:
            tid = existing['id']
            entry = dict(existing)
            used_existing_ids.add(tid)
            reused_existing = True
        else:
            tid = tax_id_for_aphia(aid)
            entry = {
                'id': tid,
                'name': name,
                'level': level,
                'type': '',
                'lit_id': '',
                'parent_tax_id': None,
                'description': '',
            }
        # gather edges for this taxon from api_sources (its own id and its originalNameUsageID)
        edge_sids = []
        own_stubs = api_sources.get(str(aid), [])
        for st in own_stubs:
            if st.get('source_id') is not None:
                edge_sids.append((int(st['source_id']), st.get('use') or ''))
        orig_id = rec.get('originalNameUsageID')
        orig_rec = None
        if orig_id and str(orig_id) != str(aid):
            orig_rec = all_taxa.get(str(orig_id)) or parent_taxa.get(str(orig_id))
            if orig_rec is not None:
                for st in api_sources.get(str(orig_id), []):
                    if st.get('source_id') is not None:
                        edge_sids.append((int(st['source_id']), st.get('use') or ''))
        # also consider source detail rows containing this taxon
        for sid_s, det in source_details.items():
            if not det or det.get('error'):
                continue
            sid = int(sid_s)
            for row in det.get('taxa', []):
                chain = row.get('chain_ids') or []
                if aid in chain:
                    edge_sids.append((sid, row.get('use') or ''))
        # dedupe edges preserving first use
        edge_map = {}
        for sid, use in edge_sids:
            if sid not in edge_map or (use and not edge_map[sid]):
                edge_map[sid] = use
        # determine mother source / type
        mother_sid = None
        for sid, use in edge_map.items():
            if 'original description' in use.lower():
                if mother_sid is None:
                    mother_sid = sid
                else:
                    # choose earliest year if both
                    y1 = source_meta_cache.get(mother_sid, {}).get('year_start') or 9999
                    y2 = source_meta_cache.get(sid, {}).get('year_start') or 9999
                    if y2 < y1:
                        mother_sid = sid
        if mother_sid is None and edge_map:
            # earliest dated source, else lowest id
            def sort_key(sid):
                m = source_meta_cache.get(sid)
                if not m:
                    m = source_meta(sid)
                    source_meta_cache[sid] = m
                return (m.get('year_start') or 9999, sid)
            mother_sid = min(edge_map.keys(), key=sort_key)
        mother_lid = source_to_lit_id.get(mother_sid, '') if mother_sid else ''
        lit_ids = []
        for sid in sorted(edge_map.keys(), key=lambda s: ((source_meta_cache.get(s, {}).get('year_start') or 9999), s)):
            lid = source_to_lit_id.get(sid)
            if lid and lid not in lit_ids:
                lit_ids.append(lid)
        # type: new combination if accepted name differs from original usage, else new taxon
        typ = 'new taxon'
        if not is_parent:
            if orig_rec is not None and norm(orig_rec.get('scientificname')) != norm(name):
                typ = 'new combination'
            elif rec.get('authority', '').strip().startswith('(') and rec.get('rank') == 'Species':
                typ = 'new combination'
        else:
            typ = 'higher taxon'
        if reused_existing and entry.get('type'):
            typ = entry['type']
        if reused_existing and entry.get('lit_id'):
            mother_lid = entry['lit_id']
        entry.update({
            'name': name,
            'level': level,
            'type': typ,
            'lit_id': mother_lid,
            'aphia_id': aid,
            'authority': rec.get('authority') or '',
            'status': rec.get('status') or '',
            'valid_aphia_id': rec.get('valid_AphiaID'),
            'family': rec.get('family') or '',
            'genus': rec.get('genus') or '',
            'rank': rec.get('rank') or '',
            'molluscabase_url': rec.get('url') or ('https://www.molluscabase.org/aphia.php?p=taxdetails&id=%s' % aid),
            'lit_ids': lit_ids,
        })
        entry.pop('source_uses', None)
        source_uses_by_tid[tid] = {str(s): u for s, u in edge_map.items()}
        # parent link if known
        parent_aid = rec.get('parentNameUsageID')
        if parent_aid is not None:
            parent_rec = parent_taxa.get(str(parent_aid)) or all_taxa.get(str(parent_aid))
            if parent_rec:
                entry['parent_aphia_id'] = parent_aid
                parent_entry_id = tax_id_for_aphia(int(parent_aid))
                entry['parent_tax_id'] = parent_entry_id
                # ensure parent entry exists in map (to be added later if not)
                if str(parent_aid) not in parent_taxa and str(parent_aid) not in all_taxa:
                    parent_taxa[str(parent_aid)] = parent_rec
            else:
                entry['parent_aphia_id'] = parent_aid
        # legacy enrichment
        leg_posts = legacy_by_aphia.get(str(aid), [])
        if leg_posts:
            p = leg_posts[0]
            entry['chinese_name'] = p.get('chinese_name') or ''
            entry['description'] = entry.get('description') or p.get('description') or ''
            entry['legacy'] = {
                'post_id': p.get('post_id'),
                'title': p.get('title'),
                'url': p.get('url'),
                'date': p.get('date'),
                'locality': p.get('locality'),
                'type_locality': p.get('type_locality'),
                'original_literature_text': p.get('original_literature'),
                'synonyms_text': p.get('synonyms_text'),
                'classification_change': p.get('classification_change'),
            }
        else:
            if 'description' not in entry:
                entry['description'] = ''
        # synonyms summary
        syns = synonyms_state.get(str(aid), [])
        if syns:
            entry['synonyms'] = [
                {
                    'aphia_id': s.get('AphiaID'),
                    'name': s.get('scientificname'),
                    'authority': s.get('authority'),
                    'status': s.get('status'),
                    'valid_name': s.get('valid_name'),
                }
                for s in syns
            ]
        return tid, entry

    # first create entries for target taxa
    for aid_s, rec in sorted(target_taxa.items(), key=lambda kv: kv[0]):
        tid, entry = make_tax_entry(aid_s, rec)
        aphia_to_tax_id[aid_s] = tid
        taxa_entries.append(entry)

    # add parent taxa records (genus/family) so classification chain exists
    added_parent_ids = set()
    for aid_s, rec in list(parent_taxa.items()):
        if not rec or aid_s in aphia_to_tax_id:
            continue
        tid, entry = make_tax_entry(aid_s, rec, is_parent=True)
        aphia_to_tax_id[aid_s] = tid
        taxa_entries.append(entry)
        added_parent_ids.add(aid_s)
    # link parents by parent_tax_id
    by_tid = {t['id']: t for t in taxa_entries}
    for t in taxa_entries:
        paid = t.get('parent_aphia_id')
        if paid is not None and str(paid) in aphia_to_tax_id:
            t['parent_tax_id'] = aphia_to_tax_id[str(paid)]

    # ---- merge existing taxonomy records not yet used ----
    merged_taxa = []
    seen_ids = set()
    for t in taxa_entries:
        if t['id'] in seen_ids:
            continue
        seen_ids.add(t['id'])
        merged_taxa.append(t)
    for t in existing_tax:
        if t.get('id') not in seen_ids:
            extra = dict(t)
            inherited_uses = extra.pop('source_uses', None)
            if inherited_uses:
                source_uses_by_tid[extra.get('id')] = inherited_uses
            merged_taxa.append(extra)
            seen_ids.add(t.get('id'))

    # ---- build network edges ----
    taxon_source_edges = []
    mother_links = []
    timeline = []
    seen_edge_keys = set()
    seen_mother_keys = set()
    for t in merged_taxa:
        tid = t['id']
        uses = source_uses_by_tid.get(tid) or {}
        if not uses:
            continue
        name = t.get('name')
        edges = []
        for sid_s, use in uses.items():
            sid = int(sid_s)
            lid = source_to_lit_id.get(sid)
            if not lid:
                continue
            meta = source_meta_cache.get(sid) or source_meta(sid)
            edges.append({
                'taxon_id': tid,
                'taxon_name': name,
                'aphia_id': t.get('aphia_id'),
                'source_id': sid,
                'lit_id': lid,
                'use': use,
                'year': meta.get('year_start'),
            })
        # dedupe
        for e in edges:
            key = (e['taxon_id'], e['source_id'], e['use'])
            if key in seen_edge_keys:
                continue
            seen_edge_keys.add(key)
            taxon_source_edges.append(e)
        # mother link
        mother_lid = t.get('lit_id')
        mother_edge = next((e for e in edges if e['lit_id'] == mother_lid), None)
        mother_year = mother_edge.get('year') if mother_edge else None
        for e in edges:
            if e['lit_id'] == mother_lid:
                continue
            key = (mother_lid, e['lit_id'], tid, e['use'])
            if key in seen_mother_keys:
                continue
            seen_mother_keys.add(key)
            mother_links.append({
                'mother_lit_id': mother_lid,
                'child_lit_id': e['lit_id'],
                'via_taxon_id': tid,
                'via_taxon_name': name,
                'aphia_id': t.get('aphia_id'),
                'relation': e['use'] or 'related source',
                'mother_year': mother_year,
                'child_year': e.get('year'),
                'source_id': e['source_id'],
            })
            timeline.append({
                'taxon_id': tid,
                'taxon_name': name,
                'year': e.get('year'),
                'lit_id': e['lit_id'],
                'mother_lit_id': mother_lid,
                'relation': e['use'] or 'related source',
                'source_id': e['source_id'],
            })
    # dedupe timeline
    seen_tl = set()
    tl2 = []
    for ev in timeline:
        k = (ev['taxon_id'], ev['year'], ev['lit_id'], ev['relation'])
        if k in seen_tl:
            continue
        seen_tl.add(k)
        tl2.append(ev)
    timeline = sorted(tl2, key=lambda x: (x.get('year') or 9999, x.get('taxon_name') or ''))
    # sort literature by year asc for chronological processing
    lit_list = sorted(lit_entries.values(), key=lambda x: (x.get('year_int') or 9999, x.get('id') or ''))
    # order taxa entries: accepted/seed first then parent? keep simple by level rank
    level_order = {'Family': 0, 'Subfamily': 1, 'Tribe': 2, 'Genus': 3, 'Subgenus': 4, 'Species': 5, 'Subspecies': 6}
    merged_taxa.sort(key=lambda t: (level_order.get(t.get('level'), 9), t.get('name') or ''))

    # ---- name changes from source detail chains ----
    name_changes = []
    seen_nc = set()
    for sid_s, det in source_details.items():
        if not det or det.get('error'):
            continue
        sid = int(sid_s)
        lid = source_to_lit_id.get(sid)
        if not lid:
            continue
        meta = source_meta_cache.get(sid) or source_meta(sid)
        for row in det.get('taxa', []):
            chain = row.get('chain_ids') or []
            names = row.get('chain_names') or []
            if len(names) < 2:
                continue
            mapped_taxa = [aphia_to_tax_id.get(str(cid)) for cid in chain if str(cid) in aphia_to_tax_id]
            if not mapped_taxa:
                continue
            key = (sid, tuple(chain), row.get('use'))
            if key in seen_nc:
                continue
            seen_nc.add(key)
            name_changes.append({
                'taxon_id': mapped_taxa[-1],
                'source_id': sid,
                'lit_id': lid,
                'year': meta.get('year_start'),
                'use': row.get('use') or '',
                'chain_ids': chain,
                'chain_names': names,
                'orig_name': row.get('orig_name'),
                'accepted_name': row.get('accepted_name'),
                'orig_id': row.get('orig_id'),
                'accepted_id': row.get('accepted_id'),
            })
    name_changes.sort(key=lambda x: (x.get('year') or 9999, x.get('accepted_name') or ''))

    network = {
        'generated_at': time.strftime('%Y-%m-%d %H:%M:%S'),
        'meta': {
            'source': 'MolluscaBase REST + source detail pages',
            'families': sorted(TARGET_FAMILIES),
            'summary': {
                'literature': len(lit_list),
                'taxa': len(merged_taxa),
                'taxon_source_edges': len(taxon_source_edges),
                'mother_links': len(mother_links),
                'timeline_events': len(timeline),
                'name_changes': len(name_changes),
            },
        },
        'taxon_source_edges': taxon_source_edges,
        'mother_links': mother_links,
        'timeline': timeline,
        'name_changes': name_changes,
    }

    json.dump(lit_list, open(os.path.join(OUT, 'literature.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    json.dump(merged_taxa, open(os.path.join(OUT, 'taxonomy.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    json.dump(network, open(os.path.join(OUT, 'literature_network.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print('OUT literature', len(lit_list), 'taxa', len(merged_taxa), 'edges', len(taxon_source_edges), 'mother_links', len(mother_links), 'timeline', len(timeline))
    # stats
    yrs = [x.get('year_int') for x in lit_list if x.get('year_int')]
    print('lit years', min(yrs) if yrs else None, max(yrs) if yrs else None)
    print('taxa with legacy', sum(1 for t in merged_taxa if t.get('legacy')))
    print('taxa with lit_id', sum(1 for t in merged_taxa if t.get('lit_id')))
    print('taxa without lit_id', sum(1 for t in merged_taxa if source_uses_by_tid.get(t.get('id')) and not t.get('lit_id')))
    # mother link sample
    for l in mother_links[:3]:
        print('LINK', l)


if __name__ == '__main__':
    main()
