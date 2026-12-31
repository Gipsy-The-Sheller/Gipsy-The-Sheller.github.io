#!/usr/bin/env python3
"""Build dctm_overview.json for DCTM overview charts and China heatmap."""
import os
import re
import json
from collections import Counter
from pathlib import Path

REPO = str(Path(__file__).resolve().parents[2])

PROV_ALIASES = {
    '北京市': ['北京'],
    '天津市': ['天津'],
    '河北省': ['河北', '石家庄', '保定', '唐山', '邯郸', '邢台', '秦皇岛'],
    '山西省': ['山西', '太原', '大同'],
    '内蒙古自治区': ['内蒙古', '呼和浩特', '兴安盟', '赤峰'],
    '辽宁省': ['辽宁', '沈阳', '大连', '丹东'],
    '吉林省': ['吉林', '长春', '延边'],
    '黑龙江省': ['黑龙江', '哈尔滨', '黑河'],
    '上海市': ['上海', '松江', '徐家汇', '吴泾', '杨浦'],
    '江苏省': ['江苏', '南京', '镇江', '苏州', '无锡', '常州', '徐州', '连云港', '南通', '扬州', '句容'],
    '浙江省': ['浙江', '杭州', '宁波', '温州', '金华', '台州', '丽水', '舟山', '衢州', '德清', '嵊州', '淳安', '天姥山', '瑞安', '桐庐', '永康', '舟山'],
    '安徽省': ['安徽', '合肥', '宁国', '泾县', '黄山', '宣城', '芜湖', '蚌埠'],
    '福建省': ['福建', '福州', '厦门', '武夷山', '南平', '南坪', '泉州', '永泰'],
    '江西省': ['江西', '南昌', '庐山', '九江', '宜春', '上饶', '景德镇', '赣州'],
    '山东省': ['山东', '济南', '青岛', '烟台', '威海', '泰安'],
    '河南省': ['河南', '郑州', '洛阳', '开封', '南阳', '信阳'],
    '湖北省': ['湖北', 'Hupeh', '武汉', '宜昌', '神农架', '巴东', '襄阳', '黄冈', '利川', '长阳', '当阳', '恩施'],
    '湖南省': ['湖南', 'Hunan', '长沙', '湘西', '衡山', '张家界', '岳阳', '株洲', '湘潭', '永顺'],
    '广东省': ['广东', 'Guangdong', 'Guang-dung', '广州', '清远', '深圳', '惠州', '肇庆', '韶关', '连州', '汕头', '雷州'],
    '广西壮族自治区': ['广西', 'Kouang-si', 'Kuang-si', 'Guangxi', '桂林', '南宁', '柳州', '玉林', '百色', '崇左', '平乐', '田林', '兴安', '宁明', '贵港', '都安', '大新', '乐业', '凌云', '临桂', '灵川', '荔浦', '阳朔', '来宾', '河池', '梧州', '平果'],
    '海南省': ['海南', 'Hainan', '海口', '三亚', '五指山', '霸王岭'],
    '重庆市': ['重庆', 'Chongqing', '万州', '万县', '奉节', '北碚', '丰都', '城口', '开州'],
    '四川省': ['四川', 'Sichuan', 'Sytshouan', 'Sytshuan', 'Se-tschuen', 'Szechuan', '成都', '康定', '汶川', '峨眉', '江油', '乐山', '巴中', '广元', '达州', '宜宾', '绵阳', '雅安'],
    '贵州省': ['贵州', 'Kweichow', 'Gui-dshou', '贵阳', '铜仁', '开阳', '梵净山', '遵义', '安顺', '兴义'],
    '云南省': ['云南', 'Yunnan', '昆明', '红河', '昭通', '大理', '文山', '金平', '临沧', '丽江', '西双版纳', '普洱', '曲靖', '鲁甸', '剑川', '麻栗坡', '马关', '富宁', '屏边', '西畴'],
    '西藏自治区': ['西藏', 'Tibet', '拉萨', '藏南'],
    '陕西省': ['陕西', 'Shaanxi', '西安', '略阳', '渭河', '秦岭', '汉中', '宝鸡', '咸阳', '安康', '商洛'],
    '甘肃省': ['甘肃', 'Gansu', '兰州', '陇南', '天水', '西固', '文县', '白龙江', '迭部', '舟曲'],
    '青海省': ['青海', '西宁'],
    '宁夏回族自治区': ['宁夏', '银川'],
    '新疆维吾尔自治区': ['新疆', 'Xinjiang', '乌鲁木齐', '天山', '阿拉山口', '伊犁', '喀什'],
    '台湾省': ['台湾', 'Taiwan', '台北', '高雄', '台南', '屏东', '宜兰', '台东', '花莲', '绿岛', '兰屿', '台中', '新竹', '嘉义', '南投'],
    '香港特别行政区': ['香港', 'Hong Kong', 'Hongkong', 'Shekko', '石澳'],
    '澳门特别行政区': ['澳门', 'Macau', 'Macao'],
}


def load_json(path):
    return json.load(open(path, encoding='utf-8'))


CONTRIBUTOR_DATASETS = [
    ('literature.json', None),
    ('taxonomy.json', None),
    ('sample.json', None),
    ('molecular_resources.json', None),
    ('taxonomists.json', None),
    ('institutions.json', None),
    ('orthologs.json', None),
    ('zjxc.json', 'specimens'),
]


def build_contributor_overview(repo, limit=10):
    """Aggregate provenance edit/create events by contributor for the top N."""
    registry = {}
    registry_path = os.path.join(repo, 'curation', 'contributors.json')
    if os.path.exists(registry_path):
        try:
            doc = load_json(registry_path)
            if isinstance(doc, dict) and isinstance(doc.get('contributors'), dict):
                registry = doc['contributors']
        except Exception:
            registry = {}

    counts = {}
    for filename, list_key in CONTRIBUTOR_DATASETS:
        path = os.path.join(repo, filename)
        if not os.path.exists(path):
            continue
        try:
            data = load_json(path)
        except Exception:
            continue
        if list_key and isinstance(data, dict):
            records = data.get(list_key, [])
        elif isinstance(data, list):
            records = data
        else:
            records = []
        for record in records:
            if not isinstance(record, dict):
                continue
            provenance = record.get('provenance')
            if not isinstance(provenance, list):
                continue
            for event in provenance:
                if not isinstance(event, dict):
                    continue
                cid = str(event.get('contributor_id') or '').strip()
                if not cid or cid == 'anonymous':
                    continue
                action = str(event.get('action') or '').strip().lower()
                bucket = counts.setdefault(cid, {'edit': 0, 'add': 0})
                if action == 'edit':
                    bucket['edit'] += 1
                elif action in ('create', 'add'):
                    bucket['add'] += 1

    rows = []
    for cid, bucket in counts.items():
        edit = int(bucket.get('edit', 0))
        add = int(bucket.get('add', 0))
        if edit == 0 and add == 0:
            continue
        profile = registry.get(cid) if isinstance(registry.get(cid), dict) else {}
        row = {
            'id': cid,
            'name': str(profile.get('name') or cid),
            'orcid': str(profile.get('orcid') or ''),
            'edit': edit,
            'add': add,
            'total': edit + add,
        }
        if profile.get('affiliation'):
            row['affiliation'] = str(profile.get('affiliation'))
        rows.append(row)
    rows.sort(key=lambda row: (-row['total'], -row['edit'], row['name'].lower(), row['id']))
    return rows[:limit], len(rows)


def parse_year(v):
    m = re.search(r'\b(1[5-9]\d{2}|20[0-2]\d)\b', str(v or ''))
    return int(m.group(1)) if m else None


def main():
    lit = load_json(os.path.join(REPO, 'literature.json'))
    tax = load_json(os.path.join(REPO, 'taxonomy.json'))
    samples = load_json(os.path.join(REPO, 'sample.json'))
    zjxc = load_json(os.path.join(REPO, 'zjxc.json'))
    geo = load_json(os.path.join(REPO, 'assets', 'data', 'china-provinces.json'))
    prov_names = [f['properties'].get('name') for f in geo.get('features', []) if f.get('properties', {}).get('name')]

    def lit_year(item):
        if not isinstance(item, dict):
            return None
        y = item.get('year_int')
        if isinstance(y, int):
            return y
        if isinstance(y, str) and y.isdigit():
            return int(y)
        return parse_year(item.get('year'))

    lit_by_id = {str(l.get('id')): l for l in lit if isinstance(l, dict)}
    tax_year_by_id = {}
    for t in tax:
        if not isinstance(t, dict):
            continue
        linked = lit_by_id.get(str(t.get('lit_id') or ''))
        y = lit_year(linked) if linked else None
        if not y:
            y = parse_year(t.get('authority'))
        tax_year_by_id[str(t.get('id'))] = y

    def bump(counter, year):
        if year:
            counter[(year // 10) * 10] += 1

    # Decade counts for the integrated overview line chart
    lit_dec = Counter()
    tax_dec = Counter()
    sample_dec = Counter()
    taxa_type_dec = {}
    for l in lit:
        bump(lit_dec, lit_year(l))
    for t in tax:
        if not isinstance(t, dict):
            continue
        y = tax_year_by_id.get(str(t.get('id')))
        bump(tax_dec, y)
        ttype = str(t.get('type') or '').strip()
        if ttype not in taxa_type_dec:
            taxa_type_dec[ttype] = Counter()
        bump(taxa_type_dec[ttype], y)
    for s in samples:
        if not isinstance(s, dict):
            continue
        y = parse_year(s.get('year') or s.get('date') or s.get('collection_date'))
        if not y and s.get('year_int') is not None:
            y = parse_year(s.get('year_int'))
        if not y:
            y = tax_year_by_id.get(str(s.get('tax_id') or ''))
        bump(sample_dec, y)

    def decade_map(counter):
        return {str(d): int(counter[d]) for d in sorted(counter)}

    # Every TAXid type (new taxon / new combination / higher taxon / ...) is
    # exposed as its own series instead of collapsing "other new treatments".
    type_priority = ['new taxon', 'new combination', 'new status', 'new nomen', 'new synonym', 'type species designation', 'higher taxon', 'common record', 're-description']
    ordered_types = [t for t in type_priority if t in taxa_type_dec]
    ordered_types += sorted(t for t in taxa_type_dec if t not in type_priority and t != '')
    if '' in taxa_type_dec:
        ordered_types.append('')
    taxa_types = {t: decade_map(taxa_type_dec[t]) for t in ordered_types}

    by_decade = [{'decade': str(d), 'count': lit_dec[d]} for d in sorted(lit_dec)]
    decade_series = {
        'literature': decade_map(lit_dec),
        'taxa': decade_map(tax_dec),
        'samples': decade_map(sample_dec),
        'new_taxa': decade_map(taxa_type_dec.get('new taxon', Counter())),
        'new_combination': decade_map(taxa_type_dec.get('new combination', Counter())),
        'taxa_types': taxa_types,
    }

    fam = Counter(t.get('family') or '其他/高级分类' for t in tax)
    families = []
    names = {'Clausiliidae': '烟管螺科', 'Camaenidae': '坚螺科', 'Enidae': '艾纳螺科'}
    for key in ['Clausiliidae', 'Camaenidae', 'Enidae']:
        families.append({'family': key, 'label_zh': names[key], 'count': fam.get(key, 0)})
    other = len(tax) - sum(x['count'] for x in families)
    if other:
        families.append({'family': 'Other', 'label_zh': '其他 / 高级分类', 'count': other})

    # localities -> province heatmap
    # Only use locality text / China province field from registered SMPid records (sample.json).
    def sample_locality(item):
        if str(item.get('country') or '') == 'China' and str(item.get('province') or '').strip():
            return str(item.get('province')).strip()
        for key in ('locality', 'location', 'loc', 'site'):
            value = item.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
        return ''

    localities = [sample_locality(item) for item in samples]
    zloc = []

    tax_by_id = {str(t.get('id')): t for t in tax if isinstance(t, dict) and t.get('id')}
    SPECIES_GROUP_LEVELS = {'species', 'subspecies', 'variety', 'form'}
    NON_NAME_BEARING_TYPES = {'new synonym', 'type species designation', 'common record', 're-description'}

    EXTENSION_TYPES = {'common record', 're-description'}

    def effective_valid_taxon_id(raw_id):
        cur = str(raw_id or '').strip()
        seen = set()
        for _ in range(64):
            if not cur or cur in seen:
                break
            seen.add(cur)
            rec = tax_by_id.get(cur)
            if not isinstance(rec, dict):
                break
            rtype = str(rec.get('type') or '').strip().lower()
            if rtype in EXTENSION_TYPES and str(rec.get('inherited_tax_id') or '').strip():
                nxt = str(rec.get('inherited_tax_id') or '').strip()
            else:
                nxt = str(rec.get('valid_tax_id') or '').strip()
            if not nxt or nxt == cur:
                break
            cur = nxt
        return cur

    def valid_species_id(raw_id):
        tid = effective_valid_taxon_id(raw_id)
        rec = tax_by_id.get(tid)
        if not isinstance(rec, dict):
            return ''
        rtype = str(rec.get('type') or '').strip().lower()
        if rtype in NON_NAME_BEARING_TYPES:
            return ''
        level = str(rec.get('level') or '').strip().lower()
        if level not in SPECIES_GROUP_LEVELS:
            return ''
        return tid

    prov_counts = Counter()
    prov_species = {pname: set() for pname in prov_names}
    unmatched = 0
    sample_locality_pairs = list(zip(samples, localities)) + [(None, text) for text in zloc]
    for sample, text in sample_locality_pairs:
        text = (text or '').strip()
        if not text:
            continue
        low = text.lower()
        hits = []
        for pname in prov_names:
            aliases = PROV_ALIASES.get(pname, [])
            for a in aliases:
                if a.lower() in low:
                    hits.append(pname)
                    break
        if not hits:
            unmatched += 1
        else:
            species_id = valid_species_id(sample.get('tax_id')) if isinstance(sample, dict) else ''
            for h in set(hits):
                prov_counts[h] += 1
                if species_id:
                    prov_species.setdefault(h, set()).add(species_id)

    provinces = []
    for pname in prov_names:
        provinces.append({
            'name': pname,
            'count': prov_counts.get(pname, 0),
            'species_count': len(prov_species.get(pname, ())),
        })
    provinces.sort(key=lambda x: (-x['count'], x['name']))

    contributor_top, contributor_total = build_contributor_overview(REPO, 10)

    overview = {
        'counts': {
            'literature': len(lit),
            'taxa': len(tax),
            'samples': len(samples),
            'zjxc_specimens': len(zjxc.get('specimens', [])),
            'localities_considered': len([x for x in localities if x and x.strip()]),
            'localities_unmatched': unmatched,
        },
        'families': families,
        'literature_by_decade': by_decade,
        'decade_series': decade_series,
        'contributors': contributor_top,
        'contributor_overview': {
            'basis': 'record provenance action counts (edit / create)',
            'limit': 10,
            'total_contributors': contributor_total,
        },
        'provinces': provinces,
        'localities_source': 'registered SMPid locality / China province fields (sample.json)',
    }
    out = os.path.join(REPO, 'dctm_overview.json')
    with open(out, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(overview, fh, ensure_ascii=False, indent=2)
    print('written', out)
    print('counts', overview['counts'])
    print('families', families)
    print('top provinces', provinces[:12])
    print('decades', by_decade[:5], '...', by_decade[-3:])
    print('contributors', contributor_top)


if __name__ == '__main__':
    main()
