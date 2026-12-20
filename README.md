# GitHub 新库早报

每天北京时间 08:00 自动跑一遍 GitHub，把「最近 7 天新建、已过滤空壳」的 AI 项目挑出 5 个，静态页直接展示。

## 文件

| 文件 | 作用 |
| --- | --- |
| `index.html` | 早报页面。读 `data.json`；没有就回落到内置示例快照 |
| `fetch.js` | 采集脚本。抓取 → 过滤 → 打分排序 → 写 `data.json` |
| `.github/workflows/crawl.yml` | 定时任务，每天 UTC 00:00 跑一次并提交结果 |
| `data.json` | 采集产物，首次运行后自动生成 |

## 部署（5 分钟）

1. 新建一个**公开**仓库，把本目录内容整体推上去（注意 `.github/` 也要带上）。
2. 仓库 **Settings → Pages**：Source 选 `Deploy from a branch`，分支 `main`，目录 `/ (root)`。
3. 仓库 **Settings → Actions → General**：确认 Workflow permissions 选的是 *Read and write permissions*（定时任务要提交 `data.json`）。
4. 进 **Actions → 每日采集 GitHub 新库 → Run workflow** 手动跑一次，约 30 秒。
5. 等 Pages 构建完，打开站点即可看到当天数据。

> `data.json` 未生成之前，页面会显示内置的示例快照，并提示「正在读示例快照」。

## 手动更新

分三层，别混在一起：

1. **页面按钮「重新读取 data.json」**：浏览器端只重新拉一次仓库里已有的 `data.json`，用来清缓存、看刚提交的新数据；它**不会**去 GitHub 采新仓库。
2. **云端手动采集（不用等定时任务）**：仓库 **Actions → 每日采集 GitHub 新库 → Run workflow**。脚本重新搜 GitHub、过滤打分、更新 `data.json` 并自动提交，Pages 随之刷新。
3. **本地手动采集**：
   ```bash
   node -v            # 需要 Node 20+
   node fetch.js      # 匿名跑，搜索额度 10 次/小时
   # 可选：带 token，额度更高
   GITHUB_TOKEN=ghp_xxx node fetch.js
   ```
   跑完本地生成 `data.json`，再 `git add data.json && git commit -m "update data" && git push`。

> 直接手工编辑 `data.json` 也行，页面照常读取；下次采集会覆盖手工改动。

## 筛选口径

**入库条件**

- 建仓 ≤ 7 天、非 fork、非私有
- star ≥ 120
- 至少命中一个 AI 相关 topic：`ai` / `llm` / `ai-agent` / `mcp` / `local-llm` / `agent-skills` / `multimodal`

**空壳判定（命中任一即剔除）**

- 描述缺失或少于 20 字
- 体积 < 100 KB 却有 300+ star
- 无 license + 无 topic + 无主页（三无仓库）
- 500+ star 但 0 fork，没有真实使用者
- 建仓不足 6 小时就破 3k star，增长异常
- 同一分钟内冒出 ≥3 个同型小体积仓库（马甲群）
- 命中黑名单：`-Enhanced` 批量马甲、`awesome-list`、`*-Rankings`、`jailbreak` 类搬运

**排序**

`star 增速 × 0.6 + log10(star) × 10`，即更看重「涨得多快」而不是「攒得多」。

## 调参

改 `fetch.js` 顶部的 `CONFIG`：

```js
days: 7,        // 时间窗
minStars: 120,  // star 门槛
picks: 5,       // 正文条数
reserves: 3,    // 备选条数
queries: [...]  // 抓哪些 topic，可自行增减
```

## 注意

- `GITHUB_TOKEN` 由 Actions 自动注入，搜索接口额度 30 次/分钟，脚本默认抓 8 个 topic × 2 页，不会超。
- 未登录直连每小时只有 10 次搜索额度，所以**别把 token 写到前端**，也不要在浏览器里实时搜。
- star 数只代表热度，新库尤其要看提交节奏、issue 活跃度和 license 能不能商用。
