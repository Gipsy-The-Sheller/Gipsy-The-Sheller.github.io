#!/usr/bin/env python3
"""Crawl MolluscaBase mother-literature network for legacy seed taxa.

Resumable: all REST/source responses are cached by mb_client; logical state is
saved to cache/network_state.json after each step.
"""
import os
import sys
import json
import time
import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed
sys.path.insert(0, r'E:/Codes/DCTM-work/scripts')
import mb_client as mb

WORK = r'E:/Codes/DCTM-work'
STATE_PATH = os.path.join(WORK, 'cache', 'network_state.json')
LOG_PATH = os.path.join(WORK, 'logs', 'network_progress.json')
TARGET_FAMILIES = {'Clausiliidae', 'Camaenidae', 'Enidae'}


def load_state():
    if os.path.exists(STATE_PATH):
        return json.load(open(STATE_PATH, encoding='utf-8'))
    return {
        'seed_taxa': {},        # aphia_id -> record
        'taxa': {},             # aphia_id(str) -> record
        'synonyms': {},         # aphia_id(str) -> list of synonym records
        'api_sources': {},      # aphia_id(str) -> list of source stubs from REST
        'sources': {},          # source_id(str) -> parsed source detail
        'source_errors': {},
        'done_seed_taxa': [],
        'done_source_details': [],
        'stats': {},
    }


def save_state(state):
    tmp = STATE_PATH + '.tmp'
    json.dump(state, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False)
    os.replace(tmp, STATE_PATH)


def write_progress(phase, extra=None):
    data = {'phase': phase, 'ts': time.strftime('%Y-%m-%d %H:%M:%S')}
    if extra:
        data.update(extra)
    tmp = LOG_PATH + '.tmp'
    json.dump(data, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    os.replace(tmp, LOG_PATH)


def main():
    limit = int(os.environ.get('SEED_LIMIT', '0'))
    resolved = json.load(open(os.path.join(WORK, 'cache', 'legacy_resolved.json'), encoding='utf-8'))
    seed_records = {}
    for entry in resolved.get('resolved', []):
        rec = entry.get('record')
        if not rec:
            continue
        aid = rec.get('AphiaID')
        if rec.get('valid_AphiaID') and rec.get('status') != 'accepted':
            vid = rec.get('valid_AphiaID')
            vr = mb.record_by_id(vid)
            if vr:
                rec = vr
                aid = vid
        if rec.get('family') and rec.get('family') not in TARGET_FAMILIES:
            continue
        seed_records[str(aid)] = rec
        if limit and len(seed_records) >= limit:
            break
    print('seed taxa:', len(seed_records), flush=True)

    state = load_state()
    state['seed_taxa'] = seed_records

    # Phase 1: seed taxon records, synonyms, sources lists
    done_seed = set(state['done_seed_taxa'])
    seeds = list(seed_records.items())
    for idx, (aid_s, rec) in enumerate(seeds):
        if aid_s in done_seed:
            continue
        aid = int(aid_s)
        full = mb.record_by_id(aid)
        if full:
            state['taxa'][aid_s] = full
            rec = full
        syn = mb.synonyms_by_id(aid)
        state['synonyms'][aid_s] = syn
        source_taxa_ids = [aid]
        orig_id = rec.get('originalNameUsageID')
        if orig_id and orig_id != aid:
            source_taxa_ids.append(orig_id)
            os_s = str(orig_id)
            if os_s not in state['taxa']:
                os_rec = mb.record_by_id(orig_id)
                if os_rec:
                    state['taxa'][os_s] = os_rec
        for tid in source_taxa_ids:
            ts = str(tid)
            stubs = mb.sources_by_id(tid)
            state['api_sources'][ts] = stubs
        state['done_seed_taxa'].append(aid_s)
        save_state(state)
        if (idx + 1) % 10 == 0 or idx == len(seeds) - 1:
            write_progress('seed_taxa', {
                'done_seed_taxa': len(state['done_seed_taxa']),
                'total_seed_taxa': len(seeds),
                'sources_in_api': len(state['api_sources']),
                'elapsed': time.strftime('%H:%M:%S'),
            })
            print('seed', len(state['done_seed_taxa']), '/', len(seeds), flush=True)

    # Collect all source ids discovered from API source lists
    source_ids = set()
    for aid_s, stubs in state['api_sources'].items():
        for stub in stubs or []:
            sid = stub.get('source_id')
            if sid is not None:
                source_ids.add(int(sid))

    # Phase 2: fetch source detail pages (2 workers, state updated in main thread)
    done_src = set(state['done_source_details'])
    src_list = sorted(source_ids)
    pending = [sid for sid in src_list if str(sid) not in done_src]
    print('unique sources from API:', len(src_list), 'already done:', len(done_src), 'pending:', len(pending), flush=True)
    if pending:
        with ThreadPoolExecutor(max_workers=2) as ex:
            futures = {ex.submit(mb.source_detail, sid): sid for sid in pending}
            for idx, fut in enumerate(as_completed(futures)):
                sid = futures[fut]
                ss = str(sid)
                try:
                    detail = fut.result()
                except Exception as e:
                    detail = {'source_id': int(sid), 'error': repr(e), 'taxa': []}
                state['sources'][ss] = detail
                if detail.get('error'):
                    state['source_errors'][ss] = detail.get('error')
                state['done_source_details'].append(ss)
                if (idx + 1) % 20 == 0 or idx == len(pending) - 1:
                    save_state(state)
                    write_progress('source_details', {
                        'done_source_details': len(state['done_source_details']),
                        'total_source_details': len(src_list),
                        'sources_stored': len(state['sources']),
                        'source_errors': len(state['source_errors']),
                    })
                    print('source', len(state['done_source_details']), '/', len(src_list), flush=True)

    save_state(state)
    # summary
    details = [s for s in state['sources'].values() if not s.get('error')]
    years = [s.get('year') for s in details if s.get('year')]
    links = sum(len(s.get('taxa', [])) for s in details)
    print('DONE seeds=%d sources=%d details=%d links=%d years=%s-%s' % (
        len(state['taxa']), len(source_ids), len(details), links,
        min(years) if years else None, max(years) if years else None), flush=True)
    write_progress('done', {
        'seed_taxa': len(state['taxa']),
        'sources': len(details),
        'links': links,
        'years': [min(years) if years else None, max(years) if years else None],
    })


if __name__ == '__main__':
    try:
        main()
    except Exception:
        traceback.print_exc()
        write_progress('error', {'traceback': traceback.format_exc()[-2000:]})
        sys.exit(1)
