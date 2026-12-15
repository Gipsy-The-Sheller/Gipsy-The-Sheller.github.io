#!/usr/bin/env python3
"""Cached client for MolluscaBase REST + source detail pages."""
import os
import re
import json
import time
import hashlib
import urllib.parse
import requests
from bs4 import BeautifulSoup

WORK = r'E:/Codes/DCTM-work'
CACHE_DIR = os.path.join(WORK, 'cache', 'mb')
os.makedirs(CACHE_DIR, exist_ok=True)

BASE = 'https://www.molluscabase.org/'
REST = BASE + 'aphia.php?p=rest&__route__/'

SESSION = requests.Session()
SESSION.headers.update({
    'User-Agent': 'Mozilla/5.0 (DCTM literature network research; Gipsy-The-Sheller)',
    'Accept': 'application/json',
})


def _cache_path(kind, key):
    h = hashlib.sha1(key.encode('utf-8')).hexdigest()
    d = os.path.join(CACHE_DIR, kind)
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, h + '.json')


def _read_cache(kind, key):
    p = _cache_path(kind, key)
    if os.path.exists(p):
        try:
            return json.load(open(p, encoding='utf-8'))
        except Exception:
            return None
    return None


def _write_cache(kind, key, value):
    p = _cache_path(kind, key)
    tmp = p + '.tmp'
    json.dump(value, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False)
    os.replace(tmp, p)


def rest_get(route, retries=3, delay=0.35):
    """GET a MolluscaBase REST route with persistent cache."""
    cached = _read_cache('rest', route)
    if cached is not None:
        return cached
    url = REST + route
    last_err = None
    for attempt in range(retries):
        try:
            r = SESSION.get(url, timeout=40)
            if r.status_code == 204 or not r.text.strip():
                data = []
            elif r.status_code == 200:
                data = r.json()
            else:
                raise RuntimeError('HTTP %s' % r.status_code)
            _write_cache('rest', route, data)
            time.sleep(delay)
            return data
        except Exception as e:
            last_err = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError('rest_get failed %s: %r' % (route, last_err))


def search_records(name, like=False):
    q = urllib.parse.quote(name)
    route = 'AphiaRecordsByName/%s?like=%s&marine_only=false' % (q, 'true' if like else 'false')
    try:
        data = rest_get(route)
    except Exception:
        return []
    if isinstance(data, dict):
        data = [data]
    return data if isinstance(data, list) else []


def record_by_id(aid):
    route = 'AphiaRecordByAphiaID/%s' % aid
    try:
        data = rest_get(route)
    except Exception:
        return None
    return data if isinstance(data, dict) else None


def children_by_id(aid):
    route = 'AphiaChildrenByAphiaID/%s' % aid
    try:
        data = rest_get(route)
    except Exception:
        return []
    return data if isinstance(data, list) else []


def synonyms_by_id(aid):
    route = 'AphiaSynonymsByAphiaID/%s' % aid
    try:
        data = rest_get(route)
    except Exception:
        return []
    return data if isinstance(data, list) else []


def sources_by_id(aid):
    route = 'AphiaSourcesByAphiaID/%s' % aid
    try:
        data = rest_get(route)
    except Exception:
        return []
    if isinstance(data, dict):
        data = [data]
    return data if isinstance(data, list) else []


def classification_by_id(aid):
    route = 'AphiaClassificationByAphiaID/%s' % aid
    try:
        data = rest_get(route)
    except Exception:
        return None
    return data if isinstance(data, dict) else None


def _clean_text(v):
    if v is None:
        return ''
    v = re.sub(r'<[^>]+>', '', str(v))
    return re.sub(r'\s+', ' ', v).strip()


def _field(soup, name):
    div = soup.find(id=name)
    return _clean_text(div.get_text(' ', strip=True)) if div else ''


def _parse_taxa(soup):
    """Parse the taxa tab on a sourcedetails page."""
    div = soup.find(id='taxa')
    if not div:
        return []
    rows = []
    raw = str(div)
    m = re.search(r'<div[^>]*id="taxa"[^>]*>(.*)</div>', raw, re.S)
    inner = m.group(1) if m else raw
    parts = re.split(r'<br\s*/?>', inner)
    for part in parts:
        if 'taxdetails' not in part:
            continue
        seg = BeautifulSoup(part, 'html.parser')
        links = [a for a in seg.find_all('a', href=True) if 'taxdetails' in a.get('href', '')]
        if not links:
            continue
        chain_ids = []
        chain_names = []
        for a in links:
            mm = re.search(r'[?&]id=(\d+)', a['href'])
            if not mm:
                continue
            chain_ids.append(int(mm.group(1)))
            # name is in <i> elements that are not the star icon
            itags = [i for i in a.find_all('i') if 'fa-star' not in ' '.join(i.get('class', [])) and 'aphia_icon_link' not in ' '.join(i.get('class', []))]
            name = _clean_text(itags[0].get_text(' ', strip=True)) if itags else _clean_text(a.get_text(' ', strip=True))
            chain_names.append(name)
        if not chain_ids:
            continue
        full_text = _clean_text(seg.get_text(' ', strip=True))
        use = ''
        mm = re.search(r'\(([^()]+)\)\s*$', full_text)
        if mm:
            use = mm.group(1).strip()
        rows.append({
            'orig_id': chain_ids[0],
            'orig_name': chain_names[0],
            'accepted_id': chain_ids[-1],
            'accepted_name': chain_names[-1],
            'chain_ids': chain_ids,
            'chain_names': chain_names,
            'same_name': chain_ids[0] == chain_ids[-1],
            'use': use,
            'raw': full_text,
        })
    return rows


def _parse_source_detail(sid, html_text):
    soup = BeautifulSoup(html_text, 'html.parser')
    title = _field(soup, 'Title')
    authors = _field(soup, 'Authors')
    year_raw = _field(soup, 'Year')
    journal = _field(soup, 'Journal')
    suffix = _field(soup, 'Suffix')
    type_ = _field(soup, 'Type')
    link = _field(soup, 'Link')
    doi = _field(soup, 'DOI')
    zoobank = _field(soup, 'Zoobank')
    name_ref = _field(soup, 'Name')
    # year int: first 4-digit year
    ym = re.search(r'(1[5-9]\d{2}|20\d{2})', year_raw or name_ref)
    year_int = int(ym.group(1)) if ym else None
    # years range endpoints
    years = [int(x) for x in re.findall(r'\b(1[5-9]\d{2}|20\d{2})\b', year_raw or name_ref)]
    taxa = _parse_taxa(soup)
    return {
        'source_id': int(sid),
        'name_ref': name_ref,
        'authors': authors,
        'year_raw': year_raw,
        'year': year_int,
        'years': years,
        'title': title,
        'journal': journal,
        'suffix': suffix,
        'type': type_,
        'link': link,
        'doi': doi,
        'zoobank': zoobank,
        'taxa': taxa,
        'source_url': BASE + 'aphia.php?p=sourcedetails&id=%d' % int(sid),
    }


def source_detail(sid, retries=3, delay=0.3):
    key = 'source:%s' % sid
    cached = _read_cache('source', key)
    if cached is not None:
        return cached
    url = BASE + 'aphia.php?p=sourcedetails&id=%s' % sid
    last_err = None
    for attempt in range(retries):
        try:
            r = SESSION.get(url, timeout=40)
            if r.status_code != 200:
                raise RuntimeError('HTTP %s' % r.status_code)
            data = _parse_source_detail(sid, r.text)
            _write_cache('source', key, data)
            time.sleep(delay)
            return data
        except Exception as e:
            last_err = e
            time.sleep(1.2 * (attempt + 1))
    return {'source_id': int(sid), 'error': repr(last_err), 'taxa': []}
