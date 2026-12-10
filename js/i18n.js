/**
 * Internationalization (i18n) module
 * Supports Chinese (zh) and English (en)
 */

const translations = {
    zh: {
        // Header
        title: "大模型性价比排行榜",
        logo_sub: "2^((能力-30)/4) × 速度^0.45 / 价格",
        
        // Hero
        hero_badge: "实时数据 · 每日自动更新",
        hero_title: "找到最具性价比的 AI 模型",
        hero_desc: "基于 AA 综合能力指数、输出速度与价格，计算每美元获得的 AI 性价比",
        total_models: "收录模型",
        ranked_models: "已排名",
        avg_intelligence: "能力均分",
        last_updated: "更新时间",
        top_models: "性价比 Top 3",

        // Pareto chart
        pareto_badge: "Top 30",
        pareto_title: "能力与价格帕累托前沿",
        pareto_editorial_title: "能力评分 × 有效单价",
        pareto_desc: "AA 能力指数 ≥ 30 × 有效单价；对数轴越右越便宜，右上更优",
        pareto_legend_frontier: "帕累托前沿",
        pareto_legend_sub: "订阅套餐",
        pareto_legend_api: "按量 API",
        pareto_legend_filter_hint: "悬停聚焦 / 点击锁定该渠道",
        pareto_legend_top3: "Top 3",
        pareto_legend_rest: "#4–30",
        pareto_scope_all: "全部",
        pareto_snapshot: "数据快照",
        pareto_cheaper_right: "越右越便宜 →",
        pareto_billing_type: "计费方式",
        pareto_confidence: "数据置信度",
        confidence_high: "高",
        confidence_medium: "中",
        confidence_low: "低",
        confidence_tip_high: "高置信度：官方额度表或实测反推",
        confidence_tip_medium: "中置信度：官方倍率或多源交叉印证",
        confidence_tip_low: "低置信度：单源估算或跨档推算，仅供参考",
        supplier_rap_attribution: "订阅与官方渠道实测数据自动同步自",
        footer_sources_label: "数据来源：",
        pareto_zoom_in: "放大",
        pareto_zoom_out: "缩小",
        pareto_zoom_reset: "复位",
        pareto_export_png: "导出 PNG",
        pareto_footer_note: "对数价格轴（越右越便宜）· Coding Agent 典型 token 结构折算 · Ctrl+滚轮缩放 / 点击点位看详情",
        pareto_stats_mixed: "{subs} 个订阅位 / {apis} 个 API 位 / {frontier} 个前沿位",
        pareto_stats_api: "共 {total} 个模型 / {frontier} 个前沿位置",
        pareto_axis_intelligence: "AA 能力指数",
        pareto_axis_price_m: "混合价格 · ¥ / 百万 tokens",
        pareto_axis_price_100m: "混合价格 · ¥ / 亿 tokens",
        pareto_axis_speed: "输出速度 (tok/s)",
        pareto_better_corner_price: "右上更优 ↗",
        pareto_scroll_hint: "点击点位查看详情",
        pareto_axis_price_short_m: "价格 (¥/百万)",
        pareto_axis_price_short_100m: "价格 (¥/亿)",
        pareto_axis_price_min_m: "最低渠道价 · ¥ / 百万 tokens",
        pareto_axis_price_min_100m: "最低渠道价 · ¥ / 亿 tokens",
        pareto_axis_price_min_short_m: "最低渠道价 (¥/百万)",
        pareto_axis_price_min_short_100m: "最低渠道价 (¥/亿)",
        pareto_min_channel_badge: "最低渠道价",
        pareto_click_detail: "点击查看详情",
        
        // Filters
        search_placeholder: "搜索模型...",
        results_count: "共 {count} 个模型",
        no_results: "没有找到匹配的模型",
        min_channel_price_toggle: "按最低渠道价排名",
        min_channel_price_note: "性价比与价格列按各模型最低渠道价（含 OpenRouter）重算",
        channel_summary_toggle: "渠道",
        channel_summary_stats: "共 {channels} 个渠道 · {plans} 个套餐 · 覆盖 {models} 个上榜模型",
        channel_plan_count: "{count} 个套餐",
        price_unit_m: "/M",
        price_unit_100m: "/亿",
        price_unit_group_label: "价格单位",
        
        // Table
        th_rank: "排名",
        th_change: "较昨日",
        th_model: "模型",
        th_provider: "厂商",
        th_intelligence: "能力",
        th_speed: "速度",
        th_ttft: "首字延迟",
        th_price: "价格",
        th_value: "性价比",
        th_detail: "详情",
        loading: "加载中...",
        github_star: "Star",
        style_label: "风格",
        style_spacex: "SpaceX",
        style_editorial: "极简",
        style_classic: "经典",
        style_apple: "Apple",
        style_eva: "EVA",
        rank_new: "新",
        rank_change_hint: "较昨日排名变化",
        
        // Podium
        podium_intelligence: "能力",
        podium_speed: "速度",
        podium_price: "价格",
        
        // Methodology
        methodology_title: "计算方法",
        formula_label: "核心公式",
        formula: "性价比 = 2^((能力 - 30) / 4) × 速度^0.45 / 价格",
        formula_note: "指数能力权重：AA 能力分每提升 4 分，能力价值翻倍；速度取 0.45 次方避免极端吞吐主导",
        score_scale: "最终展示分按对数刻度映射至 15–100 分，榜首模型为 100 分（排序严格遵循原始值）",
        penalty_desc: "原始能力分低于 25 或缺失价格/速度的模型不参与排名",
        method_1_title: "能力评分",
        method_1: "Artificial Analysis Intelligence Index（OpenRouter）",
        method_2_title: "输出速度",
        method_2: "OpenRouter 各 Provider p50 吞吐 (tokens/s)，按 uptime 加权平均",
        method_3_title: "Token 价格",
        method_3: "OpenRouter 有效价：uptime 加权，按 Coding Agent 典型 token 结构（新输入 / 缓存 / 输出）加权",
        
        // Footer
        footer_text: "数据来源：OpenRouter",
        footer_auto: "本页面数据由GitHub Actions自动更新，无需人工维护",
        footer_site_pv: "总访问量",
        footer_site_uv: "访客数",
        version_label: "版本",
        card_tap_hint: "点击查看详情",
        
        // Messages
        data_error: "数据加载失败，请稍后再试",
        
        // Model details
        model_detail: "模型详情",
        context_window: "上下文窗口",
        input_price: "输入价格",
        output_price: "输出价格",
        cache_read_price: "缓存命中价",
        list_price: "挂牌综合价",
        blended_price: "有效综合价",
        peak_blended_price: "高峰综合价",
        off_peak_blended_price: "空闲综合价",
        cache_hit_note: "综合价按 OpenCode 观测的 Agent 典型 token 比例加权（新输入 / 缓存命中 / 输出）",
        pricing_channel: "价格渠道",
        pricing_source_note: "价格来自 {source} 官方定价，非 OpenRouter 转售",
        pricing_tod_note: "DeepSeek 官方 API 为峰谷定价（北京时间 9:00–12:00、14:00–18:00 为高峰，其余为空闲，空闲价为高峰半价）。排行采用 24 小时按时长加权均价。",
        value_rank: "性价比排名",
        detail_metrics: "核心指标",
        detail_about: "模型简介",

        // Supplier / coding plan pricing under each model
        supplier_pricing_title: "接入渠道价格排行",
        supplier_pricing_unit: "¥ / 百万 tokens · Agent token 结构 · 与有效综合价一致",
        supplier_pricing_note: "含 OpenRouter 按量价、官方 API 与 Coding Plan 订阅折算价",
        supplier_openrouter_plan: "API 按量",
        supplier_th_rank: "#",
        supplier_th_channel: "渠道 / 方案",
        supplier_th_price: "综合价",
        supplier_visit: "前往",
        openrouter_link: "在 OpenRouter 查看",
        openrouter_link_aria: "在 OpenRouter 打开此模型页面",
        tokens_unit: "tokens",
        per_million: "每百万",
    },
    en: {
        // Header
        title: "LLM Value Rankings",
        logo_sub: "2^((Intel-30)/4) × Speed^0.45 / Price",
        
        // Hero
        hero_badge: "Live Data · Updated Daily",
        hero_title: "Find the Best Value AI Models",
        hero_desc: "AI value per dollar from AA Intelligence Index, speed, and OpenRouter pricing",
        total_models: "Total Models",
        ranked_models: "Ranked",
        avg_intelligence: "Intel Avg",
        last_updated: "Last Updated",
        top_models: "Top 3 Value Models",

        // Pareto chart
        pareto_badge: "Top 30",
        pareto_title: "Intelligence vs Price Frontier",
        pareto_editorial_title: "Intelligence × Blended Price",
        pareto_desc: "AA Intelligence ≥ 30 × effective price; log axis cheaper → right, better ↗",
        pareto_legend_frontier: "Pareto frontier",
        pareto_legend_sub: "Subscription",
        pareto_legend_api: "Metered API",
        pareto_legend_filter_hint: "Hover to focus · click to isolate",
        pareto_legend_top3: "Top 3",
        pareto_legend_rest: "#4–30",
        pareto_scope_all: "All",
        pareto_snapshot: "Snapshot",
        pareto_cheaper_right: "Cheaper →",
        pareto_billing_type: "Billing",
        pareto_confidence: "Confidence",
        confidence_high: "High",
        confidence_medium: "Med",
        confidence_low: "Low",
        confidence_tip_high: "High confidence: official allowance table or direct measurement",
        confidence_tip_medium: "Medium confidence: official multiplier or corroborated sources",
        confidence_tip_low: "Low confidence: single-source estimate or cross-tier extrapolation",
        supplier_rap_attribution: "Channel measurements synced automatically from",
        footer_sources_label: "Data sources: ",
        pareto_zoom_in: "Zoom in",
        pareto_zoom_out: "Zoom out",
        pareto_zoom_reset: "Reset",
        pareto_export_png: "Export PNG",
        pareto_footer_note: "Log price axis (cheaper →) · Coding-agent token mix · Ctrl+wheel to zoom · click a point for details",
        pareto_stats_mixed: "{subs} subscription / {apis} API / {frontier} frontier",
        pareto_stats_api: "{total} models / {frontier} frontier",
        pareto_axis_intelligence: "AA Intelligence Index",
        pareto_axis_price_m: "Blended price · USD / M tokens",
        pareto_axis_price_100m: "Blended price · USD / 100M tokens",
        pareto_axis_speed: "Output speed (tok/s)",
        pareto_better_corner_price: "Better ↗",
        pareto_scroll_hint: "Tap a point for details",
        pareto_axis_price_short_m: "Price ($/M)",
        pareto_axis_price_short_100m: "Price ($/100M)",
        pareto_axis_price_min_m: "Lowest channel price · USD / M tokens",
        pareto_axis_price_min_100m: "Lowest channel price · USD / 100M tokens",
        pareto_axis_price_min_short_m: "Lowest channel ($/M)",
        pareto_axis_price_min_short_100m: "Lowest channel ($/100M)",
        pareto_min_channel_badge: "Lowest channel",
        pareto_click_detail: "Click for details",
        
        // Filters
        search_placeholder: "Search models...",
        results_count: "{count} models found",
        no_results: "No matching models found",
        min_channel_price_toggle: "Rank by lowest channel price",
        min_channel_price_note: "Value score and price use each model's lowest channel rate (incl. OpenRouter)",
        channel_summary_toggle: "Channels",
        channel_summary_stats: "{channels} channels · {plans} plans · {models} ranked models covered",
        channel_plan_count: "{count} plans",
        price_unit_m: "/M",
        price_unit_100m: "/100M",
        price_unit_group_label: "Price unit",
        
        // Table
        th_rank: "Rank",
        th_change: "Δ Day",
        th_model: "Model",
        th_provider: "Provider",
        th_intelligence: "Intel",
        th_speed: "Speed",
        th_ttft: "TTFT",
        th_price: "Price",
        th_value: "Value",
        th_detail: "Detail",
        loading: "Loading...",
        github_star: "Star",
        style_label: "Style",
        style_spacex: "SpaceX",
        style_editorial: "Minimal",
        style_classic: "Classic",
        style_apple: "Apple",
        style_eva: "EVA",
        rank_new: "NEW",
        rank_change_hint: "Rank change vs yesterday",
        
        // Podium
        podium_intelligence: "Intel",
        podium_speed: "Speed",
        podium_price: "Price",
        
        // Methodology
        methodology_title: "Methodology",
        formula_label: "Core Formula",
        formula: "Value = 2^((Intel - 30) / 4) × Speed^0.45 / Price",
        formula_note: "Exponential capability: every +4 AA points doubles value; speed^0.45 tempers throughput outliers",
        score_scale: "Display scores use a log10 scale mapped to 15–100 (top model = 100; ranking uses exact raw values)",
        penalty_desc: "Excluded if raw intelligence < 25 or missing speed/pricing data",
        method_1_title: "Intelligence",
        method_1: "Artificial Analysis Intelligence Index (via OpenRouter)",
        method_2_title: "Output Speed",
        method_2: "OpenRouter provider p50 throughput (tokens/s), uptime-weighted average",
        method_3_title: "Token Price",
        method_3: "OpenRouter effective price: uptime-weighted, coding-agent token mix (fresh in / cache / out)",
        
        // Footer
        footer_text: "Data sources: OpenRouter",
        footer_auto: "This page is automatically updated by GitHub Actions",
        footer_site_pv: "Total visits",
        footer_site_uv: "Unique visitors",
        version_label: "Version",
        card_tap_hint: "Tap for details",
        
        // Messages
        data_error: "Failed to load data. Please try again later.",
        
        // Model details
        model_detail: "Model Details",
        context_window: "Context Window",
        input_price: "Input Price",
        output_price: "Output Price",
        cache_read_price: "Cache Read Price",
        list_price: "List Blended Price",
        blended_price: "Effective Blended Price",
        peak_blended_price: "Peak Blended Price",
        off_peak_blended_price: "Off-Peak Blended Price",
        cache_hit_note: "Blended price uses OpenCode-observed agent token mix (fresh input / cache / output)",
        pricing_channel: "Pricing Channel",
        pricing_source_note: "Pricing from {source} official API, not OpenRouter resell",
        pricing_tod_note: "DeepSeek official API uses peak/off-peak pricing (peak 09:00–12:00 and 14:00–18:00 Beijing time; off-peak is half of peak). Rankings use a 24-hour time-weighted average.",
        value_rank: "Value Rank",
        detail_metrics: "Key Metrics",
        detail_about: "About",

        supplier_pricing_title: "Channel pricing",
        supplier_pricing_unit: "¥ / M tokens · agent token mix · effective blended price",
        supplier_pricing_note: "OpenRouter pay-as-you-go, official API, and coding-plan rates",
        supplier_openrouter_plan: "Pay-as-you-go API",
        supplier_th_rank: "#",
        supplier_th_channel: "Channel / plan",
        supplier_th_price: "Blended",
        supplier_visit: "Visit",
        openrouter_link: "View on OpenRouter",
        openrouter_link_aria: "Open this model on OpenRouter",
        tokens_unit: "tokens",
        per_million: "per million",
    }
};

class I18n {
    constructor() {
        this.currentLang = localStorage.getItem('lang') || 'zh';
        this.listeners = [];
    }

    t(key, vars) {
        const lang = translations[this.currentLang];
        let text = lang[key] || key;
        if (vars) {
            for (const [k, v] of Object.entries(vars)) {
                text = text.replace(`{${k}}`, v);
            }
        }
        return text;
    }

    setLang(lang) {
        this.currentLang = lang;
        localStorage.setItem('lang', lang);
        this.updateDOM();
        this.listeners.forEach(cb => cb(lang));
    }

    toggleLang() {
        const newLang = this.currentLang === 'zh' ? 'en' : 'zh';
        this.setLang(newLang);
        return newLang;
    }

    onLangChange(callback) {
        this.listeners.push(callback);
    }

    updateDOM() {
        // Update text content
        document.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.getAttribute('data-i18n');
            el.textContent = this.t(key);
        });

        // Update placeholders
        document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            const key = el.getAttribute('data-i18n-placeholder');
            el.placeholder = this.t(key);
        });

        // Update titles
        document.querySelectorAll('[data-i18n-title]').forEach(el => {
            const key = el.getAttribute('data-i18n-title');
            el.title = this.t(key);
        });

        // Update HTML lang attribute
        document.documentElement.lang = this.currentLang === 'zh' ? 'zh-CN' : 'en';
    }

    init() {
        this.updateDOM();
        
        // Setup language toggle button
        const langToggle = document.getElementById('lang-toggle');
        const langLabel = document.getElementById('lang-label');
        
        if (langLabel) {
            langLabel.textContent = this.currentLang === 'zh' ? 'EN' : '中';
        }
        
        if (langToggle) {
            langToggle.addEventListener('click', () => {
                const newLang = this.toggleLang();
                langLabel.textContent = newLang === 'zh' ? 'EN' : '中';
            });
        }
    }
}

// Export singleton
window.i18n = new I18n();
