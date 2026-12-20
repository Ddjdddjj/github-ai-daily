#!/usr/bin/env node
/**
 * GitHub 新库早报 · 采集脚本
 * 用法：GITHUB_TOKEN=xxx node fetch.js
 * 输出：data.json（picks 5 条 + reserves 3 条备选）
 */

const fs = require('fs');
const path = require('path');

// ===== 可调参数 =====
const CONFIG = {
  days: 7,              // 只看最近 N 天新建
  minStars: 120,        // star 门槛
  maxPerPage: 100,
  pages: 2,             // 抓 2 页，约 200 个候选
  picks: 5,             // 早报正文条数
  reserves: 3,          // 备选条数
  queries: [
    'topic:ai',
    'topic:llm',
    'topic:ai-agent',
    'topic:ai-agents',
    'topic:mcp',
    'topic:local-llm',
    'topic:agent-skills',
    'topic:multimodal'
  ]
};

// ===== 空壳 / 搬运 黑名单 =====
const BLOCKLIST = [
  /-enhanced$/i,          // 「某某软件 Enhanced 加强版」批量马甲
  /awesome-list/i,
  /-rankings?$/i,         // SEO 排行页
  /jailbreak/i,           // 越狱提示词搬运
  /uncensored/i,
  /free-ai-api/i,
  /api-gateway/i,
  /chatgpt-trading/i,
  /-clone$/i
];

// ===== 工具 =====
const hoursSince = iso => (Date.now() - new Date(iso).getTime()) / 36e5;

function isBlocked(fullName, desc) {
  const hay = (fullName + ' ' + (desc || '')).toLowerCase();
  return BLOCKLIST.some(re => re.test(hay));
}

/** 空壳识别：营销型仓库的共同特征 */
function shellReasons(r, ageH) {
  const why = [];
  const stars = r.stargazers_count || 0;
  const forks = r.forks_count || 0;
  const size = r.size || 0;
  const topics = r.topics || [];

  if (!r.description || r.description.trim().length < 20) why.push('无有效描述');
  if (size < 100 && stars > 300) why.push('体积 <100KB 却有 300+ star，疑似空壳');
  if (!r.license && topics.length === 0 && !r.homepage) why.push('无 license、无 topic、无主页，三无仓库');
  if (forks === 0 && stars > 500) why.push('500+ star 但 0 fork，缺少真实使用者');
  if (ageH < 6 && stars > 3000) why.push('建仓不足 6 小时就破 3k star，增长异常');
  if (r.archived || r.disabled) why.push('已归档/停用');
  return why;
}

function get(url, token) {
  const headers = { 'Accept': 'application/vnd.github+json', 'User-Agent': 'github-ai-daily' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  return fetch(url, { headers }).then(async res => {
    if (res.status === 403 || res.status === 429) {
      throw new Error('GitHub 限流（' + res.status + '），请检查 token 额度');
    }
    if (!res.ok) throw new Error('GitHub 返回 ' + res.status + '：' + (await res.text()).slice(0, 200));
    return res.json();
  });
}

// ===== 主流程 =====
(async () => {
  const token = process.env.GITHUB_TOKEN || '';
  const since = new Date(Date.now() - CONFIG.days * 864e5).toISOString().slice(0, 10);

  const seen = new Map();
  for (const topic of CONFIG.queries) {
    for (let page = 1; page <= CONFIG.pages; page++) {
      const q = encodeURIComponent(`created:>=${since} ${topic} stars:>=${CONFIG.minStars}`);
      const url = `https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=${CONFIG.maxPerPage}&page=${page}`;
      try {
        const json = await get(url, token);
        for (const r of json.items || []) {
          if (r.fork || r.private) continue;
          if (!seen.has(r.full_name)) seen.set(r.full_name, r);
        }
        console.log(`[ok] ${topic} p${page} → 累计 ${seen.size}`);
      } catch (e) {
        console.warn(`[warn] ${topic} p${page} → ${e.message}`);
      }
    }
  }

  const dropped = [];
  const candidates = [];

  for (const r of seen.values()) {
    const ageH = hoursSince(r.created_at);
    if (isBlocked(r.full_name, r.description)) {
      dropped.push({ name: r.full_name, why: ['命中黑名单关键词'] });
      continue;
    }
    const why = shellReasons(r, ageH);
    if (why.length >= 1) {
      dropped.push({ name: r.full_name, why });
      continue;
    }
    candidates.push({
      name: r.full_name,
      url: r.html_url,
      desc: (r.description || '').trim(),
      stars: r.stargazers_count,
      forks: r.forks_count,
      created: r.created_at,
      lang: r.language || '未标注',
      lic: r.license ? r.license.spdx_id : '未标注',
      topics: (r.topics || []).slice(0, 4),
      homepage: r.homepage || '',
      size: r.size,
      ageHours: Math.round(ageH),
      velocity: Math.round(r.stargazers_count / Math.max(ageH, 1) * 10) / 10
    });
  }

  // 同一分钟内批量冒出的马甲群，整体降权
  const byMinute = new Map();
  for (const c of candidates) {
    const m = c.created.slice(0, 16);
    if (!byMinute.has(m)) byMinute.set(m, []);
    byMinute.get(m).push(c);
  }
  const farmed = new Set();
  for (const [, group] of byMinute) {
    if (group.length >= 3 && group.every(g => g.size < 150)) {
      group.forEach(g => farmed.add(g.name));
    }
  }
  const clean = candidates.filter(c => !farmed.has(c.name));
  for (const n of farmed) dropped.push({ name: n, why: ['同一分钟批量建仓，判定为马甲群'] });

  // 排序：star 增速优先，star 总量做次要权重
  clean.sort((a, b) => (b.velocity * 0.6 + Math.log10(b.stars + 1) * 10)
                      - (a.velocity * 0.6 + Math.log10(a.stars + 1) * 10));

  const out = {
    generatedAt: new Date().toISOString(),
    window: { days: CONFIG.days, since, minStars: CONFIG.minStars },
    scanned: seen.size,
    passed: clean.length,
    dropped: dropped.length,
    droppedSamples: dropped.slice(0, 12),
    picks: clean.slice(0, CONFIG.picks),
    reserves: clean.slice(CONFIG.picks, CONFIG.picks + CONFIG.reserves)
  };

  const file = path.join(__dirname, 'data.json');
  fs.writeFileSync(file, JSON.stringify(out, null, 2), 'utf8');
  console.log(`\n扫描 ${out.scanned} 个候选 → 通过 ${out.passed} → 早报 ${out.picks.length} 条 + 备选 ${out.reserves.length} 条`);
  console.log('已写入 data.json');
})().catch(e => {
  console.error('[fatal]', e.message);
  process.exit(1);
});
