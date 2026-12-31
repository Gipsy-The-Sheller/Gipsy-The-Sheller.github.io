#!/usr/bin/env python3
"""
统一服务器，同时提供前端静态文件和后端API服务
"""

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from functools import wraps
from datetime import datetime, timedelta
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import uuid

# 创建Flask应用
app = Flask(__name__)
CORS(app)  # 允许跨域请求

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# 数据文件路径
LITERATURE_FILE = os.path.join(BASE_DIR, 'literature.json')
TAXONOMY_FILE = os.path.join(BASE_DIR, 'taxonomy.json')
SAMPLE_FILE = os.path.join(BASE_DIR, 'sample.json')
TAXONOMISTS_FILE = os.path.join(BASE_DIR, 'taxonomists.json')
INSTITUTIONS_FILE = os.path.join(BASE_DIR, 'institutions.json')
ORTHOLOG_FILE = os.path.join(BASE_DIR, 'orthologs.json')
MOLECULAR_FILE = os.path.join(BASE_DIR, 'molecular_resources.json')


ZJXC_FILE = os.path.join(BASE_DIR, 'zjxc.json')
ZJXC_LOCK = threading.Lock()
DCTM_ADMIN_LOCK = threading.Lock()
DCTM_MERGE_LOCK = threading.Lock()


def load_json_data(file_path):
    """加载JSON数据文件"""
    if os.path.exists(file_path):
        with open(file_path, 'r', encoding='utf-8') as f:
            return json.load(f)
    return []


def save_json_data(file_path, data):
    """保存数据到JSON文件"""
    with open(file_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)



def load_zjxc_data():
    if os.path.exists(ZJXC_FILE):
        with open(ZJXC_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {
        'meta': {
            'schema': 1,
            'next_number': 1,
            'key': None,
            'verifier': None,
        },
        'specimens': [],
    }


def save_zjxc_data(data):
    tmp = ZJXC_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')
    os.replace(tmp, ZJXC_FILE)


def normalize_name(name):
    return ' '.join((name or '').strip().lower().split())


def build_taxonomy_index(taxa=None):
    if taxa is None:
        taxa = load_json_data(TAXONOMY_FILE)
    by_id = {}
    by_name = {}
    for tax in taxa:
        if not isinstance(tax, dict):
            continue
        tid = tax.get('id')
        if tid:
            by_id[tid] = tax
        key = normalize_name(tax.get('name'))
        if key:
            by_name[key] = tax
    return by_id, by_name


def taxonomy_brief(tax):
    if not tax:
        return None
    return {
        'id': tax.get('id'),
        'name': tax.get('name'),
        'chinese_name': tax.get('chinese_name'),
        'level': tax.get('level'),
        'type': tax.get('type'),
        'lit_id': tax.get('lit_id'),
    }


def resolve_taxon_for_specimen(spec, by_id, by_name):
    tax_id = spec.get('tax_id')
    if tax_id and tax_id in by_id:
        return by_id[tax_id]
    return by_name.get(normalize_name(spec.get('species')))


def enrich_specimen(spec, by_id, by_name):
    out = dict(spec)
    if not isinstance(out.get('molecular_resources'), list):
        out['molecular_resources'] = []
    if 'biosample' not in out:
        out['biosample'] = ''
    if 'bioproject' not in out:
        out['bioproject'] = ''
    tax = resolve_taxon_for_specimen(spec, by_id, by_name)
    out['taxonomy'] = taxonomy_brief(tax)
    out['tax_id'] = tax.get('id') if tax else spec.get('tax_id')
    number = spec.get('number')
    out['label'] = 'ZJXC%s' % number if number is not None else spec.get('id')
    return out


def is_local_request():
    return request.remote_addr in ('127.0.0.1', '::1', '::ffff:127.0.0.1')


def local_only(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not is_local_request():
            return jsonify({'error': 'Admin API is only available from localhost'}), 403
        return fn(*args, **kwargs)
    return wrapper


def public_zjxc_payload(data, taxa=None):
    by_id, by_name = build_taxonomy_index(taxa)
    meta = data.get('meta', {})
    return {
        'meta': {
            'schema': meta.get('schema', 1),
            'key': meta.get('key'),
            'verifier': meta.get('verifier'),
        },
        'specimens': [enrich_specimen(s, by_id, by_name) for s in data.get('specimens', [])],
    }


# API路由
@app.route('/api/literature', methods=['GET'])
def get_literature():
    """获取所有文献数据"""
    literature_data = load_json_data(LITERATURE_FILE)
    
    # 处理搜索查询参数
    search_term = request.args.get('search', '').lower()
    if search_term:
        literature_data = [
            item for item in literature_data
            if search_term in item.get('id', '').lower() or
               search_term in item.get('title', '').lower() or
               search_term in item.get('authors', '').lower() or
               search_term in item.get('journal', '').lower() or
               search_term in item.get('year', '').lower() or
               search_term in item.get('doi', '').lower() or
               search_term in item.get('abstract', '').lower()
        ]
    
    return jsonify(literature_data)


@app.route('/api/literature', methods=['POST'])
def add_literature():
    """添加新的文献"""
    data = request.get_json()
    
    # 如果没有提供ID，则生成一个新的UUID
    if not data.get('id'):
        data['id'] = f"LIT-{str(uuid.uuid4())}"
    
    # 验证必需字段
    if not data.get('title'):
        return jsonify({'error': '标题不能为空'}), 400
    
    literature_data = load_json_data(LITERATURE_FILE)
    
    # 检查是否已存在相同ID的文献
    for i, lit in enumerate(literature_data):
        if lit.get('id') == data.get('id'):
            literature_data[i] = data
            break
    else:
        literature_data.append(data)
    
    save_json_data(LITERATURE_FILE, literature_data)
    return jsonify(data), 201


@app.route('/api/taxonomy', methods=['GET'])
def get_taxonomy():
    """获取所有分类数据（附带 ZJXC 标本双向关联信息）"""
    taxonomy_data = load_json_data(TAXONOMY_FILE)

    # 处理搜索查询参数
    search_term = request.args.get('search', '').lower()
    if search_term:
        taxonomy_data = [
            item for item in taxonomy_data
            if search_term in item.get('id', '').lower() or
               search_term in item.get('name', '').lower() or
               search_term in item.get('level', '').lower() or
               search_term in item.get('type', '').lower() or
               search_term in item.get('lit_id', '').lower() or
               search_term in item.get('description', '').lower()
        ]

    zjxc = load_zjxc_data()
    by_id, by_name = build_taxonomy_index(load_json_data(TAXONOMY_FILE))
    linked = {}
    for spec in zjxc.get('specimens', []):
        tax = resolve_taxon_for_specimen(spec, by_id, by_name)
        if tax:
            linked.setdefault(tax.get('id'), []).append(spec)

    result = []
    for tax in taxonomy_data:
        out = dict(tax)
        specs = linked.get(tax.get('id'), [])
        out['specimen_ids'] = [s.get('id') for s in specs]
        out['specimen_numbers'] = [s.get('number') for s in specs if s.get('number') is not None]
        out['specimen_labels'] = ['ZJXC%s' % s.get('number') for s in specs if s.get('number') is not None]
        result.append(out)
    return jsonify(result)


@app.route('/api/taxonomy', methods=['POST'])
def add_taxonomy():
    """添加新的分类"""
    data = request.get_json()
    if isinstance(data, dict):
        data.pop('source_uses', None)

    # 如果没有提供ID，则生成一个新的UUID
    if not data.get('id'):
        data['id'] = f"TAX-{str(uuid.uuid4())}"
    
    # 验证必需字段
    if not data.get('name'):
        return jsonify({'error': '分类名称不能为空'}), 400
    
    taxonomy_data = load_json_data(TAXONOMY_FILE)
    
    # 检查是否已存在相同ID的分类
    for i, tax in enumerate(taxonomy_data):
        if tax.get('id') == data.get('id'):
            taxonomy_data[i] = data
            break
    else:
        taxonomy_data.append(data)
    
    save_json_data(TAXONOMY_FILE, taxonomy_data)
    return jsonify(data), 201


@app.route('/api/samples', methods=['GET'])
def get_samples():
    """获取所有样本数据"""
    sample_data = load_json_data(SAMPLE_FILE)
    
    # 处理搜索查询参数
    search_term = request.args.get('search', '').lower()
    if search_term:
        sample_data = [
            item for item in sample_data
            if search_term in item.get('id', '').lower() or
               search_term in item.get('tax_id', '').lower() or
               search_term in item.get('collector', '').lower() or
               search_term in str(item.get('latitude', '')).lower() or
               search_term in str(item.get('longitude', '')).lower() or
               search_term in str(item.get('altitude', '')).lower() or
               search_term in str(item.get('bioproject') or '').lower() or
               search_term in str(item.get('biosample') or '').lower() or
               search_term in item.get('description', '').lower()
        ]
    
    return jsonify(sample_data)


@app.route('/api/samples', methods=['POST'])
def add_sample():
    """添加新的样本"""
    data = request.get_json()
    
    # 如果没有提供ID，则生成一个新的UUID
    if not data.get('id'):
        data['id'] = f"SMP-{str(uuid.uuid4())}"
    
    # 验证必需字段
    if not data.get('tax_id'):
        return jsonify({'error': '分类ID不能为空'}), 400
    
    sample_data = load_json_data(SAMPLE_FILE)
    
    # 检查是否已存在相同ID的样本
    for i, sample in enumerate(sample_data):
        if sample.get('id') == data.get('id'):
            sample_data[i] = data
            break
    else:
        sample_data.append(data)
    
    save_json_data(SAMPLE_FILE, sample_data)
    return jsonify(data), 201


@app.route('/api/generate-id/<item_type>', methods=['GET'])
def generate_id(item_type):
    """生成指定类型的UUID"""
    if item_type == 'literature':
        return jsonify({'id': f"LIT-{str(uuid.uuid4())}"})
    elif item_type == 'taxonomy':
        return jsonify({'id': f"TAX-{str(uuid.uuid4())}"})
    elif item_type == 'sample':
        return jsonify({'id': f"SMP-{str(uuid.uuid4())}"})
    else:
        return jsonify({'error': '不支持的项目类型'}), 400


@app.route('/api/stats', methods=['GET'])
def get_stats():
    """获取统计数据"""
    literature_count = len(load_json_data(LITERATURE_FILE))
    taxonomy_count = len(load_json_data(TAXONOMY_FILE))
    sample_count = len(load_json_data(SAMPLE_FILE))
    
    return jsonify({
        'literature_count': literature_count,
        'taxonomy_count': taxonomy_count,
        'sample_count': sample_count
    })


# ZJXC 标本管理 API
@app.route('/api/zjxc/status', methods=['GET'])
def zjxc_status():
    """返回 ZJXC 数据状态及当前请求是否来自本机"""
    data = load_zjxc_data()
    return jsonify({
        'local_admin': is_local_request(),
        'count': len(data.get('specimens', [])),
        'next_number': data.get('meta', {}).get('next_number'),
    })


@app.route('/api/zjxc/specimens', methods=['GET'])
def get_zjxc_specimens():
    """公开获取 ZJXC 标本列表（locality 仅返回密文）"""
    data = load_zjxc_data()
    return jsonify(public_zjxc_payload(data))


@app.route('/api/zjxc/admin/specimens', methods=['GET'])
@local_only
def get_zjxc_admin_specimens():
    """本机管理后台获取标本列表和 taxonomy 选项"""
    data = load_zjxc_data()
    payload = public_zjxc_payload(data)
    payload['meta']['next_number'] = data.get('meta', {}).get('next_number')
    payload['taxonomy'] = load_json_data(TAXONOMY_FILE)
    payload['orthologs'] = load_json_data(ORTHOLOG_FILE)
    return jsonify(payload)


@app.route('/api/zjxc/specimens', methods=['POST'])
@local_only
def add_zjxc_specimen():
    """本机管理后台注册新标本：自动分配静态编号 + 时间戳内部 ID"""
    data = request.get_json(silent=True) or {}
    species = (data.get('species') or '').strip()
    tax_id_input = data.get('tax_id') or None

    locality = data.get('locality')
    if locality is not None:
        if not isinstance(locality, dict) or not locality.get('iv') or not locality.get('ct'):
            return jsonify({'error': 'locality must be an encrypted payload {iv, ct}'}), 400
        locality = {
            'v': 1,
            'iv': str(locality.get('iv')),
            'ct': str(locality.get('ct')),
        }

    collector = data.get('collector')
    if collector is not None:
        if not isinstance(collector, dict) or not collector.get('iv') or not collector.get('ct'):
            return jsonify({'error': 'collector must be an encrypted payload {iv, ct}'}), 400
        collector = {
            'v': 1,
            'iv': str(collector.get('iv')),
            'ct': str(collector.get('ct')),
        }

    taxa = load_json_data(TAXONOMY_FILE)
    by_id, by_name = build_taxonomy_index(taxa)
    tax = None
    tax_id = tax_id_input
    if tax_id:
        if tax_id not in by_id:
            return jsonify({'error': 'unknown tax_id'}), 400
        tax = by_id[tax_id]
        if not species:
            species = tax.get('name') or ''
    else:
        if not species:
            return jsonify({'error': 'species or tax_id is required'}), 400
        tax = by_name.get(normalize_name(species))
        if tax:
            tax_id = tax.get('id')
    if not species:
        return jsonify({'error': 'species is required'}), 400
    species_zh = (data.get('species_zh') or '').strip()
    if not species_zh and tax:
        species_zh = tax.get('chinese_name') or ''

    with ZJXC_LOCK:
        zjxc = load_zjxc_data()
        meta = zjxc.setdefault('meta', {})
        specimens = zjxc.setdefault('specimens', [])

        numbers = [s.get('number') for s in specimens if isinstance(s.get('number'), int)]
        next_number = meta.get('next_number')
        if not isinstance(next_number, int):
            next_number = (max(numbers) + 1) if numbers else 1
        existing_numbers = set(numbers)
        while next_number in existing_numbers:
            next_number += 1
        number = next_number
        meta['next_number'] = number + 1

        now = datetime.now().astimezone()
        stamp_dt = now
        existing_ids = {s.get('id') for s in specimens}
        while True:
            stamp = stamp_dt.strftime('%Y%m%d-%H%M%S')
            new_id = 'ZJXC-%s' % stamp
            if new_id not in existing_ids:
                break
            stamp_dt = stamp_dt + timedelta(seconds=1)

        spec = {
            'id': new_id,
            'number': number,
            'species': species,
            'species_zh': species_zh or None,
            'tax_id': tax_id,
            'biosample': (data.get('biosample') or '').strip() or None,
            'bioproject': (data.get('bioproject') or '').strip() or None,
            'locality': locality,
            'time': (data.get('time') or '').strip() or None,
            'collector': collector,
            'notes': (data.get('notes') or '').strip() or None,
            'created_at': now.isoformat(timespec='seconds'),
            'updated_at': now.isoformat(timespec='seconds'),
        }
        specimens.append(spec)
        save_zjxc_data(zjxc)

    return jsonify(enrich_specimen(spec, by_id, by_name)), 201


@app.route('/api/zjxc/specimens/<path:specimen_id>/accessions', methods=['POST'])
@local_only
def update_zjxc_accessions(specimen_id):
    """本机管理后台更新 ZJXC 标本 BioSample / BioProject"""
    data = request.get_json(silent=True) or {}
    if 'biosample' not in data and 'bioproject' not in data:
        return jsonify({'error': 'biosample or bioproject is required'}), 400
    with ZJXC_LOCK:
        zjxc = load_zjxc_data()
        specimens = zjxc.get('specimens', [])
        spec = next((s for s in specimens if s.get('id') == specimen_id), None)
        if spec is None:
            return jsonify({'error': 'unknown specimen id'}), 404
        if 'biosample' in data:
            spec['biosample'] = str(data.get('biosample') or '').strip() or None
        if 'bioproject' in data:
            spec['bioproject'] = str(data.get('bioproject') or '').strip() or None
        spec['updated_at'] = datetime.now().astimezone().isoformat(timespec='seconds')
        save_zjxc_data(zjxc)
    by_id, by_name = build_taxonomy_index(load_json_data(TAXONOMY_FILE))
    return jsonify(enrich_specimen(spec, by_id, by_name))


def infer_molecular_database(database, accession, mol_type):
    if (database or '').strip():
        return database.strip()
    acc = str(accession or '')
    if acc.startswith('GCF_'):
        return 'RefSeq'
    if acc.startswith('GCA_'):
        return 'GenBank'
    if mol_type == 'sra':
        return 'SRA'
    return 'INSDC'


def next_zjxc_molecular_id(zjxc):
    max_num = 0
    for spec in zjxc.get('specimens', []):
        mols = spec.get('molecular_resources')
        if not isinstance(mols, list):
            continue
        for mol in mols:
            if not isinstance(mol, dict):
                continue
            match = re.match(r'^ZMOL-(\d+)$', str(mol.get('id') or ''))
            if match:
                max_num = max(max_num, int(match.group(1)))
    return 'ZMOL-%04d' % (max_num + 1)


@app.route('/api/zjxc/specimens/<path:specimen_id>/molecular', methods=['POST'])
@local_only
def add_zjxc_molecular(specimen_id):
    """本机管理后台为 ZJXC 标本添加分子资源记录"""
    data = request.get_json(silent=True) or {}
    mol_type = str(data.get('type') or '').strip()
    if mol_type not in ('dna_barcode', 'genome_assembly', 'sra'):
        return jsonify({'error': 'type must be dna_barcode, genome_assembly or sra'}), 400
    accession = str(data.get('accession') or '').strip()
    if not accession:
        return jsonify({'error': 'accession is required'}), 400
    features = data.get('features') or []
    if not isinstance(features, list):
        return jsonify({'error': 'features must be a list'}), 400
    tags = data.get('tags') or []
    if not isinstance(tags, list):
        return jsonify({'error': 'tags must be a list'}), 400
    database = infer_molecular_database(data.get('database'), accession, mol_type)
    now = datetime.now().astimezone().isoformat(timespec='seconds')

    with ZJXC_LOCK:
        zjxc = load_zjxc_data()
        specimens = zjxc.get('specimens', [])
        spec = next((s for s in specimens if s.get('id') == specimen_id), None)
        if spec is None:
            return jsonify({'error': 'unknown specimen id'}), 404
        mols = spec.get('molecular_resources')
        if not isinstance(mols, list):
            mols = []
        record = {
            'id': next_zjxc_molecular_id(zjxc),
            'type': mol_type,
            'database': database,
            'accession': accession,
            'title': str(data.get('title') or '').strip(),
            'features': features,
            'tags': tags,
            'notes': str(data.get('notes') or '').strip(),
            'created_at': now,
            'updated_at': now,
        }
        mols.append(record)
        spec['molecular_resources'] = mols
        spec['updated_at'] = now
        save_zjxc_data(zjxc)
    return jsonify(record), 201


@app.route('/api/zjxc/specimens/<path:specimen_id>/molecular/<path:mol_id>', methods=['DELETE'])
@local_only
def delete_zjxc_molecular(specimen_id, mol_id):
    """本机管理后台删除 ZJXC 标本的分子资源记录"""
    with ZJXC_LOCK:
        zjxc = load_zjxc_data()
        specimens = zjxc.get('specimens', [])
        spec = next((s for s in specimens if s.get('id') == specimen_id), None)
        if spec is None:
            return jsonify({'error': 'unknown specimen id'}), 404
        mols = spec.get('molecular_resources')
        if not isinstance(mols, list):
            mols = []
        idx = next((i for i, m in enumerate(mols) if isinstance(m, dict) and m.get('id') == mol_id), None)
        if idx is None:
            return jsonify({'error': 'unknown molecular resource id'}), 404
        removed = mols.pop(idx)
        spec['molecular_resources'] = mols
        spec['updated_at'] = datetime.now().astimezone().isoformat(timespec='seconds')
        save_zjxc_data(zjxc)
    return jsonify({'deleted': mol_id, 'record': removed})


# DCTM 数据管理 API（仅本机）
DCTM_ADMIN_ENTITIES = {
    'literature': LITERATURE_FILE,
    'taxonomy': TAXONOMY_FILE,
    'samples': SAMPLE_FILE,
    'taxonomists': TAXONOMISTS_FILE,
    'institutions': INSTITUTIONS_FILE,
    'molecular': MOLECULAR_FILE,
    'orthologs': ORTHOLOG_FILE,
}


def atomic_save_json(file_path, data):
    tmp = file_path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')
    os.replace(tmp, file_path)


def load_dctm_admin_entity(entity):
    file_path = DCTM_ADMIN_ENTITIES[entity]
    if not os.path.exists(file_path):
        return []
    with open(file_path, 'r', encoding='utf-8') as f:
        data = json.load(f)
    if entity == 'molecular' and isinstance(data, dict):
        data = data.get('resources', [])
    return data if isinstance(data, list) else []


def next_dctm_id(records, prefix):
    max_num = 0
    for record in records:
        if not isinstance(record, dict):
            continue
        match = re.match(r'^%s(\d+)$' % re.escape(prefix), str(record.get('id') or ''))
        if match:
            max_num = max(max_num, int(match.group(1)))
    return '%s%04d' % (prefix, max_num + 1)


@app.route('/api/dctm/status', methods=['GET'])
def dctm_status():
    counts = {}
    for entity in DCTM_ADMIN_ENTITIES:
        try:
            counts[entity] = len(load_dctm_admin_entity(entity))
        except Exception:
            counts[entity] = 0
    return jsonify({
        'local_admin': is_local_request(),
        'counts': counts,
    })


@app.route('/api/dctm/admin/<entity>', methods=['GET'])
@local_only
def dctm_admin_list(entity):
    if entity not in DCTM_ADMIN_ENTITIES:
        return jsonify({'error': 'unknown entity'}), 404
    return jsonify(load_dctm_admin_entity(entity))


@app.route('/api/dctm/admin/<entity>', methods=['POST'])
@local_only
def dctm_admin_save(entity):
    if entity not in DCTM_ADMIN_ENTITIES:
        return jsonify({'error': 'unknown entity'}), 404
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'JSON object required'}), 400
    record = dict(data)
    record_id = str(record.get('id') or '').strip()

    with DCTM_ADMIN_LOCK:
        records = load_dctm_admin_entity(entity)
        if not record_id:
            if entity == 'literature':
                record_id = 'LIT-%s' % uuid.uuid4()
            elif entity == 'taxonomy':
                record_id = 'TAX-%s' % uuid.uuid4()
            elif entity == 'samples':
                record_id = 'SMP-%s' % uuid.uuid4()
            elif entity == 'taxonomists':
                record_id = 'AUTH-%s' % uuid.uuid4()
            elif entity == 'institutions':
                record_id = 'INST-%s' % uuid.uuid4()
            elif entity == 'molecular':
                record_id = 'MOL-%s' % uuid.uuid4()
            elif entity == 'orthologs':
                record_id = next_dctm_id(records, 'GENE-')
            record['id'] = record_id

        if entity == 'literature':
            if not str(record.get('title') or '').strip():
                return jsonify({'error': 'title is required'}), 400
        elif entity == 'taxonomy':
            record.pop('source_uses', None)
            tax_type = str(record.get('type') or '').strip()
            allowed_types = ('new taxon', 'new combination', 'new status', 'new nomen', 'new synonym', 'type species designation', 'common record', 're-description')
            if tax_type not in allowed_types:
                return jsonify({'error': 'type must be new taxon, new combination, new status, new nomen, new synonym, type species designation, common record or re-description'}), 400
            is_synonym = tax_type == 'new synonym'
            is_designation = tax_type == 'type species designation'
            is_genus_new_taxon = tax_type == 'new taxon' and str(record.get('level') or '').strip().lower() == 'genus'
            if not is_synonym and not is_designation and tax_type not in ('common record', 're-description') and not str(record.get('name') or '').strip():
                return jsonify({'error': 'name is required'}), 400
            if not is_synonym and not is_designation and tax_type not in ('common record', 're-description') and str(record.get('level') or '').strip() not in (
                'Species', 'Subspecies', 'Variety', 'Genus', 'Subgenus', 'Tribe',
                'Subfamily', 'Family', 'Superfamily', 'Order', 'Subclass'
            ):
                return jsonify({'error': 'level must be one of the allowed taxonomy levels'}), 400
            taxonomy_map = {str(x.get('id')): x for x in records if isinstance(x, dict) and x.get('id')}
            self_id = str(record.get('id') or '')
            parent_id = str(record.get('parent_tax_id') or '').strip()
            inherited_id = str(record.get('inherited_tax_id') or '').strip()
            valid_tax_id = str(record.get('valid_tax_id') or '').strip()
            type_species_id = str(record.get('type_species_id') or '').strip()
            forbidden_types = ('common record', 're-description', 'new synonym', 'type species designation')
            def is_type_species_level(level):
                return str(level or '').strip().lower() in ('species', 'subspecies')
            def type_species_id_error(sp_id):
                if not sp_id:
                    return 'type_species_id is required'
                if sp_id == self_id:
                    return 'type species TAXid cannot be the record itself'
                sp = taxonomy_map.get(sp_id)
                if not isinstance(sp, dict):
                    return 'type species TAXid must be an existing TAXid'
                if str(sp.get('type') or '').strip() in forbidden_types:
                    return 'type species cannot be a common record, re-description, new synonym or an action record'
                if not is_type_species_level(sp.get('level')):
                    return 'type species must be Species or Subspecies'
                return None
            def synonym_levels_compatible(a, b):
                la = str(a or '').strip().lower()
                lb = str(b or '').strip().lower()
                if not la or not lb or la == lb:
                    return True
                return (la == 'species' and lb == 'subspecies') or (la == 'subspecies' and lb == 'species')
            if tax_type in ('new combination', 'new status', 'new nomen', 'common record', 're-description') and not inherited_id:
                return jsonify({'error': 'type %s requires an inherited_tax_id' % tax_type}), 400
            if is_designation:
                for k in ('name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id', 'valid_aphia_id',
                          'status', 'parent_tax_id', 'zoobank', 'molluscabase_url', 'valid_tax_id', 'verbatim_old_name'):
                    record.pop(k, None)
                record['level'] = 'Genus'
                record.pop('type_species_mode', None)
                if not inherited_id or inherited_id == self_id or inherited_id not in taxonomy_map:
                    return jsonify({'error': 'type species designation requires an existing inherited genus TAXid'}), 400
                host = taxonomy_map.get(inherited_id) or {}
                if str(host.get('level') or '').strip().lower() != 'genus':
                    return jsonify({'error': 'inherited TAXid level must be Genus'}), 400
                if str(host.get('type') or '').strip() not in ('new taxon', 'new status', 'new nomen'):
                    return jsonify({'error': 'type species designation can only inherit a genus-level new taxon, new status or new nomen TAXid'}), 400
                sp_err = type_species_id_error(type_species_id)
                if sp_err:
                    return jsonify({'error': sp_err}), 400
                if not str(record.get('lit_id') or '').strip():
                    return jsonify({'error': 'type species designation requires a literature LITid'}), 400
            if is_synonym:
                for k in ('name', 'chinese_name', 'level', 'authority', 'rank', 'aphia_id', 'valid_aphia_id',
                          'status', 'parent_tax_id', 'zoobank', 'molluscabase_url'):
                    record.pop(k, None)
                if not valid_tax_id:
                    return jsonify({'error': 'new synonym requires a designated new taxon TAXid (valid_tax_id)'}), 400
                new_target = taxonomy_map.get(valid_tax_id) or {}
                if not new_target or valid_tax_id == self_id:
                    return jsonify({'error': 'valid_tax_id must be an existing TAXid and cannot be itself'}), 400
                if str(new_target.get('type') or '').strip() in forbidden_types:
                    return jsonify({'error': 'valid_tax_id cannot reference common record, re-description, new synonym or action record'}), 400
                if not str(record.get('lit_id') or '').strip():
                    return jsonify({'error': 'new synonym requires a literature LITid'}), 400
                if inherited_id:
                    old_target = taxonomy_map.get(inherited_id) or {}
                    if not old_target or inherited_id == self_id or inherited_id == valid_tax_id:
                        return jsonify({'error': 'inherited_tax_id must be an existing old-name TAXid different from self and valid_tax_id'}), 400
                    if str(old_target.get('type') or '').strip() in forbidden_types:
                        return jsonify({'error': 'old-name TAXid cannot reference common record, re-description, new synonym or action record'}), 400
                    if not synonym_levels_compatible(old_target.get('level'), new_target.get('level')):
                        return jsonify({'error': 'old and new names must have the same level (Species and Subspecies may synonymize each other)'}), 400
                    old_valid = str(old_target.get('valid_tax_id') or '').strip()
                    if old_valid and old_valid != inherited_id and old_valid != valid_tax_id:
                        return jsonify({'error': 'old-name TAXid valid_tax_id conflicts with valid_tax_id'}), 400
            elif inherited_id and not is_designation:
                if inherited_id == self_id or inherited_id not in taxonomy_map:
                    return jsonify({'error': 'inherited_tax_id must be an existing TAXid selected from suggestions'}), 400
                target = taxonomy_map.get(inherited_id) or {}
                if str(target.get('type') or '').strip() not in ('new taxon', 'new combination', 'new status', 'new nomen'):
                    return jsonify({'error': 'inherited_tax_id must reference new taxon, new combination, new status or new nomen (common record / re-description cannot be inherited)'}), 400
            if is_designation:
                record.pop('type_species_mode', None)
            elif is_genus_new_taxon:
                mode_val = str(record.get('type_species_mode') or '').strip()
                if mode_val not in ('monotypy', 'original_designation', 'tautonymy'):
                    return jsonify({'error': 'genus-level new taxon requires type_species_mode monotypy, original_designation or tautonymy'}), 400
                sp_err = type_species_id_error(type_species_id)
                if sp_err:
                    return jsonify({'error': sp_err}), 400
            else:
                record.pop('type_species_mode', None)
                record.pop('type_species_id', None)
            if not is_synonym and not is_designation:
                existing_rec = next((item for item in records if isinstance(item, dict) and item.get('id') == self_id), None)
                if existing_rec is not None and 'valid_tax_id' in existing_rec:
                    record['valid_tax_id'] = existing_rec.get('valid_tax_id')
                else:
                    record.pop('valid_tax_id', None)
                if existing_rec is not None and 'status' in existing_rec:
                    record['status'] = existing_rec.get('status')
                else:
                    record.pop('status', None)
                valid_tax_id = str(record.get('valid_tax_id') or '').strip()
            if not is_synonym and not is_designation and valid_tax_id:
                if valid_tax_id != self_id and valid_tax_id not in taxonomy_map:
                    return jsonify({'error': 'valid_tax_id must be an existing TAXid'}), 400
            if tax_type == 'common record':
                record.pop('name', None)
            elif tax_type == 're-description':
                record.pop('name', None)
                record.pop('level', None)
            if not is_synonym and not is_designation and parent_id:
                if parent_id == self_id or parent_id not in taxonomy_map:
                    return jsonify({'error': 'parent_tax_id must be an existing TAXid selected from suggestions'}), 400
            lit_id = str(record.get('lit_id') or '').strip()
            if tax_type == 're-description' and not lit_id:
                return jsonify({'error': 're-description requires a literature LITid'}), 400
            if lit_id:
                literature_ids = {
                    str(x.get('id')) for x in load_dctm_admin_entity('literature')
                    if isinstance(x, dict) and x.get('id')
                }
                if lit_id not in literature_ids:
                    return jsonify({'error': 'lit_id must be an existing LITid selected from suggestions'}), 400
        elif entity == 'samples':
            if not str(record.get('tax_id') or '').strip():
                return jsonify({'error': 'tax_id is required'}), 400
            sample_tax_id = str(record.get('tax_id') or '').strip()
            sample_tax_map = {str(x.get('id')): x for x in load_dctm_admin_entity('taxonomy') if isinstance(x, dict) and x.get('id')}
            sample_tax = sample_tax_map.get(sample_tax_id) or {}
            if str(sample_tax.get('type') or '').strip() in ('new synonym', 'type species designation'):
                return jsonify({'error': 'tax_id cannot reference a new synonym or action record'}), 400
            type_status = str(record.get('type_status') or '').strip()
            if type_status and type_status not in ('holotype', 'paratype', 'non_type', 'lectotype'):
                return jsonify({'error': 'type_status must be holotype, paratype, non_type or lectotype'}), 400
        elif entity == 'taxonomists':
            if not str(record.get('name') or '').strip():
                return jsonify({'error': 'name is required'}), 400
            if 'aliases' in record and not isinstance(record['aliases'], list):
                return jsonify({'error': 'aliases must be a list'}), 400
        elif entity == 'institutions':
            if not re.match(r'^INST-', str(record.get('id') or '')):
                return jsonify({'error': 'institution id must be a standard INST- identifier'}), 400
            if not str(record.get('abbreviation') or '').strip():
                return jsonify({'error': 'primary abbreviation is required'}), 400
            if not str(record.get('name') or '').strip():
                return jsonify({'error': 'name is required'}), 400
            if str(record.get('kind') or 'institution') not in ('institution', 'personal'):
                return jsonify({'error': 'kind must be institution or personal'}), 400
            if 'aliases' in record and not isinstance(record['aliases'], list):
                return jsonify({'error': 'aliases must be a list'}), 400
        elif entity == 'molecular':
            if str(record.get('type') or '') not in ('dna_barcode', 'genome_assembly', 'sra', 'bioproject', 'biosample'):
                return jsonify({'error': 'type must be dna_barcode, genome_assembly, sra, bioproject or biosample'}), 400
            if not str(record.get('accession') or '').strip():
                return jsonify({'error': 'accession is required'}), 400
            record.pop('tax_id', None)
            if 'features' in record and not isinstance(record['features'], list):
                return jsonify({'error': 'features must be a list'}), 400
            if 'tags' in record and not isinstance(record['tags'], list):
                return jsonify({'error': 'tags must be a list'}), 400
            if 'smp_ids' in record and not isinstance(record['smp_ids'], list):
                return jsonify({'error': 'smp_ids must be a list'}), 400
        elif entity == 'orthologs':
            if not str(record.get('abbreviation') or '').strip() or not str(record.get('full_name') or '').strip():
                return jsonify({'error': 'abbreviation and full_name are required'}), 400
            if 'genetic_compartments' in record and not isinstance(record['genetic_compartments'], list):
                return jsonify({'error': 'genetic_compartments must be a list'}), 400

        existing_idx = None
        for idx, item in enumerate(records):
            if isinstance(item, dict) and item.get('id') == record['id']:
                existing_idx = idx
                break
        if existing_idx is None:
            records.append(record)
            status = 201
        else:
            records[existing_idx] = record
            status = 200
        atomic_save_json(DCTM_ADMIN_ENTITIES[entity], records)
    return jsonify(record), status


@app.route('/api/dctm/admin/<entity>/<path:item_id>', methods=['DELETE'])
@local_only
def dctm_admin_delete(entity, item_id):
    if entity not in DCTM_ADMIN_ENTITIES:
        return jsonify({'error': 'unknown entity'}), 404
    with DCTM_ADMIN_LOCK:
        records = load_dctm_admin_entity(entity)
        idx = next((i for i, item in enumerate(records) if isinstance(item, dict) and item.get('id') == item_id), None)
        if idx is None:
            return jsonify({'error': 'record not found'}), 404
        removed = records.pop(idx)
        atomic_save_json(DCTM_ADMIN_ENTITIES[entity], records)
    return jsonify({'deleted': item_id, 'record': removed})


@app.route('/dctm/admin', strict_slashes=False)
def dctm_admin_page():
    """DCTM 管理后台（仅本机 127.0.0.1 可访问）"""
    if not is_local_request():
        return 'DCTM admin is only available from localhost', 403
    from dctm_admin import DCTM_ADMIN_HTML
    return DCTM_ADMIN_HTML


@app.route('/dctm/merge', strict_slashes=False)
def dctm_merge_page():
    """DCTM Overlay Web Merge（仅本机 127.0.0.1 可访问）"""
    if not is_local_request():
        return 'DCTM merge is only available from localhost', 403
    from dctm_merge import DCTM_MERGE_HTML
    return DCTM_MERGE_HTML


@app.route('/api/dctm/merge/apply', methods=['POST'])
@local_only
def dctm_merge_apply():
    """Run scripts/merge_overlay.py on a browser-filtered overlay (local only)."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({'error': 'JSON object required'}), 400
    overlay = payload.get('overlay')
    if not isinstance(overlay, dict):
        return jsonify({'error': 'overlay object required'}), 400
    dry_run = bool(payload.get('dry_run'))
    report = None
    with DCTM_MERGE_LOCK:
        with tempfile.TemporaryDirectory(prefix='dctm_merge_web_') as tmpdir:
            overlay_path = os.path.join(tmpdir, 'overlay.json')
            report_path = os.path.join(tmpdir, 'report.json')
            with open(overlay_path, 'w', encoding='utf-8') as fh:
                json.dump(overlay, fh, ensure_ascii=False, indent=2)
            cmd = [
                sys.executable,
                os.path.join(BASE_DIR, 'scripts', 'merge_overlay.py'),
                '--overlay', overlay_path,
                '--repo', BASE_DIR,
                '--report', report_path,
            ]
            if dry_run:
                cmd.append('--dry-run')
            try:
                proc = subprocess.run(
                    cmd, cwd=BASE_DIR, capture_output=True, text=True,
                    encoding='utf-8', errors='replace', timeout=180
                )
            except subprocess.TimeoutExpired:
                return jsonify({'error': 'merge_overlay.py timed out after 180s'}), 504
            except Exception as exc:
                return jsonify({'error': 'failed to run merge_overlay.py: %s' % exc}), 500
            if os.path.exists(report_path):
                try:
                    with open(report_path, 'r', encoding='utf-8') as fh:
                        report = json.load(fh)
                except Exception:
                    report = None
            if proc.returncode != 0:
                message = (proc.stderr or proc.stdout or ('merge_overlay.py exited with %s' % proc.returncode))
                return jsonify({'error': message[-4000:], 'report': report}), 500
            overview_rebuilt = False
            overview_error = ''
            if not dry_run:
                try:
                    ov = subprocess.run(
                        [sys.executable, os.path.join(BASE_DIR, 'scripts', 'dctm', 'build_overview.py')],
                        cwd=BASE_DIR, capture_output=True, text=True,
                        encoding='utf-8', errors='replace', timeout=120
                    )
                    if ov.returncode == 0:
                        overview_rebuilt = True
                    else:
                        overview_error = (ov.stderr or ov.stdout or 'build_overview.py failed')[-2000:]
                except Exception as exc:
                    overview_error = 'build_overview.py failed: %s' % exc
            counts = {
                'literature': len(load_json_data(LITERATURE_FILE)),
                'taxonomy': len(load_json_data(TAXONOMY_FILE)),
                'sample': len(load_json_data(SAMPLE_FILE)),
                'molecular': len(load_json_data(MOLECULAR_FILE)),
            }
            if isinstance(report, dict):
                report['overview_rebuilt'] = overview_rebuilt
                report['overview_error'] = overview_error
                report['canonical_counts'] = counts
            return jsonify({
                'ok': True,
                'dry_run': dry_run,
                'report': report,
                'overview_rebuilt': overview_rebuilt,
                'overview_error': overview_error,
                'canonical_counts': counts,
                'stderr': (proc.stderr or '')[-2000:]
            })


ADMIN_HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ZJXC 管理后台</title>
  <link rel="stylesheet" href="/assets/css/tokens.css">
  <link rel="stylesheet" href="/assets/css/base.css">
  <link rel="stylesheet" href="/assets/css/components.css">
  <style>
    .admin-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.2fr) minmax(260px, 0.8fr);
      gap: 20px;
      align-items: start;
    }
    .admin-mol-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 14px;
    }
    .admin-check-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 12px;
      padding: 6px 8px;
      border: 1px solid var(--glass-border);
      border-radius: 8px;
      background: var(--glass);
    }
    .admin-check-list label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin: 0;
      font-weight: 400;
      font-size: 12px;
    }
    .admin-feature-row {
      display: grid;
      grid-template-columns: 1fr 1fr 1.2fr auto;
      gap: 5px;
      margin-bottom: 5px;
    }
    .admin-feature-row input {
      min-width: 0;
    }
    .mol-admin-item {
      margin-bottom: 4px;
      line-height: 1.45;
    }
    .mol-delete {
      border: 0;
      background: transparent;
      color: var(--seal-600);
      cursor: pointer;
      font-size: 12px;
      padding: 0 2px;
    }
    .mol-delete:hover {
      text-decoration: underline;
    }
    @media (max-width: 900px) {
      .admin-grid,
      .admin-mol-grid {
        grid-template-columns: 1fr;
      }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="/">
        <span class="brand-copy">
          <span class="brand-name">徐志杰</span>
          <span class="brand-sub">ZJXC Admin · localhost only</span>
        </span>
      </a>
      <nav class="site-nav" style="display: flex; margin-left: auto; gap: 14px; flex-wrap: wrap;">
        <a class="nav-link" href="/zjxc/">ZJXC</a>
        <a class="nav-link" href="/dctm/admin">DCTM Admin</a>
        <a class="nav-link" href="/dctm/#molecular">Molecular</a>
        <a class="nav-link" href="/">Home</a>
      </nav>
    </div>
  </header>

  <main class="container page-shell">
    <header class="page-head">
      <div class="crumbs">
        <a href="/">首页</a><span class="sep">/</span>
        <a href="/zjxc/">ZJXC</a><span class="sep">/</span>
        <span>管理后台</span>
      </div>
      <div class="page-title-row">
        <div>
          <h1>ZJXC 管理后台</h1>
          <p class="page-lede">仅本机 127.0.0.1 可访问。注册新标本时自动分配静态编号；locality 与 collector 在浏览器内用静态密钥加密后再提交；可为标本关联 Molecular resource（DNA barcode / genome assembly / SRA），并自动同步到 DCTM Molecular resource 页面。</p>
        </div>
        <span class="placeholder-chip">Localhost only</span>
      </div>
    </header>

    <div class="admin-grid">
      <section class="panel acrylic">
        <div class="panel-head">
          <h2>注册新样本</h2>
          <span class="panel-latin">New specimen</span>
        </div>

        <form id="specimenForm" class="form-grid" autocomplete="off">
          <div class="field full">
            <label for="species">Species（从 DCTM taxonomy 选择）*</label>
            <select id="species" class="input" required></select>
            <div class="form-hint" id="taxonomyHint">从 DCTM taxonomy 选择物种，自动解析拉丁名与中文名</div>
          </div>

          <div class="field">
            <label for="latinName">拉丁名（来自 DCTM）</label>
            <input id="latinName" class="input" readonly>
          </div>

          <div class="field">
            <label for="chineseName">中文名（来自 DCTM）</label>
            <input id="chineseName" class="input" readonly>
          </div>

          <div class="field">
            <label for="biosample">BioSample</label>
            <input id="biosample" class="input" placeholder="SAMN...">
          </div>

          <div class="field">
            <label for="bioproject">BioProject</label>
            <input id="bioproject" class="input" placeholder="PRJNA...">
          </div>

          <div class="field">
            <label for="collector">采集者 / Collector（提交前加密）</label>
            <input id="collector" class="input">
          </div>

          <div class="field full">
            <label for="locality">Locality（提交前用静态密钥加密）</label>
            <textarea id="locality" class="input" rows="2" placeholder="明文只在本机浏览器内停留，提交的是密文"></textarea>
          </div>

          <div class="field">
            <label for="time">Time</label>
            <input id="time" class="input" type="date">
          </div>

          <div class="field">
            <label for="notes">Notes</label>
            <input id="notes" class="input">
          </div>

          <div class="field full">
            <label for="keyInput">静态密钥（用于加密 Locality / Collector）</label>
            <div class="key-row">
              <input id="keyInput" class="input" type="password" style="flex: 1;" placeholder="输入静态密钥">
              <button type="button" id="verifyKeyBtn" class="btn btn-ghost">验证密钥</button>
              <span id="keyStatus" class="key-status"></span>
            </div>
          </div>

          <div class="field full" style="flex-direction: row; align-items: center; gap: 12px; flex-wrap: wrap;">
            <button type="submit" class="btn btn-primary">注册标本</button>
            <span id="nextNumberHint" class="form-hint"></span>
          </div>
        </form>

        <p id="formMessage" class="state-line"></p>
      </section>

      <section class="panel acrylic">
        <div class="panel-head">
          <h2>说明</h2>
          <span class="panel-latin">Info</span>
        </div>
        <ul class="detail-list">
          <li>底层 ID：<code>ZJXC-YYYYMMDD-HHMMSS</code>（精确到秒，冲突自动顺延）。</li>
          <li>展示编号：自动取当前最大静态编号 + 1，形如 <code>ZJXC204</code>。</li>
          <li>DCTM taxonomy：按 Species 名称自动匹配 <code>taxonomy.json</code>，仅展示双向关联。</li>
          <li>Locality / Collector：使用 Web Crypto（PBKDF2-SHA256 + AES-GCM）在浏览器加密，服务端只保存密文。</li>
          <li>Molecular resource：添加后保存在该标本的 <code>molecular_resources</code> 中，DCTM 页面加载时会自动抓取并入聚合列表。</li>
          <li>本页面与写入接口只在 <code>127.0.0.1</code> 访问时可用。</li>
        </ul>
      </section>
    </div>

    <section class="panel acrylic section" style="margin-top: 20px;">
      <div class="panel-head">
        <h2>更新 BioSample / BioProject</h2>
        <span class="panel-latin">Update accessions</span>
      </div>
      <form id="accessionForm" class="form-grid" autocomplete="off">
        <div class="field full">
          <label for="accessionSpecimen">标本 *</label>
          <select id="accessionSpecimen" class="input" required></select>
        </div>
        <div class="field">
          <label for="editBiosample">BioSample</label>
          <input id="editBiosample" class="input" placeholder="SAMN...">
        </div>
        <div class="field">
          <label for="editBioproject">BioProject</label>
          <input id="editBioproject" class="input" placeholder="PRJNA...">
        </div>
        <div class="field full" style="flex-direction: row; align-items: center; gap: 12px; flex-wrap: wrap;">
          <button type="submit" class="btn btn-primary">保存对照编号</button>
          <span id="accessionFormMessage" class="form-hint"></span>
        </div>
      </form>
    </section>

    <section class="panel acrylic section" style="margin-top: 20px;">
      <div class="panel-head">
        <h2>添加 Molecular resource</h2>
        <span class="panel-latin">Add molecular resource</span>
      </div>
      <form id="molForm" class="form-grid" autocomplete="off">
        <div class="field">
          <label for="molSpecimen">关联标本 *</label>
          <select id="molSpecimen" class="input" required></select>
        </div>
        <div class="field">
          <label for="molType">类型 *</label>
          <select id="molType" class="input">
            <option value="dna_barcode">DNA barcode</option>
            <option value="genome_assembly">Genome assembly</option>
            <option value="sra">SRA</option>
          </select>
        </div>
        <div class="field">
          <label for="molDatabase">Database</label>
          <input id="molDatabase" class="input" placeholder="INSDC / RefSeq / SRA / BOLD">
        </div>
        <div class="field">
          <label for="molAccession">Accession *</label>
          <input id="molAccession" class="input" required placeholder="e.g. MN123456 / GCF_... / SRR...">
        </div>
        <div class="field full">
          <label for="molTitle">Title / Description</label>
          <input id="molTitle" class="input">
        </div>
        <div class="field full">
          <label>Ortholog tags（顶层标签）</label>
          <div id="molTagChecks" class="admin-check-list"></div>
          <div class="form-hint">标签引用 orthologs.json；可填 GENE ID / 缩写 / 别名。</div>
        </div>
        <div class="field full">
          <label>Features</label>
          <div id="molFeatureRows"></div>
          <button type="button" class="btn btn-ghost" id="addMolFeatureBtn">+ Add feature</button>
          <div class="form-hint">每个 INSDC / RefSeq 条目可添加多个 feature；每行 name、location、gene IDs/abbr（逗号分隔）。</div>
        </div>
        <div class="field full">
          <label for="molNotes">Notes</label>
          <textarea id="molNotes" class="input" rows="2"></textarea>
        </div>
        <div class="field full" style="flex-direction: row; align-items: center; gap: 12px; flex-wrap: wrap;">
          <button type="submit" class="btn btn-primary">添加分子资源</button>
          <span id="molFormMessage" class="form-hint"></span>
        </div>
      </form>
    </section>

    <section class="panel acrylic section" style="margin-top: 20px;">
      <div class="panel-head">
        <h2>标本列表</h2>
        <span class="panel-latin" id="countLabel"></span>
      </div>
      <div id="adminTableWrap" class="table-wrap"></div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <p>© 2026 徐志杰 · ZJXC Admin</p>
    </div>
  </footer>

  <script src="/assets/js/zjxc-crypto.js"></script>
  <script>
    (function () {
      const state = {
        meta: null,
        specimens: [],
        taxonomy: [],
        orthologs: [],
        cryptoKey: null,
        keyVerified: false
      };
      const $ = function (id) { return document.getElementById(id); };

      function esc(value) {
        return String(value === null || value === undefined ? '' : value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function norm(value) {
        return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
      }

      function molTypeLabel(type) {
        if (type === 'genome_assembly') return 'Genome assembly';
        if (type === 'sra') return 'SRA';
        return 'DNA barcode';
      }

      function setKeyStatus(text, cls) {
        const el = $('keyStatus');
        el.textContent = text;
        el.className = 'key-status' + (cls ? ' ' + cls : '');
      }

      function updateTaxonSelection() {
        const select = $('species');
        const tax = state.taxonomy.find(function (t) { return t.id === select.value; }) || null;
        $('latinName').value = tax ? (tax.name || '') : '';
        $('chineseName').value = tax ? (tax.chinese_name || '') : '';
        const hint = $('taxonomyHint');
        if (!tax) {
          hint.textContent = '从 DCTM taxonomy 选择物种，自动解析拉丁名与中文名';
        } else {
          hint.textContent = '已关联 DCTM taxonomy：' + tax.name + ' (' + tax.id + ')' +
            (tax.chinese_name ? ' · ' + tax.chinese_name : ' · DCTM 暂无中文名');
        }
      }

      function renderTaxonomyOptions(list) {
        const select = $('species');
        const current = select.value;
        const preferredLevels = ['Species', 'Subspecies', 'Variety'];
        let rows = (list || []).filter(function (t) { return preferredLevels.includes(t.level); });
        if (!rows.length) rows = (list || []).slice();
        rows = rows.slice().sort(function (a, b) {
          return String(a.name || '').localeCompare(String(b.name || ''));
        });
        select.innerHTML = '<option value="">-- 选择 DCTM taxonomy 物种 --</option>' + rows.map(function (t) {
          const label = (t.name || '') + (t.chinese_name ? ' · ' + t.chinese_name : '') + ' [' + (t.level || '') + ']';
          return '<option value="' + esc(t.id) + '">' + esc(label) + '</option>';
        }).join('');
        if (current && rows.some(function (t) { return t.id === current; })) select.value = current;
        updateTaxonSelection();
      }

      function specimenOptionsHtml(rows) {
        return rows.map(function (s) {
          return '<option value="' + esc(s.id) + '">' + esc((s.label || s.id) + ' · ' + (s.species || '') + (s.species_zh ? ' / ' + s.species_zh : '')) + '</option>';
        }).join('');
      }

      function renderSpecimenSelect() {
        const rows = state.specimens.slice().sort(function (a, b) { return (a.number || 0) - (b.number || 0); });
        ['molSpecimen', 'accessionSpecimen'].forEach(function (id) {
          const select = $(id);
          if (!select) return;
          const current = select.value;
          select.innerHTML = specimenOptionsHtml(rows);
          if (current && rows.some(function (s) { return s.id === current; })) select.value = current;
        });
        syncAccessionInputs();
      }

      function syncAccessionInputs() {
        const select = $('accessionSpecimen');
        if (!select) return;
        const spec = state.specimens.find(function (s) { return s.id === select.value; });
        if (!spec) {
          $('editBiosample').value = '';
          $('editBioproject').value = '';
          return;
        }
        $('editBiosample').value = spec.biosample || '';
        $('editBioproject').value = spec.bioproject || '';
      }

      function renderOrthologChecks() {
        $('molTagChecks').innerHTML = (state.orthologs || []).map(function (g) {
          return '<label><input type="checkbox" value="' + esc(g.id) + '"> ' + esc((g.abbreviation || '') + ' · ' + g.id + ' · ' + (g.full_name || '')) + '</label>';
        }).join('') || '<span class="form-hint">orthologs.json 为空</span>';
      }

      function molFeatureRowHtml(f) {
        const feat = f || {};
        const refs = feat.gene_ids || feat.ortholog_ids || feat.tags || [];
        return '<div class="admin-feature-row mol-feature-row">' +
          '<input class="input feat-name" placeholder="name e.g. COX1" value="' + esc(feat.name || '') + '">' +
          '<input class="input feat-location" placeholder="location e.g. 1..650" value="' + esc(feat.location || '') + '">' +
          '<input class="input feat-genes" placeholder="gene IDs/abbr (comma separated)" value="' + esc(Array.isArray(refs) ? refs.join(', ') : refs) + '">' +
          '<button type="button" class="btn btn-ghost remove-mol-feature" title="Remove">×</button>' +
          '</div>';
      }

      function initMolFeatureRows() {
        if (!$('molFeatureRows').children.length) {
          $('molFeatureRows').innerHTML = molFeatureRowHtml({});
        }
        bindMolFeatureRemove();
      }

      function bindMolFeatureRemove() {
        Array.prototype.forEach.call(document.querySelectorAll('#molFeatureRows .remove-mol-feature'), function (btn) {
          if (btn.dataset.bound === '1') return;
          btn.dataset.bound = '1';
          btn.addEventListener('click', function () {
            const rows = document.querySelectorAll('#molFeatureRows .mol-feature-row');
            if (rows.length <= 1) {
              rows.forEach(function (row) {
                Array.prototype.forEach.call(row.querySelectorAll('input'), function (inp) { inp.value = ''; });
              });
            } else {
              btn.closest('.mol-feature-row').remove();
            }
          });
        });
      }

      function readMolFeatures() {
        return Array.prototype.slice.call(document.querySelectorAll('#molFeatureRows .mol-feature-row')).map(function (row) {
          const name = row.querySelector('.feat-name').value.trim();
          const location = row.querySelector('.feat-location').value.trim();
          const genes = row.querySelector('.feat-genes').value.trim();
          const geneIds = genes ? genes.split(/[;,]+/).map(function (x) { return x.trim(); }).filter(Boolean) : [];
          if (!name && !location && !geneIds.length) return null;
          return { name: name, location: location, gene_ids: geneIds };
        }).filter(Boolean);
      }

      function renderTable() {
        const rows = state.specimens.slice().sort(function (a, b) {
          return (a.number || 0) - (b.number || 0);
        });
        $('countLabel').textContent = rows.length + ' records';
        if (!rows.length) {
          $('adminTableWrap').innerHTML = '<p class="state-line" style="padding: 14px;">暂无标本</p>';
          return;
        }
        const body = rows.map(function (s) {
          const tax = s.taxonomy
            ? '<a href="/dctm/?taxid=' + encodeURIComponent(s.taxonomy.id) + '#taxonomy" target="_blank" rel="noopener" style="text-decoration: none; color: inherit; display: inline-block;"><span class="tag">' + esc(s.taxonomy.name) + '</span><div class="zjxc-zh">' + esc(s.taxonomy.id) + '</div></a>'
            : '—';
          const mols = Array.isArray(s.molecular_resources) ? s.molecular_resources : [];
          const molHtml = mols.length ? mols.map(function (m) {
            return '<div class="mol-admin-item"><span class="tag sm">' + esc(molTypeLabel(m.type)) + '</span> ' +
              esc(m.accession || '') + ' <span class="zjxc-zh">' + esc(m.id || '') + '</span>' +
              '<button type="button" class="mol-delete" data-spec-id="' + esc(s.id) + '" data-mol-id="' + esc(m.id || '') + '">删除</button></div>';
          }).join('') : '—';
          return '<tr>' +
            '<td class="id-cell">' + esc(s.label) + '</td>' +
            '<td><div class="zjxc-species">' + esc((s.taxonomy && s.taxonomy.name) || s.species || '—') + '</div>' +
              (((s.taxonomy && s.taxonomy.chinese_name) || s.species_zh) ? '<div class="zjxc-zh">' + esc((s.taxonomy && s.taxonomy.chinese_name) || s.species_zh) + '</div>' : '') + '</td>' +
            '<td>' + esc(s.biosample || '—') + '</td>' +
            '<td>' + esc(s.bioproject || '—') + '</td>' +
            '<td>' + (s.locality ? '<span class="masked-locality">已加密</span>' : '—') + '</td>' +
            '<td>' + esc(s.time || '—') + '</td>' +
            '<td>' + (s.collector ? '<span class="masked-locality">已加密</span>' : '—') + '</td>' +
            '<td>' + tax + '</td>' +
            '<td>' + molHtml + '</td>' +
            '<td class="id-cell">' + esc(s.id) + '</td>' +
            '</tr>';
        }).join('');
        $('adminTableWrap').innerHTML =
          '<table class="zjxc-table"><thead><tr>' +
          '<th>编号</th><th>物种</th><th>BioSample</th><th>BioProject</th><th>Locality</th><th>Time</th><th>Collector</th><th>DCTM taxonomy</th><th>Molecular resources</th><th>内部 ID</th>' +
          '</tr></thead><tbody>' + body + '</tbody></table>';
        Array.prototype.forEach.call(document.querySelectorAll('.mol-delete'), function (btn) {
          btn.addEventListener('click', async function () {
            const specId = btn.getAttribute('data-spec-id');
            const molId = btn.getAttribute('data-mol-id');
            if (!confirm('确定删除分子资源 ' + molId + '？')) return;
            try {
              const res = await fetch('/api/zjxc/specimens/' + encodeURIComponent(specId) + '/molecular/' + encodeURIComponent(molId), { method: 'DELETE' });
              const data = await res.json().catch(function () { return {}; });
              if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
              await loadData();
            } catch (e) {
              $('molFormMessage').textContent = '删除失败：' + e.message;
            }
          });
        });
      }

      async function loadData() {
        const res = await fetch('/api/zjxc/admin/specimens', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        state.meta = data.meta || {};
        state.specimens = data.specimens || [];
        state.taxonomy = data.taxonomy || [];
        state.orthologs = data.orthologs || [];
        renderTaxonomyOptions(state.taxonomy);
        renderSpecimenSelect();
        renderOrthologChecks();
        initMolFeatureRows();
        renderTable();
        $('nextNumberHint').textContent = '下一个自动编号：ZJXC' + data.meta.next_number;
      }

      $('species').addEventListener('change', updateTaxonSelection);

      $('addMolFeatureBtn').addEventListener('click', function () {
        const wrap = $('molFeatureRows');
        const tmp = document.createElement('div');
        tmp.innerHTML = molFeatureRowHtml({});
        wrap.appendChild(tmp.firstElementChild);
        bindMolFeatureRemove();
      });

      $('verifyKeyBtn').addEventListener('click', async function () {
        const pass = $('keyInput').value;
        if (!pass) {
          setKeyStatus('请输入密钥', 'err');
          return;
        }
        if (!state.meta || !state.meta.key) {
          setKeyStatus('密钥配置缺失', 'err');
          return;
        }
        setKeyStatus('验证中...', '');
        try {
          const key = await ZjxcCrypto.deriveKey(pass, state.meta.key);
          const ok = await ZjxcCrypto.verifyKey(key, state.meta.verifier);
          if (!ok) {
            state.cryptoKey = null;
            state.keyVerified = false;
            setKeyStatus('密钥不正确', 'err');
            return;
          }
          state.cryptoKey = key;
          state.keyVerified = true;
          setKeyStatus('密钥已验证', 'ok');
        } catch (e) {
          state.cryptoKey = null;
          state.keyVerified = false;
          setKeyStatus('验证失败', 'err');
        }
      });

      $('specimenForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        const msg = $('formMessage');
        msg.textContent = '';
        const selectedTaxon = state.taxonomy.find(function (t) { return t.id === $('species').value; }) || null;
        if (!selectedTaxon) {
          msg.textContent = '请选择 DCTM taxonomy 物种';
          return;
        }
        const species = selectedTaxon.name || '';
        if (!species) {
          msg.textContent = '所选 DCTM taxonomy 缺少拉丁名';
          return;
        }
        const localityText = $('locality').value.trim();
        const collectorText = $('collector').value.trim();
        let locality = null;
        let collector = null;
        if (localityText || collectorText) {
          if (!state.keyVerified || !state.cryptoKey) {
            msg.textContent = '填写了 Locality / Collector：请先输入静态密钥并点击“验证密钥”';
            return;
          }
          try {
            if (localityText) locality = await ZjxcCrypto.encryptText(state.cryptoKey, localityText);
            if (collectorText) collector = await ZjxcCrypto.encryptText(state.cryptoKey, collectorText);
          } catch (e) {
            msg.textContent = '敏感字段加密失败：' + e.message;
            return;
          }
        }
        const payload = {
          species: species,
          species_zh: selectedTaxon.chinese_name || '',
          tax_id: selectedTaxon.id,
          biosample: $('biosample').value.trim(),
          bioproject: $('bioproject').value.trim(),
          locality: locality,
          time: $('time').value.trim(),
          collector: collector,
          notes: $('notes').value.trim()
        };
        const res = await fetch('/api/zjxc/specimens', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
          msg.textContent = data.error || ('HTTP ' + res.status);
          return;
        }
        msg.textContent = '已注册：' + data.label + '（内部 ID：' + data.id + '）';
        $('specimenForm').reset();
        renderTaxonomyOptions(state.taxonomy);
        if (state.keyVerified) setKeyStatus('密钥已验证（本次会话有效）', 'ok');
        await loadData();
      });

      $('accessionSpecimen').addEventListener('change', syncAccessionInputs);

      $('accessionForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        const msg = $('accessionFormMessage');
        msg.textContent = '';
        const specimenId = $('accessionSpecimen').value;
        if (!specimenId) {
          msg.textContent = '请选择标本';
          return;
        }
        try {
          const res = await fetch('/api/zjxc/specimens/' + encodeURIComponent(specimenId) + '/accessions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              biosample: $('editBiosample').value.trim(),
              bioproject: $('editBioproject').value.trim()
            })
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            msg.textContent = data.error || ('HTTP ' + res.status);
            return;
          }
          msg.textContent = '已保存 BioSample / BioProject：' + (data.label || specimenId);
          await loadData();
        } catch (e) {
          msg.textContent = '保存失败：' + e.message;
        }
      });

      $('molForm').addEventListener('submit', async function (event) {
        event.preventDefault();
        const msg = $('molFormMessage');
        msg.textContent = '';
        const specimenId = $('molSpecimen').value;
        const accession = $('molAccession').value.trim();
        if (!specimenId) {
          msg.textContent = '请选择关联标本';
          return;
        }
        if (!accession) {
          msg.textContent = 'Accession 不能为空';
          return;
        }
        const tags = Array.prototype.slice.call(document.querySelectorAll('#molTagChecks input:checked')).map(function (el) { return el.value; });
        const payload = {
          type: $('molType').value,
          database: $('molDatabase').value.trim(),
          accession: accession,
          title: $('molTitle').value.trim(),
          tags: tags,
          features: readMolFeatures(),
          notes: $('molNotes').value.trim()
        };
        try {
          const res = await fetch('/api/zjxc/specimens/' + encodeURIComponent(specimenId) + '/molecular', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok) {
            msg.textContent = data.error || ('HTTP ' + res.status);
            return;
          }
          msg.textContent = '已添加：' + data.id + '（' + data.accession + '）';
          $('molAccession').value = '';
          $('molTitle').value = '';
          $('molNotes').value = '';
          $('molDatabase').value = '';
          Array.prototype.forEach.call(document.querySelectorAll('#molTagChecks input'), function (el) { el.checked = false; });
          $('molFeatureRows').innerHTML = molFeatureRowHtml({});
          bindMolFeatureRemove();
          await loadData();
        } catch (e) {
          msg.textContent = '添加失败：' + e.message;
        }
      });

      loadData().catch(function (err) {
        $('formMessage').textContent = '加载失败：' + err.message;
      });
    })();
  </script>
</body>
</html>
"""


@app.route('/zjxc/admin', strict_slashes=False)
def zjxc_admin():
    """ZJXC 管理后台（仅本机 127.0.0.1 可访问）"""
    if not is_local_request():
        return 'ZJXC admin is only available from localhost', 403
    return ADMIN_HTML


# 静态文件路由
@app.route('/')
def index():
    return send_from_directory(BASE_DIR, 'index.html')


@app.route('/<path:path>')
def serve_static(path):
    # 目录请求（如 /cv/、/works/articles/）返回其中的 index.html
    target = os.path.realpath(os.path.join(BASE_DIR, path))
    within_base = target == BASE_DIR or target.startswith(BASE_DIR + os.sep)
    if within_base and os.path.isdir(target):
        index_file = os.path.join(target, 'index.html')
        if os.path.isfile(index_file):
            return send_from_directory(target, 'index.html')
    return send_from_directory(BASE_DIR, path)


if __name__ == '__main__':
    print("服务器启动在 http://localhost:8000")
    print("ZJXC Admin: http://localhost:8000/zjxc/admin")
    print("DCTM Admin: http://localhost:8000/dctm/admin")
    print("DCTM Merge: http://localhost:8000/dctm/merge")
    print("按 Ctrl+C 停止服务器")
    app.run(host='0.0.0.0', port=8000, debug=True)