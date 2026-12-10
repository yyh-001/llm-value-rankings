<div align="center">

# 大模型性价比排行榜

**每日更新的大模型性价比排名 —— 帮你看清每美元能买到多少 AI 能力**

🌐 **在线访问：** [https://yyh-001.github.io/llm-value-rankings/](https://yyh-001.github.io/llm-value-rankings/)

[**English**](./README.md) · [**简体中文**](./README.zh-CN.md)

[![Live Demo](https://img.shields.io/badge/在线演示-live-6366f1?style=for-the-badge)](https://yyh-001.github.io/llm-value-rankings/)
[![GitHub Actions](https://img.shields.io/github/actions/workflow/status/yyh-001/llm-value-rankings/update-data.yml?style=for-the-badge&label=数据更新)](.github/workflows/update-data.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)

[🌐 在线访问](https://yyh-001.github.io/llm-value-rankings/) · [🐛 反馈问题](https://github.com/yyh-001/llm-value-rankings/issues) · [✨ 功能建议](https://github.com/yyh-001/llm-value-rankings/issues)

</div>

---

## 项目简介

LLM Value Rankings 综合以下三项指标，对 **300+ 大模型** 进行性价比排名：

- **能力** — [Artificial Analysis](https://artificialanalysis.ai) Intelligence Index（OpenRouter 内嵌基准）
- **速度** — 输出 Token 速度（tokens/s，各 Provider 按 uptime 加权平均）
- **价格** — [OpenRouter](https://openrouter.ai) 输入/输出混合均价，并支持 **19+ 个渠道** 的套餐/API 比价

除 OpenRouter 按量价外，站点每日自动同步 [Fei-Craft/real-api-pricing](https://github.com/Fei-Craft/real-api-pricing) 维护的订阅与官方 API 实测价（Claude、ChatGPT/OpenAI、Google AI、Command Code GOAT、OpenCode Go、GLM、Kimi、MiMo、阿里云百炼、Step Plan、Cursor、Devin、Factory Droid、Ollama、SuperGrok、OpenDesign Go、DeepSeek 等）以及 **IteraCompute** 免鉴权按量 API 价，在模型详情中带置信度标注并排展示；可开启 **「按最低渠道价排名」**，用各模型可获得的最低价重算性价比与排序。

每日自动更新，帮你快速找到**每美元能买到最多 AI 能力**的模型。

> 纯静态站点 · 零后端 · Fork 后开启 GitHub Pages 即可部署。

---

## 功能特性

| | 功能 | 说明 |
|:---:|------|------|
| 📊 | **智能排名** | `2^((能力 - 30) / 4) × 速度^0.45 / 价格`，低于 25 分不参与排名 |
| 💰 | **多渠道比价** | 每日自动同步 [real-api-pricing](https://github.com/Fei-Craft/real-api-pricing) 17+ 渠道、IteraCompute 与 OpenRouter，详情弹窗按最低价排序并标明置信度 |
| 🔄 | **最低渠道价排名** | 默认关闭：开启后用各模型最低渠道价重算性价比、价格列与排序（偏好会记住） |
| 📋 | **渠道一览** | 搜索栏旁可折叠查看当前收录的渠道数、套餐数与覆盖模型数 |
| 📉 | **帕累托前沿图** | Top 30 能力 vs 价格散点图；悬停显示该价格对应的渠道商 |
| 📈 | **较昨日变化** | 显示排名升降（`↑2` / `↓1` / `新`） |
| 🏅 | **Top 3 展示** | 首页突出性价比最高的三个模型 |
| 🔍 | **实时搜索** | 按模型名称或 ID 过滤 |
| 🌍 | **中英双语** | 界面一键切换中文 / English |
| 🌙 | **暗色模式** | 跟随系统偏好，支持手动切换 |
| 🎨 | **极简衬线美学** | 统一编辑风衬线排版，支持暖纸浅色 / 墨岩深色双主题 |
| ⭐ | **GitHub Star** | 右上角一键 Star |
| 📱 | **响应式布局** | 移动端卡片视图，桌面端表格视图 |
| 🤖 | **自动更新** | GitHub Actions 每日抓取最新数据 |

---

## 快速开始

### 本地预览

```bash
git clone https://github.com/yyh-001/llm-value-rankings.git
cd llm-value-rankings

python -m http.server 8080
# 或: npx serve .
```

浏览器访问 [http://localhost:8080](http://localhost:8080)。

### 部署到 GitHub Pages

1. Fork 本仓库
2. 进入 **Settings → Pages**
3. Source 选择 **Deploy from a branch**
4. Branch 选 `main`，目录选 **/ (root)**
5. 保存后访问 `https://<你的用户名>.github.io/llm-value-rankings/`

### 手动更新数据

```bash
pip install -r scripts/requirements.txt
python scripts/fetch_data.py
git add data/models.json data/rank_history.json data/coding_plans.json
git commit -m "chore: update model data"
git push
```

也可在 GitHub Actions 页面手动触发 **Update Model Data** 工作流。

---

## 计算方法

### 性价比公式

```
性价比 = 2^((能力 - 30) / 4) × 速度^0.45 / 价格
```

采用**指数能力权重**：AA 能力分每提升 **4 分**，能力价值翻倍——既保持高智商旗舰的区分度，又彻底脱离全库浮动均分漂移，避免 25 分附近断崖归零；速度取 `0.45` 次方温和加权，避免超高吞吐小模型压过旗舰。页面展示**原始**能力分，排序严格按公式原始值计算。

| 指标 | 来源 | 说明 |
|------|------|------|
| 能力评分 | OpenRouter 内嵌 AA `intelligence_index` | Artificial Analysis Intelligence Index，0–100 分 |
| 速度 | OpenRouter Endpoints API + RSC 页面爬取 | 各 Provider p50 吞吐（tok/s），按 uptime 加权平均 |
| 首字延迟 | OpenRouter Endpoints API | TTFT p50（秒），无数据时显示 — |
| 价格 | OpenRouter 与 [real-api-pricing](https://github.com/Fei-Craft/real-api-pricing) | Coding Agent 典型 token 结构有效综合价，覆盖 OpenRouter 及 18+ 渠道 |

### 对数百分制换算（15–100 分）

排序严格遵循公式原始值降序；展示分数采用 **对数刻度归一化至 15–100 分**（榜首固定 **100.0 分**），在跨渠道价格相差千倍时依然保持清晰的进度条区分度。

### 排除规则

以下模型不参与排名：

- 原始能力分 **低于 25 分**
- 缺失速度或价格数据
- 名称含 `distill` 的蒸馏模型

### 排名规则

- 仅收录**文本输出**的大语言模型（OpenRouter `output_modalities` 含 `image` 的生图模型会被排除）
- 仅对同时拥有能力评分与价格数据的模型排名
- 名称含 `distill` 的蒸馏模型不参与排名
- 按性价比分数降序排列

---

## 多渠道比价

主榜默认按 **OpenRouter 混合价** 计算性价比（可在搜索栏旁开启「按最低渠道价排名」）。

### 收录渠道（19 个）

| 来源 / 渠道 | 类型 | 说明 |
|-------------|------|------|
| **OpenRouter** | 按量 API | 来自 `models.json` 的 uptime 加权混合价 |
| **[real-api-pricing](https://github.com/Fei-Craft/real-api-pricing)**（17 个渠道） | 订阅摊薄 & 官方 API | 每日自动同步 Claude、ChatGPT/OpenAI、Google AI、Command Code GOAT、OpenCode Go、DeepSeek 官方 API、GLM Coding Plan、Kimi 会员、MiniMax、MiMo、阿里云百炼、Step Plan、Cursor、Devin、Factory Droid、Ollama、SuperGrok、OpenDesign Go 等，完整保留上游 `高 / 中 / 低` 置信度与署名 |
| **IteraCompute** | 按量 API | 免鉴权公开 `GET /v1/models` 文本模型定价，按 `USD_TO_CNY` 与 Agent token 结构折算 |

渠道价统一折算为等效综合价（界面支持 `/M` 与 `/亿` 切换），在模型详情中与 OpenRouter 价一并展示，**按最低价排序**。

### 匹配与范围

- 仅对 **已上榜**（有 `rank`）的模型挂载渠道价；各渠道模型 ID 经归一化与去重后严格匹配至主榜模型
- 数据由 `scripts/fetch_coding_plans.py` 每日自动生成至 `data/coding_plans.json`，并自带 `_vendor_cache` 兜底

---

## 项目结构

```
llm-value-rankings/
├── index.html                  # 主页面（极简衬线风）
├── css/style.css               # 样式（支持浅色 / 暗色模式）
├── js/
│   ├── app.js                  # 主逻辑（排名、渠道价、详情弹窗）
│   ├── pareto-chart.js         # 帕累托前沿图
│   └── i18n.js                 # 国际化
├── data/
│   ├── models.json             # 模型数据（自动更新）
│   ├── coding_plans.json       # 渠道套餐与按模型索引（自动更新）
│   └── rank_history.json       # 每日排名快照
├── scripts/
│   ├── fetch_data.py           # 模型数据抓取与排名计算
│   ├── fetch_coding_plans.py   # 渠道套餐爬取与匹配
│   ├── recalc_scores.py        # 离线重算性价比（不改速度）
│   └── requirements.txt
└── .github/workflows/
    └── update-data.yml         # 每日自动更新
```

---

## 数据来源

| 数据 | 来源 | 获取方式 |
|------|------|----------|
| 模型列表 & 价格 | [OpenRouter API](https://openrouter.ai/docs/api-reference/models/list-models) | REST API |
| 能力评分 | OpenRouter 内嵌 AA 基准 | 模型对象中的 `intelligence_index` 字段 |
| 速度 & 首字延迟 | [OpenRouter](https://openrouter.ai) | Endpoints API + RSC 页面爬取 |
| 渠道套餐价 | OpenCode / Command Code / OpenAI / DeepSeek 官方文档 | `fetch_coding_plans.py` 爬取与估算 |

---

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | HTML · CSS · 原生 JavaScript |
| 数据 | 静态 JSON |
| 更新 | Python 3.11 · GitHub Actions |
| 部署 | GitHub Pages |

无需构建步骤，无框架依赖，无数据库。

---

## 参与贡献

欢迎提交 Issue 和 Pull Request！常见贡献方向：

1. 补充 `scripts/fetch_data.py` 中的模型映射
2. 改进 UI / 国际化文案
3. 优化排名算法
4. 通过 [Issues](https://github.com/yyh-001/llm-value-rankings/issues) 反馈 Bug

```bash
# Fork → 创建分支 → 提交 → 发起 Pull Request
git checkout -b feat/your-feature
```

---

## 开源协议

[MIT](./LICENSE) © 2026
