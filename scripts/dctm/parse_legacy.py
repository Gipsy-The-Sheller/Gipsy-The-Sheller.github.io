#!/usr/bin/env python3
"""Parse legacy xoi.home.blog WordPress posts into structured records."""
import json
import re
import html
import os
from bs4 import BeautifulSoup

CACHE = r'C:/Users/ASUS/AppData/Local/Temp/xoi_parse_tmp.json'
WORK = r'E:/Codes/DCTM-work'
POSTS = os.path.join(WORK, 'cache', 'xoi_posts.json')

FAMILIES = {
    'Clausiliidae': ('烟管螺科', 'Clausiliidae'),
    'Camaenidae': ('坚螺科', 'Camaenidae'),
    'Enidae': ('艾纳螺科', 'Enidae'),
    'Cyclophoridae': ('环口螺科', 'Cyclophoridae'),
    'Bradybaenidae': ('巴蜗牛科', 'Bradybaenidae'),
    'Achatinidae': ('玛瑙螺科', 'Achatinidae'),
    'Streptaxidae': ('扭轴蜗牛科', 'Streptaxidae'),
    'Ariophantidae': ('拟阿勇蛞蝓科', 'Ariophantidae'),
    'Pupinidae': ('蛹螺科', 'Pupinidae'),
    'Succineidae': ('琥珀螺科', 'Succineidae'),
    'Helicidae': ('大蜗牛科', 'Helicidae'),
    'Oxychilidae': ('玻璃蜗牛科', 'Oxychilidae'),
}


def clean(text):
    text = html.unescape(text or '')
    text = text.replace('\xa0', ' ')
    text = re.sub(r'[ \t]+', ' ', text)
    text = re.sub(r'\n\s*\n+', '\n', text)
    return text.strip()


def extract_after_label(lines, labels, stop_labels):
    """Return text following a label line, stopping at next known label."""
    out = []
    for i, line in enumerate(lines):
        if any(line.startswith(lab) for lab in labels):
            rest = line
            for lab in labels:
                if rest.startswith(lab):
                    rest = rest[len(lab):]
                    break
            rest = rest.lstrip('：: ').strip()
            if rest:
                out.append(rest)
            for nxt in lines[i + 1:]:
                if any(nxt.startswith(s) for s in stop_labels):
                    break
                out.append(nxt)
            if out:
                break
    return '\n'.join(out).strip()


def parse_post(post):
    soup = BeautifulSoup(post['content'], 'html.parser')
    lines = [clean(x) for x in soup.get_text('\n').split('\n')]
    lines = [x for x in lines if x]
    text = '\n'.join(lines)

    # accepted name candidate: strong > em first
    accepted = None
    for strong in soup.find_all('strong'):
        em = strong.find('em')
        if not em:
            continue
        t = ' '.join(strong.get_text(' ', strip=True).split())
        m = re.match(r"^([A-Z][a-zA-Z'\-]+(?:\s*\([^)]+\))?\s+[a-z][a-zA-Z'\-]+(?:\s+[a-z][a-zA-Z'\-]+)?)", t)
        if m and 'Proceedings' not in t and 'Journal' not in t:
            accepted = m.group(1)
            break
    if not accepted:
        # scan lines after 属/Genus or in first 80 lines for binomial with authority
        cand_lines = []
        for i, line in enumerate(lines[:120]):
            m = re.match(r"^([A-Z][a-zA-Z'\-]+(?:\s*\([^)]+\))?\s+[a-z][a-zA-Z'\-]+(?:\s+[a-z][a-zA-Z'\-]+)?)(?:\s+[A-Z(]|$)", line)
            if m:
                name = m.group(1)
                if not any(bad in name for bad in ['Proceedings', 'Journal', 'Bulletin', 'Mémoires', 'Archiv', 'Revue', 'Heude,']):
                    cand_lines.append((i, name))
        if cand_lines:
            # prefer one after a line mentioning 属/GENUS
            pick = None
            for i, name in cand_lines:
                prev = '\n'.join(lines[max(0, i - 4):i])
                if '属' in prev or 'Genus' in prev or i < 30:
                    pick = name
                    break
            accepted = pick or cand_lines[0][1]

    # family
    family_latin = None
    family_zh = None
    for lat, (zh, _) in FAMILIES.items():
        if lat in text or zh in text:
            family_latin = lat
            family_zh = zh
            break

    # genus: from accepted name or line after 属：
    genus = None
    for line in lines:
        m = re.search(r'属[：:]\s*(?:.*?)([A-Z][a-z]+)', line)
        if m:
            genus = m.group(1)
            break
    if not genus and accepted:
        genus = accepted.split()[0]

    # chinese name from title
    title = clean(post['title'])
    zh_name = title

    stop = ['原始文献', '产地', '模式', '备注', '同物异名', '分类变更', '与近似', '其他信息',
            '图片', '来源', '另名', '亚种', '测量', '发表文献', '模式产地', '参考文献', '描述']
    description = extract_after_label(lines, ['描述：', '描述:'], stop)
    locality = extract_after_label(lines, ['产地：', '产地:', '模式产地:', '模式标本产地：', '模式标本产地:'], stop)
    type_locality = extract_after_label(lines, ['模式标本产地：', '模式标本产地:', '模式产地:'], stop)
    original_lit = extract_after_label(lines, ['原始文献：', '原始文献:'], stop)
    synonyms = extract_after_label(lines, ['同物异名：', '同物异名:'], stop)
    classification_change = extract_after_label(lines, ['分类变更：', '分类变更:'], stop)

    return {
        'post_id': post['ID'],
        'title': title,
        'url': post.get('URL'),
        'date': post.get('date'),
        'categories': list(post.get('categories', {}).values()),
        'accepted_name': accepted,
        'chinese_name': zh_name,
        'family_latin': family_latin,
        'family_zh': family_zh,
        'genus': genus,
        'description': description,
        'locality': locality,
        'type_locality': type_locality,
        'original_literature': original_lit,
        'synonyms_text': synonyms,
        'classification_change': classification_change,
        'text': text,
    }


def main():
    posts = json.load(open(POSTS, encoding='utf-8'))
    parsed = []
    for p in posts:
        if p['title'].strip() in ('管理员须知',):
            continue
        parsed.append(parse_post(p))
    out = os.path.join(WORK, 'cache', 'xoi_parsed.json')
    json.dump(parsed, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    have_name = sum(1 for x in parsed if x['accepted_name'])
    have_fam = sum(1 for x in parsed if x['family_latin'])
    print('parsed', len(parsed), 'accepted name', have_name, 'family', have_fam)
    from collections import Counter
    print('families', Counter(x['family_latin'] for x in parsed).most_common(12))
    missing = [x['title'] for x in parsed if not x['accepted_name']]
    print('missing accepted name', len(missing), missing[:30])


if __name__ == '__main__':
    main()
