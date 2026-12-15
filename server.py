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


ZJXC_FILE = os.path.join(BASE_DIR, 'zjxc.json')
ZJXC_LOCK = threading.Lock()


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
            return jsonify({'error': 'ZJXC admin is only available from localhost'}), 403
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
    return jsonify(payload)


@app.route('/api/zjxc/specimens', methods=['POST'])
@local_only
def add_zjxc_specimen():
    """本机管理后台注册新标本：自动分配静态编号 + 时间戳内部 ID"""
    data = request.get_json(silent=True) or {}
    species = (data.get('species') or '').strip()
    if not species:
        return jsonify({'error': 'species is required'}), 400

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
    tax_id = data.get('tax_id') or None
    if tax_id and tax_id not in by_id:
        return jsonify({'error': 'unknown tax_id'}), 400
    if not tax_id:
        match = by_name.get(normalize_name(species))
        if match:
            tax_id = match.get('id')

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
            'species_zh': (data.get('species_zh') or '').strip() or None,
            'tax_id': tax_id,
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
    @media (max-width: 900px) {
      .admin-grid {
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
      <nav class="site-nav" style="display: flex; margin-left: auto;">
        <a class="nav-link" href="/zjxc/">ZJXC</a>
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
          <p class="page-lede">仅本机 127.0.0.1 可访问。注册新标本时自动分配静态编号；locality 与 collector 在浏览器内用静态密钥加密后再提交。</p>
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
            <label for="species">Species *</label>
            <input id="species" class="input" list="taxonomyList" required placeholder="e.g. Macrophaedusa veruta">
            <div class="form-hint" id="taxonomyHint">自动匹配 DCTM taxonomy</div>
          </div>

          <div class="field">
            <label for="speciesZh">中文名</label>
            <input id="speciesZh" class="input">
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

        <datalist id="taxonomyList"></datalist>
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
          <li>本页面与写入接口只在 <code>127.0.0.1</code> 访问时可用。</li>
        </ul>
      </section>
    </div>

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

      function setKeyStatus(text, cls) {
        const el = $('keyStatus');
        el.textContent = text;
        el.className = 'key-status' + (cls ? ' ' + cls : '');
      }

      function matchTaxon(species) {
        const key = norm(species);
        if (!key) return null;
        return state.taxonomy.find(function (t) { return norm(t.name) === key; }) || null;
      }

      function updateTaxonomyHint() {
        const species = $('species').value;
        const hint = $('taxonomyHint');
        const tax = matchTaxon(species);
        if (!species.trim()) {
          hint.textContent = '自动匹配 DCTM taxonomy';
        } else if (tax) {
          hint.textContent = '匹配 DCTM taxonomy：' + tax.name + ' (' + tax.id + ')';
        } else {
          hint.textContent = '未在 DCTM taxonomy 中找到同名条目（将按种名自动关联，不会新建 TAXid）';
        }
      }

      function renderTaxonomyOptions(list) {
        $('taxonomyList').innerHTML = list.map(function (t) {
          return '<option value="' + esc(t.name) + '">' + esc((t.level || '') + ' · ' + (t.id || '')) + '</option>';
        }).join('');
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
            ? '<span class="tag">' + esc(s.taxonomy.name) + '</span><div class="zjxc-zh">' + esc(s.taxonomy.id) + '</div>'
            : '—';
          return '<tr>' +
            '<td class="id-cell">' + esc(s.label) + '</td>' +
            '<td><div class="zjxc-species">' + esc(s.species || '—') + '</div>' +
              (s.species_zh ? '<div class="zjxc-zh">' + esc(s.species_zh) + '</div>' : '') + '</td>' +
            '<td>' + (s.locality ? '<span class="masked-locality">已加密</span>' : '—') + '</td>' +
            '<td>' + esc(s.time || '—') + '</td>' +
            '<td>' + (s.collector ? '<span class="masked-locality">已加密</span>' : '—') + '</td>' +
            '<td>' + tax + '</td>' +
            '<td class="id-cell">' + esc(s.id) + '</td>' +
            '</tr>';
        }).join('');
        $('adminTableWrap').innerHTML =
          '<table class="zjxc-table"><thead><tr>' +
          '<th>编号</th><th>物种</th><th>Locality</th><th>Time</th><th>Collector</th><th>DCTM taxonomy</th><th>内部 ID</th>' +
          '</tr></thead><tbody>' + body + '</tbody></table>';
      }

      async function loadData() {
        const res = await fetch('/api/zjxc/admin/specimens', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        state.meta = data.meta || {};
        state.specimens = data.specimens || [];
        state.taxonomy = data.taxonomy || [];
        renderTaxonomyOptions(state.taxonomy);
        renderTable();
        $('nextNumberHint').textContent = '下一个自动编号：ZJXC' + data.meta.next_number;
      }

      $('species').addEventListener('input', updateTaxonomyHint);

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
        const species = $('species').value.trim();
        if (!species) {
          msg.textContent = 'Species 不能为空';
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
          species_zh: $('speciesZh').value.trim(),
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
        updateTaxonomyHint();
        if (state.keyVerified) setKeyStatus('密钥已验证（本次会话有效）', 'ok');
        await loadData();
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
    print("按 Ctrl+C 停止服务器")
    app.run(host='0.0.0.0', port=8000, debug=True)