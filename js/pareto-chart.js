/**
 * Editorial Pareto frontier chart (Intelligence vs Blended Price).
 * Inspired by Fei-Craft/real-api-pricing (MIT):
 * - Reversed log price axis (cheaper to the right, better toward top-right)
 * - Clean 1/2/5 log ticks in the active currency & unit
 * - Distinct point encoding: solid rounded squares (subscription) vs hollow diamonds (metered API)
 * - Collision-avoiding 3-line frontier callouts with quadratic Bezier leaders
 * - Interactive channel/provider legend isolation, zoom/pan, and 2x PNG export
 */
(function () {
    const TOP_N = 30;
    const MIN_CHART_INTELLIGENCE = 30;
    const MOBILE_BREAKPOINT = 768;
    const USD_TO_CNY = 7.25;

    // Perceptually separated palette (adapted from real-api-pricing channel-colors.json, MIT)
    const CHANNEL_COLORS = {
        openai: '#16A34A',
        anthropic: '#CC5A2E',
        google: '#84CC16',
        deepseek: '#4D6BFE',
        minimax: '#E2167E',
        xiaomi: '#FF8A00',
        'z-ai': '#1E1E1E',
        zhipu: '#1E1E1E',
        moonshotai: '#0EA5E9',
        kimi: '#0EA5E9',
        qwen: '#C0142F',
        alibaba: '#C0142F',
        'x-ai': '#9333EA',
        meta: '#2563EB',
        stepfun: '#06B6D4',
        tencent: '#0284C7',
        baidu: '#3B82F6',
        inclusionai: '#14B8A6',
        thinkingmachines: '#8B5CF6',
        amazon: '#D97706',
        mistralai: '#F97316',
        opencode: '#0F766E',
        commandcode: '#C084FC',
        openrouter: '#64748B',
        iteracompute: '#0891B2',
        cursor: '#EAB308',
        devin: '#71717A',
        factory: '#2563EB',
        ollama: '#EC4899',
        opendesign: '#087599',
    };

    const PROVIDER_DISPLAY_NAMES = {
        openai: 'OpenAI',
        anthropic: 'Claude',
        google: 'Google',
        deepseek: 'DeepSeek',
        minimax: 'MiniMax',
        xiaomi: 'Xiaomi',
        'z-ai': 'GLM',
        zhipu: 'GLM',
        moonshotai: 'Kimi',
        kimi: 'Kimi',
        qwen: 'Qwen',
        alibaba: '阿里云百炼',
        'x-ai': 'xAI',
        meta: 'Meta',
        stepfun: 'StepFun',
        tencent: 'Tencent',
        baidu: 'Baidu',
        inclusionai: 'InclusionAI',
        thinkingmachines: 'Thinking',
        amazon: 'Amazon',
        mistralai: 'Mistral',
        opencode: 'OpenCode Go',
        commandcode: 'Command Code',
        openrouter: 'OpenRouter',
        iteracompute: 'IteraCompute',
        cursor: 'Cursor',
        devin: 'Devin',
        factory: 'Factory Droid',
        ollama: 'Ollama',
        opendesign: 'OpenDesign Go',
    };

    const FALLBACK_COLOR = '#8A94A6';
    const MANTISSAS = [[1], [1, 3], [1, 2, 5], [1, 2, 3, 5], [1, 2, 3, 4, 5, 6, 7, 8, 9]];
    const SANS_FONT = "'Newsreader', 'Noto Serif SC', Georgia, 'Songti SC', serif";
    const SERIF_FONT = "'Newsreader', 'Noto Serif SC', Georgia, 'Songti SC', serif";
    const MONO_FONT = "'JetBrains Mono', ui-monospace, 'SFMono-Regular', monospace";

    let allModelsCache = [];
    let chartModels = [];
    let chartOptions = {};
    let scopeMode = 'top30'; // 'top30' | 'all'
    let viewWindow = null; // { xl, xr, yb, yt } in log10(priceUsd) and linear score
    let homeWindow = null;
    let lockedGroup = null;
    let hoveredGroup = null;
    let hoveredPointId = null;
    let isDragging = false;
    let dragStart = null;
    let didPan = false;
    let lastScene = null;
    let measureCtx = null;
    let elements = {};

    function t(key, vars) {
        return window.i18n?.t(key, vars) || key;
    }

    function isMobile() {
        return window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`).matches;
    }

    function isZh() {
        return window.i18n?.currentLang !== 'en';
    }

    function isDark() {
        return document.documentElement.getAttribute('data-theme') === 'dark';
    }

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    // ---- Colour & WCAG luminance helpers ----
    function hexToRgb(hex) {
        const clean = hex.replace('#', '');
        const n = parseInt(clean, 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function rgbToHex(rgb) {
        return '#' + rgb
            .map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0'))
            .join('');
    }

    function mixColor(a, b, ratio) {
        const ra = hexToRgb(a);
        const rb = hexToRgb(b);
        return rgbToHex(ra.map((v, i) => v + (rb[i] - v) * ratio));
    }

    function luminance(hex) {
        const [r, g, b] = hexToRgb(hex).map((v) => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.722 * b;
    }

    function dotPalette(color, dark) {
        const base = color || FALLBACK_COLOR;
        const fill = dark && luminance(base) < 0.035 ? '#E2E8F0' : base;
        const stroke = dark
            ? mixColor(fill, '#FFFFFF', 0.32)
            : mixColor(fill, '#000000', luminance(fill) > 0.48 ? 0.38 : 0.24);
        return { fill, stroke };
    }

    function themeTokens(dark) {
        if (dark) {
            return {
                outerBg: '#151920',
                surface: '#0F1217',
                surfaceBorder: '#262C35',
                ink: '#EFECE5',
                text: '#A6ACA4',
                muted: '#707770',
                grid: '#1E242D',
                gridMajor: '#2A323F',
                axis: '#39424F',
                frontier: '#EFECE5',
                leader: '#586475',
                labelHalo: '#0F1217',
                accentBrush: '#7FD4C2',
                accentBrushOpacity: 0.22,
                serifInk: '#D8F3EC',
                badgeBg: '#0F1217',
                topBadgeBg: '#1D222B',
            };
        }
        return {
            outerBg: '#F5F2EB',
            surface: '#FFFFFF',
            surfaceBorder: '#E5E2DA',
            ink: '#1C211E',
            text: '#586159',
            muted: '#8A9188',
            grid: '#ECE9E2',
            gridMajor: '#DFDCD3',
            axis: '#D4D0C6',
            frontier: '#2B332E',
            leader: '#B5BDB3',
            labelHalo: '#FFFFFF',
            accentBrush: '#9FDDD0',
            accentBrushOpacity: 0.58,
            serifInk: '#27413B',
            badgeBg: '#FFFFFF',
            topBadgeBg: '#FAF8F4',
        };
    }

    // ---- Price & unit helpers ----
    function getPriceUnitScale() {
        return typeof window.getPriceUnitScale === 'function' ? window.getPriceUnitScale() : 1;
    }

    function getPriceUnitSuffix() {
        return typeof window.getPriceUnitSuffix === 'function' ? window.getPriceUnitSuffix() : '/M';
    }

    function getDisplayFactor() {
        return (isZh() ? USD_TO_CNY : 1) * getPriceUnitScale();
    }

    function formatDisplayNumber(val) {
        const prefix = isZh() ? '¥' : '$';
        if (val >= 1000) return prefix + Math.round(val).toLocaleString('en-US');
        if (val >= 100) return prefix + Number(val.toPrecision(3)).toString();
        if (val >= 1) return prefix + Number(val.toPrecision(3)).toString();
        const digits = Math.min(6, Math.max(2, -Math.floor(Math.log10(val)) + 2));
        return prefix + val.toFixed(digits).replace(/\.?0+$/, '');
    }

    function formatChartPrice(usd, withUnit) {
        const val = Number(usd) * getDisplayFactor();
        if (!Number.isFinite(val) || val <= 0) return '—';
        const num = formatDisplayNumber(val);
        return withUnit ? `${num}${getPriceUnitSuffix()}` : num;
    }

    function getXAxisLabel(mobile) {
        if (typeof window.getPriceUnitChartAxisLabel === 'function') {
            return window.getPriceUnitChartAxisLabel(mobile);
        }
        return t(mobile ? 'pareto_axis_price_short_m' : 'pareto_axis_price_m');
    }

    function cleanModelName(name, maxLen) {
        const cleaned = (name || '').replace(/^[^:]+:\s*/, '').trim();
        if (!maxLen || cleaned.length <= maxLen) return cleaned;
        return `${cleaned.slice(0, maxLen - 1)}…`;
    }

    function modelProviderKey(model) {
        return String(model?.id || '').split('/')[0].toLowerCase() || 'other';
    }

    // ---- Data preparation ----
    function getPoolModels(allModels) {
        const pool = (allModels || []).filter((m) => (
            m.rank != null
            && m.intelligence_score != null
            && m.intelligence_score >= MIN_CHART_INTELLIGENCE
        ));

        const sorted = chartOptions.useMinChannelPrice && typeof window.getAdjustedRawValueScore === 'function'
            ? [...pool].sort((a, b) => window.getAdjustedRawValueScore(b) - window.getAdjustedRawValueScore(a))
            : [...pool].sort((a, b) => a.rank - b.rank);

        if (scopeMode === 'top30') {
            return sorted.slice(0, TOP_N);
        }
        return sorted;
    }

    function compactPlanLabel(providerDisplay, planName) {
        if (!planName) return providerDisplay || 'OpenRouter';
        const pDisp = String(providerDisplay || '').trim();
        const pPlan = String(planName).trim();
        if (!pDisp) return pPlan;
        if (pDisp.toLowerCase() === pPlan.toLowerCase()) return pDisp;
        if (pDisp.toLowerCase() === 'opencode go') return 'OpenCode Go';
        // Plans like "GOAT · Claude Sonnet 5.5" repeat model name after ·
        const tierPart = pPlan.split(/\s*[·•]\s*/)[0].trim();
        if (tierPart && tierPart.toLowerCase() !== pDisp.toLowerCase()) {
            const combined = `${pDisp} · ${tierPart}`;
            return combined.length <= 26 ? combined : tierPart;
        }
        return pDisp;
    }

    function buildPoints(models) {
        const minChannelMode = Boolean(chartOptions.useMinChannelPrice);
        return models.map((model, index) => {
            const cheapest = minChannelMode && typeof window.getCheapestSupplierEntry === 'function'
                ? window.getCheapestSupplierEntry(model)
                : null;
            const priceUsd = minChannelMode && typeof window.getMinChannelPriceUsd === 'function'
                ? (window.getMinChannelPriceUsd(model) ?? model.pricing?.blended ?? 0)
                : (model.pricing?.blended ?? 0);

            const rank = minChannelMode && typeof window.getAdjustedRawValueScore === 'function'
                ? index + 1
                : model.rank;

            const billing = cheapest?.type === 'subscription' ? 'subscription' : 'api';
            const modelProv = modelProviderKey(model);
            const groupKey = minChannelMode
                ? (cheapest?.provider || 'openrouter').toLowerCase()
                : modelProv;
            const groupLabel = minChannelMode
                ? (cheapest?.provider_display || PROVIDER_DISPLAY_NAMES[groupKey] || 'OpenRouter')
                : (PROVIDER_DISPLAY_NAMES[modelProv] || modelProv);

            const channelFull = typeof window.getChartPriceSupplierLabel === 'function'
                ? window.getChartPriceSupplierLabel(model, minChannelMode)
                : (cheapest ? [cheapest.provider_display, cheapest.plan].filter(Boolean).join(' · ') : 'OpenRouter');

            const calloutSub = minChannelMode
                ? (cheapest
                    ? (cheapest.provider === 'openrouter'
                        ? 'OpenRouter · API'
                        : compactPlanLabel(cheapest.provider_display, cheapest.plan))
                    : 'OpenRouter · API')
                : (rank <= 3 ? `#${rank} · ${groupLabel}` : groupLabel);

            return {
                id: model.id,
                model,
                rank,
                x: Math.max(Number(priceUsd) || 0, 1e-5),
                y: Number(model.intelligence_score),
                billing,
                groupKey,
                groupLabel,
                color: CHANNEL_COLORS[groupKey] || CHANNEL_COLORS[modelProv] || FALLBACK_COLOR,
                channelFull,
                confidence: cheapest?.confidence || null,
                calloutSub: calloutSub.length > 26 ? `${calloutSub.slice(0, 24)}…` : calloutSub,
                priceLabel: formatChartPrice(priceUsd, true),
            };
        }).filter((p) => Number.isFinite(p.x) && p.x > 0 && Number.isFinite(p.y));
    }

    function computeFrontier(points) {
        // Ascending by price (cheapest first), breaking ties by highest intelligence
        const sorted = [...points].sort((a, b) => (a.x - b.x) || (b.y - a.y));
        const frontier = [];
        let maxY = -Infinity;
        for (const p of sorted) {
            if (p.y > maxY) {
                frontier.push(p);
                maxY = p.y;
            }
        }
        return frontier;
    }

    // ---- Coordinate math (reversed log X: xl > xr) ----
    function computeHomeView(points) {
        if (!points.length) return { xl: 0, xr: -3, yb: 25, yt: 70 };
        const lxs = points.map((p) => Math.log10(p.x));
        const ys = points.map((p) => p.y);
        const lo = Math.min(...lxs);
        const hi = Math.max(...lxs);
        const xPad = Math.max((hi - lo) * 0.13, 0.26);
        const yMin = Math.min(...ys);
        const yMax = Math.max(...ys);
        const ySpan = Math.max(yMax - yMin, 8);
        return {
            xl: hi + xPad,
            xr: lo - xPad,
            yb: Math.floor((yMin - Math.max(ySpan * 0.18, 5)) / 5) * 5,
            yt: Math.ceil((yMax + Math.max(ySpan * 0.24, 7)) / 5) * 5,
        };
    }

    function xPixel(v, box, priceUsd) {
        return box.left + ((v.xl - Math.log10(Math.max(priceUsd, 1e-9))) / (v.xl - v.xr)) * box.width;
    }

    function yPixel(v, box, score) {
        return box.bottom - ((score - v.yb) / (v.yt - v.yb)) * box.height;
    }

    function inBox(box, x, y, pad = 0) {
        return x >= box.left - pad && x <= box.right + pad && y >= box.top - pad && y <= box.bottom + pad;
    }

    function isZoomed() {
        if (!viewWindow || !homeWindow) return false;
        const eps = 1e-4;
        return Math.abs(viewWindow.xl - homeWindow.xl) > eps
            || Math.abs(viewWindow.xr - homeWindow.xr) > eps
            || Math.abs(viewWindow.yb - homeWindow.yb) > eps
            || Math.abs(viewWindow.yt - homeWindow.yt) > eps;
    }

    function scaleRange(start, end, fraction, factor) {
        const anchor = start + (end - start) * fraction;
        return [
            anchor + (start - anchor) * factor,
            anchor + (end - anchor) * factor,
        ];
    }

    function zoomAt(v, box, px, py, factor) {
        const fx = (px - box.left) / box.width;
        const fy = (box.bottom - py) / box.height;
        const [xl, xr] = scaleRange(v.xl, v.xr, fx, factor);
        const [yb, yt] = scaleRange(v.yb, v.yt, fy, factor);
        if (xl - xr < 0.15 || xl - xr > 10 || yt - yb < 3 || yt - yb > 150) return v;
        return { xl, xr, yb, yt };
    }

    function panBy(v, box, dx, dy) {
        const sx = ((v.xl - v.xr) / box.width) * dx;
        const sy = ((v.yt - v.yb) / box.height) * dy;
        return { xl: v.xl + sx, xr: v.xr + sx, yb: v.yb + sy, yt: v.yt + sy };
    }

    // ---- Clean 1-2-5 log ticks in active display currency/unit ----
    function computePriceTicks(v, box, minGap) {
        const factor = getDisplayFactor();
        const logFactor = Math.log10(factor);
        const dispLo = Math.min(v.xl, v.xr) + logFactor;
        const dispHi = Math.max(v.xl, v.xr) + logFactor;
        const perDecade = box.width / Math.max(dispHi - dispLo, 1e-9);

        const build = (mantissas, decadeStep = 1) => {
            const out = [];
            for (let d = Math.floor(dispLo) - 1; d <= Math.ceil(dispHi) + 1; d++) {
                if (mantissas.length === 1 && ((d % decadeStep) + decadeStep) % decadeStep !== 0) continue;
                for (const k of mantissas) {
                    const dispVal = k * (10 ** d);
                    const lv = Math.log10(dispVal);
                    if (lv < dispLo + 0.01 || lv > dispHi - 0.01) continue;
                    const usdVal = dispVal / factor;
                    out.push({
                        pos: xPixel(v, box, usdVal),
                        label: formatDisplayNumber(dispVal),
                        major: k === 1,
                    });
                }
            }
            return out.sort((a, b) => a.pos - b.pos);
        };

        let best = build([1]);
        for (const m of MANTISSAS) {
            const tight = Math.min(...m.map((k, i) => Math.log10((m[i + 1] ?? 10) / k)));
            if (tight * perDecade >= minGap) best = build(m);
        }
        if (perDecade < minGap) {
            best = build([1], Math.ceil(minGap / perDecade));
        }
        return best;
    }

    function niceStep(span, count) {
        const raw = span / Math.max(count, 1);
        const mag = 10 ** Math.floor(Math.log10(raw));
        const norm = raw / mag;
        const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
        return nice * mag;
    }

    function computeScoreTicks(v, box) {
        const count = Math.max(3, Math.round(box.height / 58));
        const step = niceStep(v.yt - v.yb, count);
        const out = [];
        for (let s = Math.ceil(v.yb / step) * step; s <= v.yt + 1e-9; s += step) {
            const clean = Math.abs(s) < 1e-9 ? 0 : Math.round(s * 100) / 100;
            out.push({ pos: yPixel(v, box, clean), label: String(clean) });
        }
        return out;
    }

    // ---- Text measurement & collision-avoiding 3-line frontier callouts ----
    function measureTextWidth(text, fontSize, weight, fontFamily) {
        if (!measureCtx && typeof document !== 'undefined') {
            measureCtx = document.createElement('canvas').getContext('2d');
        }
        if (measureCtx) {
            measureCtx.font = `${weight || 400} ${fontSize}px ${fontFamily || SANS_FONT}`;
            return measureCtx.measureText(String(text)).width;
        }
        return [...String(text)].reduce((acc, ch) => acc + (ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.58), 0);
    }

    function rectsOverlap(a, b, pad = 0) {
        return a.left < b.right + pad && a.right > b.left - pad
            && a.top < b.bottom + pad && a.bottom > b.top - pad;
    }

    function segmentHitsRect(a, b, r) {
        const steps = 20;
        for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            const x = a.x + (b.x - a.x) * u;
            const y = a.y + (b.y - a.y) * u;
            if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
        }
        return false;
    }

    function segmentsCross(a1, a2, b1, b2) {
        const side = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
        return side(a1, a2, b1) * side(a1, a2, b2) < 0 && side(b1, b2, a1) * side(b1, b2, a2) < 0;
    }

    function buildLeaderCurve(px, py, rect, radius) {
        // Connect from frontier badge outer edge to the nearest point on the label block
        const cx = Math.min(Math.max(px, rect.left - 4), rect.right + 4);
        const cy = Math.min(Math.max(py, rect.top - 2), rect.bottom + 2);
        const dx = cx - px;
        const dy = cy - py;
        const dist = Math.hypot(dx, dy);
        if (dist <= radius + 3) return null;

        const sx = px + (dx / dist) * (radius + 2);
        const sy = py + (dy / dist) * (radius + 2);
        const ex = cx;
        const ey = cy;
        // Subtle vertical-first elbow like real-api-pricing editorial leaders
        const ctrlX = sx;
        const ctrlY = sy + (ey - sy) * 0.72;
        return {
            start: { x: sx, y: sy },
            ctrl: { x: ctrlX, y: ctrlY },
            end: { x: ex, y: ey },
            d: `M${sx.toFixed(1)},${sy.toFixed(1)} Q${ctrlX.toFixed(1)},${ctrlY.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`,
        };
    }

    function placeFrontierCallouts(frontier, allPoints, v, box, frontierSegs, mobile) {
        const placed = [];
        const placedRects = [];
        const placedLeaders = [];

        const titleSize = mobile ? 11.5 : 13.5;
        const subSize = mobile ? 9.5 : 10.5;
        const priceSize = mobile ? 10.5 : 12;
        const lineH = mobile ? 14 : 17;

        const markers = allPoints.map((p) => ({
            id: p.id,
            x: xPixel(v, box, p.x),
            y: yPixel(v, box, p.y),
            r: frontier.some((f) => f.id === p.id) ? 14 : 6,
            isFrontier: frontier.some((f) => f.id === p.id),
        }));

        // Process frontier left-to-right (highest score to cheapest)
        const ordered = [...frontier].reverse();
        const dirs = [
            { dx: 0, dy: -1, anchor: 'middle' },
            { dx: 0.15, dy: -1, anchor: 'end' },
            { dx: -0.15, dy: -1, anchor: 'start' },
            { dx: 0.55, dy: -0.95, anchor: 'start' },
            { dx: -0.55, dy: -0.95, anchor: 'end' },
            { dx: 0.95, dy: -0.4, anchor: 'start' },
            { dx: -0.95, dy: -0.4, anchor: 'end' },
            { dx: 0, dy: 1, anchor: 'middle' },
            { dx: 0.15, dy: 1, anchor: 'end' },
            { dx: -0.15, dy: 1, anchor: 'start' },
            { dx: 0.55, dy: 0.95, anchor: 'start' },
            { dx: -0.55, dy: 0.95, anchor: 'end' },
            { dx: 1, dy: 0.25, anchor: 'start' },
            { dx: -1, dy: 0.25, anchor: 'end' },
        ];
        const rings = mobile ? [22, 38, 56, 76] : [24, 42, 64, 90, 118];

        for (const pt of ordered) {
            const px = xPixel(v, box, pt.x);
            const py = yPixel(v, box, pt.y);
            if (!inBox(box, px, py, 2)) continue;

            const line1 = cleanModelName(pt.model.name, mobile ? 16 : 26);
            const line2 = mobile ? '' : pt.calloutSub;
            const line3 = pt.priceLabel;

            const w1 = measureTextWidth(line1, titleSize, 600, SANS_FONT);
            const w2 = line2 ? measureTextWidth(line2, subSize, 400, SANS_FONT) : 0;
            const w3 = measureTextWidth(line3, priceSize, 500, MONO_FONT);
            const blockW = Math.max(w1, w2, w3) + 8;
            const linesCount = line2 ? 3 : 2;
            const blockH = titleSize + (linesCount - 1) * lineH + 7;

            let best = null;
            let bestCost = Infinity;

            for (const dist of rings) {
                for (const dir of dirs) {
                    // Anchor block cleanly above or below depending on direction
                    const bx = px + dir.dx * dist;
                    const by = py + dir.dy * dist;

                    let left;
                    if (dir.anchor === 'start') left = bx;
                    else if (dir.anchor === 'end') left = bx - blockW;
                    else left = bx - blockW / 2;

                    const top = dir.dy < 0 ? by - blockH : (dir.dy > 0.35 ? by : by - blockH / 2);
                    const rect = {
                        left,
                        top,
                        right: left + blockW,
                        bottom: top + blockH,
                    };

                    let cost = dist * 0.65 + dist * dist * 0.007;

                    // Hard boundary walls: never clip card edges or dip onto X-axis ticks
                    const padTop = box.top - 16;
                    const padBottom = box.bottom - 12;
                    const padLeft = box.left + 6;
                    const padRight = box.right - 6;
                    if (rect.left < padLeft) cost += 50000 + (padLeft - rect.left) * 50;
                    if (rect.right > padRight) cost += 50000 + (rect.right - padRight) * 50;
                    if (rect.top < padTop) cost += 50000 + (padTop - rect.top) * 50;
                    if (rect.bottom > padBottom) cost += 50000 + (rect.bottom - padBottom) * 50;

                    // Avoid overlapping already placed callouts
                    for (const prev of placedRects) {
                        if (rectsOverlap(rect, prev, 10)) {
                            cost += 3400;
                        }
                    }

                    // Avoid covering markers
                    for (const m of markers) {
                        const mRect = { left: m.x - m.r, right: m.x + m.r, top: m.y - m.r, bottom: m.y + m.r };
                        if (rectsOverlap(rect, mRect, 4)) {
                            cost += m.isFrontier ? 2000 : 320;
                        }
                    }

                    // Avoid sitting on frontier polyline
                    for (const [s1, s2] of frontierSegs) {
                        if (segmentHitsRect(s1, s2, rect)) {
                            cost += 520;
                        }
                    }

                    const leader = buildLeaderCurve(px, py, rect, mobile ? 10 : 12);
                    if (leader) {
                        const leaderLen = Math.hypot(leader.end.x - leader.start.x, leader.end.y - leader.start.y);
                        cost += leaderLen * 0.5;
                        for (const prevL of placedLeaders) {
                            if (segmentsCross(leader.start, leader.end, prevL.start, prevL.end)) {
                                cost += 650;
                            }
                        }
                        // Avoid leader crossing through another frontier marker
                        for (const m of markers) {
                            if (m.id === pt.id || !m.isFrontier) continue;
                            const mRect = { left: m.x - 10, right: m.x + 10, top: m.y - 10, bottom: m.y + 10 };
                            if (segmentHitsRect(leader.start, leader.end, mRect)) {
                                cost += 900;
                            }
                        }
                    }

                    // Slight preference for placing callouts above the frontier line (cleaner open sky)
                    if (dir.dy < 0) cost -= 12;

                    if (cost < bestCost) {
                        bestCost = cost;
                        best = {
                            pt,
                            px,
                            py,
                            anchor: dir.anchor,
                            textX: dir.anchor === 'start' ? rect.left : (dir.anchor === 'end' ? rect.right : (rect.left + rect.right) / 2),
                            topY: rect.top,
                            rect,
                            leader,
                            line1,
                            line2,
                            line3,
                            titleSize,
                            subSize,
                            priceSize,
                            lineH,
                        };
                    }
                }
            }

            if (best) {
                placed.push(best);
                placedRects.push(best.rect);
                if (best.leader) placedLeaders.push(best.leader);
            }
        }
        return placed;
    }

    // ---- Layout sizing ----
    function getContainerWidth() {
        if (!elements.wrap) return 960;
        const candidates = [
            elements.wrap.clientWidth,
            elements.section?.clientWidth ? elements.section.clientWidth - 48 : 0,
        ];
        for (const w of candidates) {
            if (w > 100) return w;
        }
        return Math.min(1120, Math.max(360, window.innerWidth - 48));
    }

    function getChartGeometry() {
        const width = Math.max(320, Math.round(getContainerWidth()));
        const mobile = isMobile();
        const height = mobile
            ? Math.max(390, Math.min(480, Math.round(width * 0.92)))
            : Math.max(430, Math.min(540, Math.round(width * 0.45)));
        const pad = mobile
            ? { left: 46, right: 18, top: 34, bottom: 56 }
            : { left: 62, right: 32, top: 44, bottom: 62 };
        const box = {
            left: pad.left,
            top: pad.top,
            right: width - pad.right,
            bottom: height - pad.bottom,
            width: Math.max(60, width - pad.left - pad.right),
            height: Math.max(60, height - pad.top - pad.bottom),
        };
        return { width, height, mobile, box };
    }

    // ---- SVG Point Renderer ----
    function renderMarkerSvg(pt, isFrontier, dark, colors, mobile) {
        const dp = dotPalette(pt.color, dark);
        const isSub = pt.billing === 'subscription';
        const isTop3 = pt.rank <= 3;

        if (isFrontier) {
            if (isSub) {
                const half = mobile ? 8.5 : 10;
                const inner = mobile ? 3 : 3.7;
                return `
                    <rect x="${-half}" y="${-half}" width="${half * 2}" height="${half * 2}" rx="5.5" fill="${colors.badgeBg}" stroke="${dp.fill}" stroke-width="1.6" />
                    <circle r="${inner}" fill="${dp.fill}" />
                `;
            }
            const d = mobile ? 9.5 : 11;
            const inner = mobile ? 3.2 : 4;
            return `
                <path d="M0 ${-d} L${d} 0 L0 ${d} L${-d} 0 Z" fill="${colors.badgeBg}" stroke="${dp.fill}" stroke-width="1.6" />
                <path d="M0 ${-inner} L${inner} 0 L0 ${inner} L${-inner} 0 Z" fill="${dp.fill}" />
            `;
        }

        const topRing = isTop3
            ? `<circle r="${mobile ? 8 : 8.5}" fill="none" stroke="${pt.rank === 1 ? '#eab308' : (pt.rank === 2 ? '#94a3b8' : '#d97706')}" stroke-width="1.25" stroke-dasharray="2.5 2" opacity="0.85" />`
            : '';

        if (isSub) {
            const half = mobile ? 4 : 3.8;
            return `${topRing}<rect x="${-half}" y="${-half}" width="${half * 2}" height="${half * 2}" rx="1.8" fill="${dp.fill}" stroke="${dp.stroke}" stroke-width="0.9" />`;
        }
        const d = mobile ? 5.2 : 5.4;
        return `${topRing}<path d="M0 ${-d} L${d} 0 L0 ${d} L${-d} 0 Z" fill="${colors.surface}" stroke="${dp.fill}" stroke-width="1.55" />`;
    }

    // ---- Render inner plot SVG ----
    function buildPlotSvg(points, frontier, geom, v, options = {}) {
        const { width, height, mobile, box } = geom;
        const dark = isDark();
        const c = themeTokens(dark);
        const clipId = options.clipId || 'pareto-plot-clip';
        const activeGroup = hoveredGroup || lockedGroup;
        const frontierIds = new Set(frontier.map((p) => p.id));

        const xTicks = computePriceTicks(v, box, mobile ? 56 : 72);
        const yTicks = computeScoreTicks(v, box);

        // Frontier polyline (extended horizontally left & right to plot bounds)
        const frontierCoords = [];
        if (frontier.length) {
            const smartest = frontier[frontier.length - 1];
            const cheapest = frontier[0];
            frontierCoords.push({ x: xPixel(v, box, 1e6), y: yPixel(v, box, smartest.y) });
            for (let i = frontier.length - 1; i >= 0; i--) {
                frontierCoords.push({ x: xPixel(v, box, frontier[i].x), y: yPixel(v, box, frontier[i].y) });
            }
            frontierCoords.push({ x: xPixel(v, box, 1e-9), y: yPixel(v, box, cheapest.y) });
        }
        const frontierPathD = frontierCoords.length >= 2
            ? frontierCoords.map((pt, i) => `${i === 0 ? 'M' : 'L'}${Math.max(-1e4, Math.min(1e4, pt.x)).toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
            : '';

        // Visible frontier segments for label collision detection
        const frontierSegs = [];
        for (let i = 0; i < frontierCoords.length - 1; i++) {
            const p1 = { x: Math.max(box.left, Math.min(box.right, frontierCoords[i].x)), y: frontierCoords[i].y };
            const p2 = { x: Math.max(box.left, Math.min(box.right, frontierCoords[i + 1].x)), y: frontierCoords[i + 1].y };
            frontierSegs.push([p1, p2]);
        }

        const callouts = placeFrontierCallouts(frontier, points, v, box, frontierSegs, mobile);

        // Gridlines & ticks
        const yGridSvg = yTicks.map((tk) => `
            <line x1="${box.left}" y1="${tk.pos.toFixed(1)}" x2="${box.right}" y2="${tk.pos.toFixed(1)}" stroke="${c.grid}" stroke-dasharray="2 7" />
            <text x="${box.left - 12}" y="${tk.pos.toFixed(1)}" fill="${c.muted}" font-size="${mobile ? 10.5 : 11.5}" text-anchor="end" dominant-baseline="central" font-family="${MONO_FONT}" style="font-variant-numeric:tabular-nums">${tk.label}</text>
        `).join('');

        const xGridSvg = xTicks.map((tk) => `
            <line x1="${tk.pos.toFixed(1)}" y1="${box.top}" x2="${tk.pos.toFixed(1)}" y2="${box.bottom}" stroke="${tk.major ? c.gridMajor : c.grid}" stroke-dasharray="2 7" />
            <text x="${tk.pos.toFixed(1)}" y="${(box.bottom + 20).toFixed(1)}" fill="${c.muted}" font-size="${mobile ? 10 : 11.5}" text-anchor="middle" font-family="${MONO_FONT}" style="font-variant-numeric:tabular-nums">${escapeHtml(tk.label)}</text>
        `).join('');

        // Points: non-frontier first (dimmed first), then frontier on top
        const orderedPoints = [...points].sort((a, b) => {
            const fa = frontierIds.has(a.id) ? 1 : 0;
            const fb = frontierIds.has(b.id) ? 1 : 0;
            if (fa !== fb) return fa - fb;
            const ha = activeGroup && a.groupKey === activeGroup ? 1 : 0;
            const hb = activeGroup && b.groupKey === activeGroup ? 1 : 0;
            return ha - hb;
        });

        const pointsSvg = orderedPoints.map((pt) => {
            const cx = xPixel(v, box, pt.x);
            const cy = yPixel(v, box, pt.y);
            if (!inBox(box, cx, cy, 18)) return '';
            const isFront = frontierIds.has(pt.id);
            const isIsolated = activeGroup ? pt.groupKey === activeGroup : true;
            const opacity = activeGroup
                ? (isIsolated ? 1 : 0.16)
                : (isFront ? 1 : 0.74);
            const hitR = mobile ? 16 : 12;
            const isHover = hoveredPointId === pt.id;
            const hoverHalo = isHover
                ? `<circle r="${isFront ? 15 : 9}" fill="${dotPalette(pt.color, dark).fill}" opacity="0.22" />`
                : '';

            return `
                <g class="pareto-point${isFront ? ' pareto-point-frontier' : ''}" data-model-id="${escapeHtml(pt.id)}" tabindex="0" role="button" aria-label="#${pt.rank} ${escapeHtml(cleanModelName(pt.model.name))}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})" opacity="${opacity}">
                    <circle class="pareto-point-hit" r="${hitR}" fill="transparent" />
                    ${hoverHalo}
                    ${renderMarkerSvg(pt, isFront, dark, c, mobile)}
                </g>
            `;
        }).join('');

        // Callouts & curved leaders
        const calloutsSvg = callouts.map((co) => {
            const faded = activeGroup && co.pt.groupKey !== activeGroup;
            const opacity = faded ? 0.18 : 1;
            const y1 = co.topY + co.titleSize;
            const y2 = co.line2 ? y1 + co.lineH : y1;
            const y3 = co.line2 ? y2 + co.lineH : y1 + co.lineH;

            return `
                <g class="pareto-callout" data-model-id="${escapeHtml(co.pt.id)}" opacity="${opacity}">
                    ${co.leader ? `<path d="${co.leader.d}" fill="none" stroke="${c.leader}" stroke-width="0.9" />` : ''}
                    <text x="${co.textX.toFixed(1)}" y="${y1.toFixed(1)}" text-anchor="${co.anchor}" font-size="${co.titleSize}" font-weight="600" fill="${c.ink}" font-family="${SANS_FONT}" style="paint-order:stroke;stroke:${c.labelHalo};stroke-width:4px;stroke-linejoin:round">${escapeHtml(co.line1)}</text>
                    ${co.line2 ? `<text x="${co.textX.toFixed(1)}" y="${y2.toFixed(1)}" text-anchor="${co.anchor}" font-size="${co.subSize}" font-weight="400" fill="${c.muted}" font-family="${SANS_FONT}" style="paint-order:stroke;stroke:${c.labelHalo};stroke-width:3px;stroke-linejoin:round">${escapeHtml(co.line2)}</text>` : ''}
                    <text x="${co.textX.toFixed(1)}" y="${y3.toFixed(1)}" text-anchor="${co.anchor}" font-size="${co.priceSize}" font-weight="500" fill="${c.text}" font-family="${MONO_FONT}" style="font-variant-numeric:tabular-nums;paint-order:stroke;stroke:${c.labelHalo};stroke-width:3px;stroke-linejoin:round">${escapeHtml(co.line3)}</text>
                </g>
            `;
        }).join('');

        const xAxisLabel = getXAxisLabel(mobile);
        const cheaperHint = t('pareto_cheaper_right');
        const yTitleX = mobile ? 14 : 18;

        return `
            <svg class="pareto-svg${mobile ? ' pareto-svg-mobile' : ''}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(t('pareto_title'))}">
                <defs>
                    <clipPath id="${clipId}">
                        <rect x="${box.left}" y="${box.top - 16}" width="${box.width}" height="${box.height + 16}" />
                    </clipPath>
                </defs>
                <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="14" fill="${c.surface}" stroke="${c.surfaceBorder}" stroke-width="1" />
                ${yGridSvg}
                ${xGridSvg}
                <path d="M${box.left} ${box.top} V${box.bottom} H${box.right}" fill="none" stroke="${c.axis}" stroke-width="1" />
                <g clip-path="url(#${clipId})">
                    ${frontierPathD ? `<path class="pareto-frontier-line" d="${frontierPathD}" fill="none" stroke="${c.frontier}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />` : ''}
                    ${pointsSvg}
                </g>
                <g class="pareto-callouts">${calloutsSvg}</g>
                <text x="${(box.left + box.width / 2).toFixed(1)}" y="${height - 12}" text-anchor="middle" font-size="${mobile ? 11 : 12}" fill="${c.text}" font-family="${SANS_FONT}">${escapeHtml(xAxisLabel)}</text>
                ${!mobile ? `<text x="${box.right}" y="${height - 12}" text-anchor="end" font-size="11.5" font-weight="500" fill="${c.muted}" font-family="${SANS_FONT}">${escapeHtml(cheaperHint)}</text>` : ''}
                <text x="${yTitleX}" y="${(box.top + box.height / 2).toFixed(1)}" text-anchor="middle" font-size="${mobile ? 11 : 12}" fill="${c.text}" font-family="${SANS_FONT}" transform="rotate(-90 ${yTitleX} ${(box.top + box.height / 2).toFixed(1)})">${escapeHtml(t('pareto_axis_intelligence'))}</text>
            </svg>
        `;
    }

    // ---- Interactive Legend & Header/Footer Sync ----
    function renderLegendAndMeta(points, frontier) {
        const dark = isDark();
        const activeGroup = hoveredGroup || lockedGroup;

        // Update editorial header meta
        if (elements.scopeCaption) {
            const scopeLabel = scopeMode === 'top30' ? 'Top 30' : t('pareto_scope_all');
            const modeSuffix = chartOptions.useMinChannelPrice ? ` · ${t('pareto_min_channel_badge')}` : '';
            elements.scopeCaption.textContent = `${t('pareto_legend_frontier')} · ${scopeLabel}${modeSuffix}`;
        }
        if (elements.snapshotMeta) {
            const rawDate = chartOptions.updatedAt ? String(chartOptions.updatedAt).slice(0, 10) : '';
            elements.snapshotMeta.textContent = rawDate
                ? `${t('pareto_snapshot')} ${rawDate}`
                : 'Intelligence Index';
        }
        if (elements.scopeBtns) {
            elements.scopeBtns.forEach((btn) => {
                const isActive = btn.dataset.scope === scopeMode;
                btn.classList.toggle('is-active', isActive);
                btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
            });
        }
        if (elements.resetBtn) {
            elements.resetBtn.disabled = !isZoomed();
        }

        // Build legend groups present in current points
        const groupMap = new Map();
        for (const p of points) {
            if (!groupMap.has(p.groupKey)) {
                groupMap.set(p.groupKey, {
                    key: p.groupKey,
                    label: p.groupLabel,
                    color: dotPalette(p.color, dark).fill,
                    stroke: dotPalette(p.color, dark).stroke,
                    count: 1,
                });
            } else {
                groupMap.get(p.groupKey).count += 1;
            }
        }

        const groups = [...groupMap.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
        const hasSubs = points.some((p) => p.billing === 'subscription');
        const hasApi = points.some((p) => p.billing === 'api');

        if (elements.legend) {
            const groupChips = groups.map((g) => {
                const isSelected = lockedGroup === g.key;
                const isDimmed = activeGroup && activeGroup !== g.key;
                return `
                    <li class="pareto-leg-item">
                        <button type="button" class="pareto-leg-chip${isSelected ? ' is-locked' : ''}${isDimmed ? ' is-dimmed' : ''}" data-group="${escapeHtml(g.key)}" title="${escapeHtml(t('pareto_legend_filter_hint'))}">
                            <span class="pareto-leg-swatch" style="background:${g.color};border-color:${g.stroke}"></span>
                            <span>${escapeHtml(g.label)}</span>
                        </button>
                    </li>
                `;
            }).join('');

            const structItems = [
                `<li class="pareto-leg-struct"><span class="pareto-leg-frontier-line"></span><span>${escapeHtml(t('pareto_legend_frontier'))}</span></li>`,
                hasSubs ? `<li class="pareto-leg-struct"><span class="pareto-leg-square"></span><span>${escapeHtml(t('pareto_legend_sub'))}</span></li>` : '',
                hasApi ? `<li class="pareto-leg-struct"><span class="pareto-leg-diamond"></span><span>${escapeHtml(t('pareto_legend_api'))}</span></li>` : '',
            ].join('');

            elements.legend.innerHTML = groupChips + structItems;

            elements.legend.querySelectorAll('.pareto-leg-chip').forEach((btn) => {
                const key = btn.dataset.group;
                btn.addEventListener('mouseenter', () => {
                    if (hoveredGroup === key) return;
                    hoveredGroup = key;
                    paintSvgOnly();
                    syncLegendStates();
                });
                btn.addEventListener('mouseleave', () => {
                    if (hoveredGroup !== key) return;
                    hoveredGroup = null;
                    paintSvgOnly();
                    syncLegendStates();
                });
                btn.addEventListener('click', () => {
                    lockedGroup = lockedGroup === key ? null : key;
                    hoveredGroup = null;
                    paintSvgOnly();
                    syncLegendStates();
                });
            });
        }

        // Footer counters
        if (elements.footerStats) {
            const subCount = points.filter((p) => p.billing === 'subscription').length;
            const apiCount = points.filter((p) => p.billing === 'api').length;
            if (subCount > 0) {
                elements.footerStats.textContent = t('pareto_stats_mixed', {
                    subs: subCount,
                    apis: apiCount,
                    frontier: frontier.length,
                });
            } else {
                elements.footerStats.textContent = t('pareto_stats_api', {
                    total: points.length,
                    frontier: frontier.length,
                });
            }
        }
    }

    function syncLegendStates() {
        if (!elements.legend) return;
        const active = hoveredGroup || lockedGroup;
        elements.legend.querySelectorAll('.pareto-leg-chip').forEach((btn) => {
            const key = btn.dataset.group;
            btn.classList.toggle('is-locked', lockedGroup === key);
            btn.classList.toggle('is-dimmed', Boolean(active && active !== key));
        });
    }

    // ---- Tooltip ----
    function hideTooltip() {
        if (elements.tooltip) elements.tooltip.hidden = true;
        if (hoveredPointId) {
            hoveredPointId = null;
        }
    }

    function showTooltip(event, pt) {
        if (!elements.tooltip || !elements.wrap) return;
        const m = pt.model;
        const speedText = m.speed != null ? `${Math.round(m.speed)} tok/s` : '—';
        const billingTag = pt.billing === 'subscription'
            ? t('pareto_legend_sub')
            : t('pareto_legend_api');
        const confHtml = pt.confidence && ['high', 'medium', 'low'].includes(pt.confidence)
            ? `<span>${escapeHtml(t('pareto_confidence'))}</span><b>${escapeHtml(t(`confidence_${pt.confidence}`))}</b>`
            : '';

        elements.tooltip.innerHTML = `
            <div class="pareto-tt-head">
                <span class="pareto-tt-dot" style="background:${dotPalette(pt.color, isDark()).fill}"></span>
                <strong>#${pt.rank} ${escapeHtml(cleanModelName(m.name))}</strong>
            </div>
            <div class="pareto-tt-grid">
                <span>${escapeHtml(t('th_intelligence'))}</span><b>${m.intelligence_score}</b>
                <span>${escapeHtml(t('th_price'))}</span><b>${escapeHtml(pt.priceLabel)}</b>
                <span>${escapeHtml(t('th_speed'))}</span><b>${escapeHtml(speedText)}</b>
                <span>${escapeHtml(t('pricing_channel'))}</span><b>${escapeHtml(pt.channelFull)}</b>
                <span>${escapeHtml(t('pareto_billing_type'))}</span><b>${escapeHtml(billingTag)}</b>
                ${confHtml}
            </div>
            <span class="pareto-tooltip-hint">${escapeHtml(t('pareto_click_detail'))}</span>
        `;
        elements.tooltip.hidden = false;

        const rect = elements.wrap.getBoundingClientRect();
        const ttW = elements.tooltip.offsetWidth || 220;
        const ttH = elements.tooltip.offsetHeight || 130;
        let left = event.clientX - rect.left + 14;
        let top = event.clientY - rect.top - 12;

        if (left + ttW > rect.width - 8) {
            left = Math.max(8, event.clientX - rect.left - ttW - 14);
        }
        if (top + ttH > rect.height - 8) {
            top = Math.max(8, rect.height - ttH - 8);
        }
        elements.tooltip.style.left = `${left}px`;
        elements.tooltip.style.top = `${Math.max(8, top)}px`;
    }

    // ---- SVG event binding (points, callouts, pan, zoom) ----
    function bindCanvasInteractions() {
        if (!elements.canvas || !lastScene) return;
        const { points, geom, view } = lastScene;
        const pointById = new Map(points.map((p) => [p.id, p]));

        const svg = elements.canvas.querySelector('svg');
        if (!svg) return;

        // Point hover & click
        elements.canvas.querySelectorAll('.pareto-point, .pareto-callout').forEach((node) => {
            const modelId = node.dataset.modelId;
            const pt = pointById.get(modelId);
            if (!pt) return;

            node.addEventListener('mouseenter', (e) => {
                if (isDragging) return;
                hoveredPointId = modelId;
                showTooltip(e, pt);
            });
            node.addEventListener('mousemove', (e) => {
                if (isDragging) return;
                showTooltip(e, pt);
            });
            node.addEventListener('mouseleave', hideTooltip);
            node.addEventListener('touchstart', (e) => {
                if (e.touches[0]) showTooltip(e.touches[0], pt);
            }, { passive: true });
            node.addEventListener('click', () => {
                if (didPan) return;
                hideTooltip();
                document.dispatchEvent(new CustomEvent('pareto-model-select', { detail: { modelId } }));
            });
            node.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    document.dispatchEvent(new CustomEvent('pareto-model-select', { detail: { modelId } }));
                }
            });
        });

        // Ctrl/Meta + wheel zoom (doesn't hijack normal page scrolling)
        svg.addEventListener('wheel', (e) => {
            if (!e.ctrlKey && !e.metaKey) return;
            e.preventDefault();
            const rect = svg.getBoundingClientRect();
            const px = ((e.clientX - rect.left) / rect.width) * geom.width;
            const py = ((e.clientY - rect.top) / rect.height) * geom.height;
            if (!inBox(geom.box, px, py, 8)) return;
            const factor = e.deltaY > 0 ? 1.18 : 1 / 1.18;
            viewWindow = zoomAt(viewWindow || homeWindow, geom.box, px, py, factor);
            paintSvgOnly();
            if (elements.resetBtn) elements.resetBtn.disabled = !isZoomed();
        }, { passive: false });

        // Drag to pan (when zoomed in)
        svg.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || !isZoomed()) return;
            if (e.target.closest('.pareto-point, .pareto-callout')) return;
            isDragging = true;
            didPan = false;
            dragStart = {
                x: e.clientX,
                y: e.clientY,
                view: { ...(viewWindow || homeWindow) },
                rect: svg.getBoundingClientRect(),
            };
            svg.setPointerCapture?.(e.pointerId);
            svg.classList.add('is-dragging');
            hideTooltip();
        });

        svg.addEventListener('pointermove', (e) => {
            if (!isDragging || !dragStart) return;
            const dxCss = e.clientX - dragStart.x;
            const dyCss = e.clientY - dragStart.y;
            if (Math.hypot(dxCss, dyCss) > 3) didPan = true;
            const scaleX = geom.width / dragStart.rect.width;
            const scaleY = geom.height / dragStart.rect.height;
            viewWindow = panBy(dragStart.view, geom.box, dxCss * scaleX, dyCss * scaleY);
            paintSvgOnly();
        });

        const endDrag = () => {
            if (!isDragging) return;
            isDragging = false;
            dragStart = null;
            svg.classList.remove('is-dragging');
            setTimeout(() => { didPan = false; }, 50);
        };
        svg.addEventListener('pointerup', endDrag);
        svg.addEventListener('pointercancel', endDrag);

        // Double-click to reset view
        svg.addEventListener('dblclick', (e) => {
            if (e.target.closest('.pareto-point')) return;
            if (!isZoomed()) return;
            viewWindow = { ...homeWindow };
            paintSvgOnly();
            if (elements.resetBtn) elements.resetBtn.disabled = true;
        });

        svg.style.cursor = isZoomed() ? 'grab' : 'default';
    }

    // ---- Standalone Editorial PNG Export (matches real-api-pricing layout) ----
    function buildExportSvg() {
        if (!lastScene) return null;
        const { points, frontier, view } = lastScene;
        const dark = isDark();
        const c = themeTokens(dark);

        const W = 1440;
        const plotX = 40;
        const plotY = 176;
        const plotW = 1360;
        const plotH = 590;
        const box = {
            left: 72,
            top: 46,
            right: plotW - 36,
            bottom: plotH - 64,
            width: plotW - 108,
            height: plotH - 110,
        };
        const plotSvg = buildPlotSvg(points, frontier, { width: plotW, height: plotH, mobile: false, box }, view, { clipId: 'export-clip' });
        const innerMatch = plotSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
        const plotInner = innerMatch ? innerMatch[1] : '';

        // Legend rows for export
        const groupMap = new Map();
        for (const p of points) {
            if (!groupMap.has(p.groupKey)) {
                groupMap.set(p.groupKey, { label: p.groupLabel, color: dotPalette(p.color, dark).fill });
            }
        }
        const legendEntries = [...groupMap.values()].map((g) => ({ kind: 'swatch', label: g.label, color: g.color }));
        legendEntries.push({ kind: 'line', label: t('pareto_legend_frontier') });
        if (points.some((p) => p.billing === 'subscription')) {
            legendEntries.push({ kind: 'sub', label: t('pareto_legend_sub') });
        }
        if (points.some((p) => p.billing === 'api')) {
            legendEntries.push({ kind: 'api', label: t('pareto_legend_api') });
        }

        let lx = 56;
        let ly = plotY + plotH + 38;
        const legendSvgParts = [];
        for (const item of legendEntries) {
            const itemW = 24 + measureTextWidth(item.label, 12.5, 400, SANS_FONT);
            if (lx > 56 && lx + itemW > W - 56) {
                lx = 56;
                ly += 26;
            }
            if (item.kind === 'swatch') {
                legendSvgParts.push(`<rect x="${lx}" y="${ly - 9}" width="9" height="9" rx="2" fill="${item.color}" />`);
                legendSvgParts.push(`<text x="${lx + 16}" y="${ly}" font-size="12.5" fill="${c.text}" font-family="${SANS_FONT}">${escapeHtml(item.label)}</text>`);
            } else if (item.kind === 'line') {
                legendSvgParts.push(`<line x1="${lx}" y1="${ly - 4}" x2="${lx + 18}" y2="${ly - 4}" stroke="${c.frontier}" stroke-width="2" />`);
                legendSvgParts.push(`<text x="${lx + 24}" y="${ly}" font-size="12.5" fill="${c.text}" font-family="${SANS_FONT}">${escapeHtml(item.label)}</text>`);
            } else if (item.kind === 'sub') {
                legendSvgParts.push(`<rect x="${lx + 1}" y="${ly - 9}" width="9" height="9" rx="2" fill="${c.text}" />`);
                legendSvgParts.push(`<text x="${lx + 16}" y="${ly}" font-size="12.5" fill="${c.text}" font-family="${SANS_FONT}">${escapeHtml(item.label)}</text>`);
            } else {
                legendSvgParts.push(`<path d="M${lx + 5} ${ly - 10} L${lx + 10} ${ly - 5} L${lx + 5} ${ly} L${lx} ${ly - 5} Z" fill="none" stroke="${c.text}" stroke-width="1.3" />`);
                legendSvgParts.push(`<text x="${lx + 16}" y="${ly}" font-size="12.5" fill="${c.text}" font-family="${SANS_FONT}">${escapeHtml(item.label)}</text>`);
            }
            lx += itemW + 22;
        }

        const footerY = ly + 38;
        const H = footerY + 42;
        const scopeLabel = scopeMode === 'top30' ? 'Top 30' : t('pareto_scope_all');
        const modeCaption = `${t('pareto_legend_frontier')} · ${scopeLabel}${chartOptions.useMinChannelPrice ? ` · ${t('pareto_min_channel_badge')}` : ''}`;
        const dateText = chartOptions.updatedAt ? `${t('pareto_snapshot')} ${String(chartOptions.updatedAt).slice(0, 10)}` : '';
        const statsText = elements.footerStats?.textContent || '';

        return `
            <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
                <rect width="${W}" height="${H}" fill="${c.outerBg}" />
                <text x="56" y="34" font-size="10.5" fill="${c.muted}" letter-spacing="2.2" font-family="${SANS_FONT}">LLM VALUE RANKINGS</text>
                <text x="54" y="84" font-size="34" font-weight="300" fill="${c.ink}" font-family="${SANS_FONT}">${escapeHtml(t('pareto_editorial_title'))}</text>
                <path d="M60 142 Q194 136 336 142" stroke="${c.accentBrush}" stroke-width="16" stroke-linecap="round" opacity="${c.accentBrushOpacity}" fill="none" />
                <text x="56" y="142" font-size="40" font-style="italic" fill="${c.serifInk}" font-family="${SERIF_FONT}">Pareto frontier</text>
                <text x="364" y="139" font-size="15.5" font-weight="300" fill="${c.muted}" font-family="${SANS_FONT}">${escapeHtml(modeCaption)}</text>
                <text x="${W - 56}" y="76" font-size="30" fill="${c.ink}" text-anchor="end" font-family="${SERIF_FONT}">Artificial Analysis</text>
                <text x="${W - 56}" y="106" font-size="12.5" fill="${c.muted}" text-anchor="end" font-family="${SANS_FONT}">${escapeHtml(dateText)}</text>
                <text x="${W - 56}" y="132" font-size="12" fill="${c.muted}" text-anchor="end" font-family="${SANS_FONT}">Intelligence Index × ${escapeHtml(chartOptions.useMinChannelPrice ? t('pareto_min_channel_badge') : 'OpenRouter')}</text>
                <g transform="translate(${plotX} ${plotY})">${plotInner}</g>
                ${legendSvgParts.join('')}
                <text x="56" y="${footerY}" font-size="12" fill="${c.muted}" font-family="${SANS_FONT}">${escapeHtml(t('pareto_footer_note'))}</text>
                <text x="${W - 56}" y="${footerY}" font-size="12" fill="${c.muted}" text-anchor="end" font-family="${SANS_FONT}">${escapeHtml(statsText)}</text>
            </svg>
        `;
    }

    function exportPng() {
        const svgMarkup = buildExportSvg();
        if (!svgMarkup) return;
        const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            const scale = 2;
            const canvas = document.createElement('canvas');
            canvas.width = img.width * scale;
            canvas.height = img.height * scale;
            const ctx = canvas.getContext('2d');
            ctx.scale(scale, scale);
            ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(url);
            canvas.toBlob((pngBlob) => {
                if (!pngBlob) return;
                const a = document.createElement('a');
                const dateStamp = chartOptions.updatedAt ? String(chartOptions.updatedAt).slice(0, 10) : 'latest';
                const pngUrl = URL.createObjectURL(pngBlob);
                a.href = pngUrl;
                a.download = `llm-pareto-frontier-${dateStamp}.png`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(pngUrl), 5000);
            }, 'image/png');
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
        };
        img.src = url;
    }

    // ---- Main Paint Pipeline ----
    function paintSvgOnly() {
        if (!elements.canvas || !lastScene) return;
        const { points, frontier, geom } = lastScene;
        const v = viewWindow || homeWindow;
        lastScene.view = v;
        elements.canvas.innerHTML = buildPlotSvg(points, frontier, geom, v);
        bindCanvasInteractions();
    }

    function paint(resetView = false) {
        if (!elements.section || !elements.wrap || !elements.canvas) return;
        chartModels = getPoolModels(allModelsCache);
        if (!chartModels.length) {
            elements.section.hidden = true;
            return;
        }
        elements.section.hidden = false;

        const points = buildPoints(chartModels);
        if (!points.length) {
            elements.section.hidden = true;
            return;
        }
        const frontier = computeFrontier(points);
        const geom = getChartGeometry();
        homeWindow = computeHomeView(points);
        if (resetView || !viewWindow) {
            viewWindow = { ...homeWindow };
        }
        if (lockedGroup && !points.some((p) => p.groupKey === lockedGroup)) {
            lockedGroup = null;
        }

        elements.wrap.classList.toggle('is-mobile', geom.mobile);
        lastScene = { points, frontier, geom, view: viewWindow };

        renderLegendAndMeta(points, frontier);
        paintSvgOnly();
    }

    // ---- Controls & Initialization ----
    function bindToolbarEvents() {
        elements.scopeBtns?.forEach((btn) => {
            btn.addEventListener('click', () => {
                const next = btn.dataset.scope;
                if (!next || next === scopeMode) return;
                scopeMode = next;
                paint(true);
            });
        });

        elements.zoomInBtn?.addEventListener('click', () => {
            if (!lastScene) return;
            const { box } = lastScene.geom;
            viewWindow = zoomAt(viewWindow || homeWindow, box, box.left + box.width / 2, box.top + box.height / 2, 1 / 1.35);
            paintSvgOnly();
            if (elements.resetBtn) elements.resetBtn.disabled = !isZoomed();
        });

        elements.zoomOutBtn?.addEventListener('click', () => {
            if (!lastScene) return;
            const { box } = lastScene.geom;
            viewWindow = zoomAt(viewWindow || homeWindow, box, box.left + box.width / 2, box.top + box.height / 2, 1.35);
            paintSvgOnly();
            if (elements.resetBtn) elements.resetBtn.disabled = !isZoomed();
        });

        elements.resetBtn?.addEventListener('click', () => {
            if (!homeWindow) return;
            viewWindow = { ...homeWindow };
            paintSvgOnly();
            elements.resetBtn.disabled = true;
        });

        elements.exportBtn?.addEventListener('click', exportPng);
    }

    function init() {
        elements.section = document.getElementById('pareto-section');
        elements.wrap = document.getElementById('pareto-chart-wrap');
        elements.canvas = document.getElementById('pareto-chart');
        elements.tooltip = document.getElementById('pareto-tooltip');
        elements.legend = document.getElementById('pareto-legend');
        elements.scopeCaption = document.getElementById('pareto-scope-caption');
        elements.snapshotMeta = document.getElementById('pareto-snapshot-meta');
        elements.footerStats = document.getElementById('pareto-footer-stats');
        elements.scopeBtns = Array.from(document.querySelectorAll('.pareto-scope-btn'));
        elements.zoomInBtn = document.getElementById('pareto-zoom-in');
        elements.zoomOutBtn = document.getElementById('pareto-zoom-out');
        elements.resetBtn = document.getElementById('pareto-zoom-reset');
        elements.exportBtn = document.getElementById('pareto-export-png');

        if (!elements.section) return;

        bindToolbarEvents();
        elements.wrap?.addEventListener('mouseleave', hideTooltip);

        // Observe theme changes automatically
        const themeObserver = new MutationObserver(() => {
            if (allModelsCache.length) paint(false);
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme'],
        });

        let resizeFrame = 0;
        if (elements.wrap && typeof ResizeObserver !== 'undefined') {
            const observer = new ResizeObserver(() => {
                if (!allModelsCache.length) return;
                cancelAnimationFrame(resizeFrame);
                resizeFrame = requestAnimationFrame(() => paint(false));
            });
            observer.observe(elements.wrap);
        }
        window.addEventListener('resize', () => {
            if (allModelsCache.length) paint(false);
        });
    }

    function render(allModels, options = {}) {
        if (!elements.section) init();
        const prevMode = chartOptions.useMinChannelPrice;
        allModelsCache = allModels || [];
        chartOptions = options;
        const modeChanged = prevMode !== options.useMinChannelPrice;
        if (modeChanged) lockedGroup = null;
        paint(modeChanged || !viewWindow);
    }

    function refreshI18n() {
        if (allModelsCache.length) paint(false);
    }

    function refreshTheme() {
        if (allModelsCache.length) paint(false);
    }

    window.ParetoChart = { render, refreshI18n, refreshTheme };
    document.addEventListener('DOMContentLoaded', init);
})();
