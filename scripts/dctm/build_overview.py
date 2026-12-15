#!/usr/bin/env python3
"""Build dctm_overview.json for DCTM overview charts and China heatmap."""
import os
import re
import json
from collections import Counter

WORK = r'E:/Codes/DCTM-work'
REPO = r'E:/Codes/Gipsy-The-Sheller.github.io'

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

    # literature by decade
    dec = Counter()
    for l in lit:
        y = l.get('year_int') or parse_year(l.get('year'))
        if y:
            dec[(y // 10) * 10] += 1
    by_decade = [{'decade': str(d), 'count': dec[d]} for d in sorted(dec)]

    fam = Counter(t.get('family') or '其他/高级分类' for t in tax)
    families = []
    names = {'Clausiliidae': '烟管螺科', 'Camaenidae': '坚螺科', 'Enidae': '艾纳螺科'}
    for key in ['Clausiliidae', 'Camaenidae', 'Enidae']:
        families.append({'family': key, 'label_zh': names[key], 'count': fam.get(key, 0)})
    other = len(tax) - sum(x['count'] for x in families)
    if other:
        families.append({'family': 'Other', 'label_zh': '其他 / 高级分类', 'count': other})

    # localities -> province heatmap
    # Only use locality text from registered SMPid records (sample.json).
    def sample_locality(item):
        for key in ('locality', 'location', 'loc', 'site'):
            value = item.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
        return ''

    localities = [sample_locality(item) for item in samples]
    zloc = []

    prov_counts = Counter()
    unmatched = 0
    for text in localities + zloc:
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
            for h in set(hits):
                prov_counts[h] += 1

    provinces = []
    for pname in prov_names:
        provinces.append({'name': pname, 'count': prov_counts.get(pname, 0)})
    provinces.sort(key=lambda x: (-x['count'], x['name']))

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
        'provinces': provinces,
        'localities_source': 'registered SMPid locality fields (sample.json)',
    }
    out = os.path.join(REPO, 'dctm_overview.json')
    json.dump(overview, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print('written', out)
    print('counts', overview['counts'])
    print('families', families)
    print('top provinces', provinces[:12])
    print('decades', by_decade[:5], '...', by_decade[-3:])


if __name__ == '__main__':
    main()
