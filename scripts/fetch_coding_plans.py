#!/usr/bin/env python3
"""Fetch channel pricing (subscriptions & official APIs) and build coding_plans.json.

Primary channel source: Fei-Craft/real-api-pricing (derived/points.json),
fetched daily via GitHub raw / jsDelivr mirror with local _vendor_cache fallback.
Confidence grades (high / medium / low) and source attribution are preserved per
upstream reuse guidelines.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests

sys.path.insert(0, str(Path(__file__).parent))

from fetch_data import (  # noqa: E402
    DEFAULT_CACHE_HIT_RATE,
    USD_TO_CNY,
    agent_blended_price,
    agent_token_weights,
    get_agent_token_pattern,
    make_http_session,
)

OUTPUT_FILE = Path(__file__).parent.parent / "data" / "coding_plans.json"
CACHE_DIR = Path(__file__).parent / "_vendor_cache"
USER_AGENT = (
    "LLM-Value-Rankings/1.0 (+https://yyh-001.github.io/llm-value-rankings/)"
)

REAL_API_PRICING_REPO = "https://github.com/Fei-Craft/real-api-pricing"
REAL_API_PRICING_URLS = [
    "https://raw.githubusercontent.com/Fei-Craft/real-api-pricing/main/derived/points.json",
    "https://cdn.jsdelivr.net/gh/Fei-Craft/real-api-pricing@main/derived/points.json",
]
ITERACOMPUTE_MODELS_URL = "https://api.iteracompute.com/v1/models"

ITERACOMPUTE_PROVIDER_MAP = {
    "gemini": "google",
    "zai": "z-ai",
    "zhipu": "z-ai",
    "moonshot": "moonshotai",
    "xai": "x-ai",
    "mistral": "mistralai",
}

# Canonical channel prefix -> (provider_key, display_name, official_url)
# Prefix order follows Fei-Craft/real-api-pricing config/channel-colors.json.
RAP_CHANNEL_RULES: List[Tuple[str, str, str, str]] = [
    ("command_code", "commandcode", "Command Code", "https://commandcode.ai/docs/plans/goat"),
    ("opencode", "opencode", "OpenCode Go", "https://opencode.ai/go"),
    ("chatgpt", "openai", "ChatGPT / OpenAI", "https://chatgpt.com/pricing"),
    ("openai", "openai", "OpenAI API", "https://openai.com/api/pricing/"),
    ("claude", "anthropic", "Claude", "https://claude.ai/pricing"),
    ("anthropic", "anthropic", "Anthropic API", "https://platform.claude.com/docs/en/about-claude/pricing"),
    ("google_ai", "google", "Google AI", "https://one.google.com/about/google-ai-plans/"),
    ("gemini", "google", "Google Gemini API", "https://ai.google.dev/gemini-api/docs/pricing"),
    ("glm", "zhipu", "GLM Coding Plan", "https://open.bigmodel.cn/glm-coding"),
    ("kimi", "kimi", "Kimi 会员", "https://www.kimi.com/membership/pricing"),
    ("minimax", "minimax", "MiniMax Token Plan", "https://platform.minimaxi.com/subscribe/token-plan"),
    ("mimo_", "xiaomi", "MiMo Token Plan", "https://platform.xiaomimimo.com/token-plan"),
    ("aliyun", "alibaba", "阿里云百炼", "https://bailian.console.aliyun.com/"),
    ("stepfun", "stepfun", "Step Plan", "https://platform.stepfun.com/"),
    ("deepseek", "deepseek", "DeepSeek", "https://api-docs.deepseek.com/zh-cn/quick_start/pricing"),
    ("supergrok", "x-ai", "SuperGrok", "https://x.ai/grok"),
    ("xai", "x-ai", "xAI API", "https://docs.x.ai/docs/models"),
    ("cursor", "cursor", "Cursor", "https://cursor.com/pricing"),
    ("devin", "devin", "Devin", "https://devin.ai/pricing"),
    ("droid", "factory", "Factory Droid", "https://factory.ai/pricing"),
    ("ollama", "ollama", "Ollama", "https://ollama.com/pricing"),
    ("opendesign", "opendesign", "OpenDesign Go", "https://open-design.ai/"),
]

VENDOR_FALLBACK_MAP: Dict[str, Tuple[str, str, str]] = {
    "openai": ("openai", "OpenAI", "https://openai.com/api/pricing/"),
    "anthropic": ("anthropic", "Claude", "https://claude.ai/pricing"),
    "google": ("google", "Google AI", "https://ai.google.dev/gemini-api/docs/pricing"),
    "zhipu": ("zhipu", "GLM Coding Plan", "https://open.bigmodel.cn/glm-coding"),
    "kimi": ("kimi", "Kimi 会员", "https://www.kimi.com/membership/pricing"),
    "minimax": ("minimax", "MiniMax Token Plan", "https://platform.minimaxi.com/subscribe/token-plan"),
    "xiaomi": ("xiaomi", "MiMo Token Plan", "https://platform.xiaomimimo.com/token-plan"),
    "alibaba": ("alibaba", "阿里云百炼", "https://bailian.console.aliyun.com/"),
    "stepfun": ("stepfun", "Step Plan", "https://platform.stepfun.com/"),
    "deepseek": ("deepseek", "DeepSeek", "https://api-docs.deepseek.com/zh-cn/quick_start/pricing"),
    "spacexai": ("x-ai", "xAI", "https://x.ai/grok"),
    "cursor": ("cursor", "Cursor", "https://cursor.com/pricing"),
}


def get_ranked_models(models: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    ranked = [m for m in models if m.get("rank") is not None]
    ranked.sort(key=lambda m: m["rank"])
    return ranked


def normalize_match_key(text: str) -> str:
    text = re.sub(r"\([^)]*\)", "", text or "")
    text = text.lower()
    return re.sub(r"[\s_\-‑–—./]", "", text)


def slugify_plan_id(text: str) -> str:
    text = re.sub(r"\([^)]*\)", "", text or "").strip().lower()
    text = re.sub(r"[\s/:]+", "-", text)
    return re.sub(r"[^a-z0-9.-]+", "", text).strip("-")


def model_provider_key(model_id: str) -> str:
    return model_id.lstrip("~").split("/")[0].lower()


def model_slug(model_id: str) -> str:
    parts = model_id.lstrip("~").split("/", 1)
    return parts[-1].lower() if parts else model_id.lower()


def core_slug(model_id: str) -> str:
    slug = model_slug(model_id)
    slug = re.sub(r"-latest$", "", slug)
    slug = re.sub(r"-\d{4}$", "", slug)
    return slug


def make_match(**kwargs: Any) -> Dict[str, Any]:
    return {key: value for key, value in kwargs.items() if value is not None}


def fetch_text(url: str, session: Optional[requests.Session] = None, timeout: int = 20) -> Tuple[str, str]:
    """Fetch URL text with local _vendor_cache fallback."""
    cache_name = re.sub(r"[^a-zA-Z0-9._-]+", "_", url.replace("https://", ""))[:120]
    cache_path = CACHE_DIR / f"{cache_name}.txt"

    http = session or make_http_session()
    try:
        response = http.get(url, headers={"User-Agent": USER_AGENT}, timeout=timeout)
        response.raise_for_status()
        text = response.text
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(text, encoding="utf-8")
        return text, url
    except Exception as exc:
        if cache_path.exists():
            print(f"  Warning: fetch failed for {url} ({exc}); using cache")
            return cache_path.read_text(encoding="utf-8"), f"cache:{cache_path.name}"
        raise


def fetch_real_api_pricing(session: Optional[requests.Session] = None) -> Tuple[Dict[str, Any], str]:
    """Fetch Fei-Craft/real-api-pricing derived/points.json with mirror & cache fallbacks."""
    cache_path = CACHE_DIR / "real_api_pricing_points.json"
    http = session or make_http_session()
    last_err: Optional[Exception] = None

    for url in REAL_API_PRICING_URLS:
        try:
            response = http.get(url, headers={"User-Agent": USER_AGENT}, timeout=15)
            response.raise_for_status()
            payload = response.json()
            if isinstance(payload, dict) and payload.get("points"):
                CACHE_DIR.mkdir(parents=True, exist_ok=True)
                cache_path.write_text(response.text, encoding="utf-8")
                return payload, url
        except Exception as exc:
            last_err = exc
            print(f"  Note: fetch failed for {url} ({exc})")

    if cache_path.exists():
        print(f"  Warning: live real-api-pricing fetch failed ({last_err}); using cache")
        return json.loads(cache_path.read_text(encoding="utf-8")), f"cache:{cache_path.name}"

    raise RuntimeError(f"Failed to fetch real-api-pricing points.json: {last_err}")


def blended_cost_cny_per_m_from_usd_rates(
    prompt_usd: float,
    cache_usd: Optional[float],
    completion_usd: float,
    model_id: Optional[str] = None,
) -> float:
    """Helper preserved for pay-as-you-go API channel integrations."""
    pattern = get_agent_token_pattern(model_id)
    blended_usd = agent_blended_price(prompt_usd, cache_usd, completion_usd, pattern)
    return round(blended_usd * USD_TO_CNY, 5)


def cost_sort_value(cost: Any) -> float:
    if cost is None:
        return float("inf")
    if isinstance(cost, list):
        return cost[0] if cost else float("inf")
    return float(cost)


def resolve_rap_channel(point: Dict[str, Any]) -> Tuple[str, str, str]:
    pid = str(point.get("id") or "").lower()
    for prefix, prov_key, display, url in RAP_CHANNEL_RULES:
        if pid.startswith(prefix):
            # Keep official subscription vs API naming clean
            if point.get("billing") == "metered" and prov_key in {"openai", "anthropic", "google", "deepseek", "x-ai"}:
                api_names = {
                    "openai": ("openai", "OpenAI API", "https://openai.com/api/pricing/"),
                    "anthropic": ("anthropic", "Anthropic API", "https://platform.claude.com/docs/en/about-claude/pricing"),
                    "google": ("google", "Google Gemini API", "https://ai.google.dev/gemini-api/docs/pricing"),
                    "deepseek": ("deepseek", "DeepSeek 官方 API", "https://api-docs.deepseek.com/zh-cn/quick_start/pricing"),
                    "x-ai": ("x-ai", "xAI API", "https://docs.x.ai/docs/models"),
                }
                return api_names[prov_key]
            return prov_key, display, url

    vendor = str(point.get("vendor") or "other").strip()
    v_low = vendor.lower()
    if v_low in VENDOR_FALLBACK_MAP:
        return VENDOR_FALLBACK_MAP[v_low]
    return slugify_plan_id(vendor) or "other", vendor, REAL_API_PRICING_REPO


def clean_rap_plan_label(point: Dict[str, Any], provider_display: str) -> str:
    raw = str(point.get("plan") or "").strip()
    if not raw:
        return provider_display
    # Avoid repeating provider_display at start of plan name (e.g. "Command Code GOAT" -> "GOAT")
    prefixes = [
        provider_display,
        "Command Code ",
        "MiniMax Token Plan ",
        "MiMo Token Plan ",
        "GLM Coding ",
        "阿里云百炼 ",
        "Alibaba Cloud ",
        "Claude ",
        "ChatGPT ",
        "Google AI ",
        "Step Plan ",
        "Devin ",
        "Cursor ",
        "Ollama ",
    ]
    cleaned = raw
    for pref in prefixes:
        if cleaned.lower().startswith(pref.lower()) and len(cleaned) > len(pref) + 1:
            candidate = cleaned[len(pref) :].strip(" ·-")
            if candidate:
                cleaned = candidate
                break
    return cleaned


def format_rap_badge(point: Dict[str, Any]) -> Optional[str]:
    if point.get("billing") == "metered":
        return "API"
    local_price = point.get("local_price")
    if local_price:
        return f"{local_price}/月"
    price_usd = point.get("price_usd")
    if price_usd is not None and float(price_usd) > 0:
        val = float(price_usd)
        return f"${int(val)}/月" if val.is_integer() else f"${val:g}/月"
    return None


def build_real_api_pricing_plans(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Convert Fei-Craft/real-api-pricing points into normalized channel plans."""
    plans: List[Dict[str, Any]] = []
    for point in payload.get("points") or []:
        if point.get("unmetered"):
            continue
        usd_per_m = point.get("real_usd_per_mtok")
        if usd_per_m is None or float(usd_per_m) <= 0:
            continue

        model_slug_raw = str(point.get("model") or "").strip()
        if not model_slug_raw:
            continue

        usd_val = float(usd_per_m)
        cny_val = round(usd_val * USD_TO_CNY, 5)
        prov_key, prov_display, url = resolve_rap_channel(point)
        plan_label = clean_rap_plan_label(point, prov_display)
        billing_type = "subscription" if point.get("billing") == "subscription" else "api"
        confidence = str(point.get("confidence") or "").lower() or None

        plans.append(
            {
                "id": f"rap-{slugify_plan_id(point.get('id') or f'{prov_key}-{model_slug_raw}')}",
                "type": billing_type,
                "provider": prov_key,
                "provider_display": prov_display,
                "plan": plan_label,
                "plan_raw": point.get("plan"),
                "badge": format_rap_badge(point),
                "cost": cny_val,
                "cost_usd": round(usd_val, 6),
                "confidence": confidence,
                "monthly_yi": point.get("monthly_yi"),
                "data_date": point.get("data_date"),
                "note": point.get("note") or None,
                "url": url,
                "pricing_source": "real-api-pricing",
                "source_url": REAL_API_PRICING_REPO,
                "match": make_match(vendor_slug=model_slug_raw),
            }
        )

    return plans


def _parse_optional_float(value: Any) -> Optional[float]:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, str):
        value = value.strip()
        if not value:
            return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    if parsed != parsed or parsed in (float("inf"), float("-inf")):
        return None
    return parsed


def normalize_iteracompute_model_id(raw_id: str) -> Optional[str]:
    """Map IteraCompute model IDs to main leaderboard vendor/slug conventions."""
    if not raw_id or "/" not in raw_id:
        return None
    provider, slug = raw_id.strip().split("/", 1)
    provider = provider.strip().lower()
    slug = slug.strip().lower()
    if not provider or not slug:
        return None
    provider = ITERACOMPUTE_PROVIDER_MAP.get(provider, provider)
    if provider == "anthropic":
        slug = re.sub(r"-(\d{1,2})-(\d{1,2})(?=$|-)", r"-\1.\2", slug)
    return f"{provider}/{slug}"


def is_iteracompute_text_model(
    entry: Dict[str, Any],
    prompt_usd: float,
    completion_usd: float,
) -> bool:
    """Return True if an IteraCompute /v1/models item has valid text-token pricing."""
    if prompt_usd < 0 or completion_usd <= 0:
        return False
    pricing = entry.get("pricing") or {}
    unit = pricing.get("unit")
    if unit and unit != "per_1m_tokens":
        return False
    currency = pricing.get("currency")
    if currency and str(currency).upper() != "USD":
        return False
    params = pricing.get("parameters") or {}
    if any(k in params for k in ("output_cost_per_image", "output_cost_per_image_token")):
        return False
    return True


def build_iteracompute_api_plans(
    payload_text: str,
    models: Optional[List[Dict[str, Any]]] = None,
) -> List[Dict[str, Any]]:
    """Parse IteraCompute keyless GET /v1/models JSON into pay-as-you-go API plans."""
    if not payload_text:
        return []
    try:
        payload = json.loads(payload_text)
    except json.JSONDecodeError as exc:
        print(f"  Warning: failed to parse IteraCompute /v1/models JSON ({exc})")
        return []

    display_by_family: Dict[Tuple[str, str], str] = {}
    for model in models or []:
        mid = model.get("id")
        if not mid:
            continue
        key = (model_provider_key(mid), core_slug(mid))
        if key not in display_by_family:
            raw_name = model.get("name") or model_slug(mid)
            display_by_family[key] = re.sub(r"^[^:]+:\s*", "", raw_name)

    deduped: Dict[Tuple[str, str], Tuple[Tuple[float, int, int, str], Dict[str, Any]]] = {}

    for entry in payload.get("data") or []:
        if not isinstance(entry, dict):
            continue
        raw_id = entry.get("id")
        if not isinstance(raw_id, str):
            continue
        normalized_id = normalize_iteracompute_model_id(raw_id)
        if not normalized_id:
            continue

        pricing = entry.get("pricing") or {}
        if not isinstance(pricing, dict):
            continue
        prompt_usd = _parse_optional_float(pricing.get("input"))
        completion_usd = _parse_optional_float(pricing.get("output"))
        if prompt_usd is None or completion_usd is None:
            continue
        if not is_iteracompute_text_model(entry, prompt_usd, completion_usd):
            continue

        cache_usd = _parse_optional_float(pricing.get("cached_input"))
        if cache_usd is not None and cache_usd < 0:
            cache_usd = None

        provider = model_provider_key(normalized_id)
        family_core = core_slug(normalized_id)
        family_id = f"{provider}/{family_core}"
        family_key = (provider, family_core)

        cost = blended_cost_cny_per_m_from_usd_rates(
            prompt_usd, cache_usd, completion_usd, family_id
        )
        is_dated = 0 if model_slug(normalized_id) == family_core else 1
        rank_tuple = (cost, is_dated, len(raw_id), raw_id)

        existing = deduped.get(family_key)
        if existing is not None and existing[0] <= rank_tuple:
            continue

        display_label = display_by_family.get(family_key) or family_core
        cache_note = f"cache ${cache_usd:g}" if cache_usd is not None else "no cache rate"
        plan = {
            "id": f"iteracompute-api-{slugify_plan_id(family_id)}",
            "type": "api",
            "provider": "iteracompute",
            "provider_display": "IteraCompute",
            "plan": display_label,
            "badge": "API",
            "cost": cost,
            "cost_usd": round(cost / USD_TO_CNY, 6),
            "confidence": "high",
            "source_model_id": raw_id,
            "note": f"IteraCompute /v1/models (in ${prompt_usd:g} / {cache_note} / out ${completion_usd:g} USD/1M)",
            "url": "https://iteracompute.com/models/",
            "pricing_source": "IteraCompute API",
            "source_url": ITERACOMPUTE_MODELS_URL,
            "match": make_match(model_family=family_id),
        }
        deduped[family_key] = (rank_tuple, plan)

    return [item[1] for _, item in sorted(deduped.items(), key=lambda kv: kv[0])]


def resolve_target_models(plan: Dict[str, Any], models: List[Dict[str, Any]]) -> List[str]:
    """Map a channel plan onto ranked model IDs from data/models.json."""
    match = plan.get("match") or {}
    if not models:
        model_id = plan.get("model_id")
        return [model_id] if model_id else []

    ranked = get_ranked_models(models)
    rank_by_id = {m["id"]: m.get("rank") or 9999 for m in ranked}
    matched: List[str] = []

    vendor_slug = match.get("vendor_slug")
    if vendor_slug:
        target = normalize_match_key(vendor_slug)
        for m in ranked:
            mid = m["id"]
            if normalize_match_key(model_slug(mid)) == target or normalize_match_key(core_slug(mid)) == target:
                matched.append(mid)

    model_family = match.get("model_family") or plan.get("model_id")
    if model_family:
        fam_provider = model_provider_key(model_family) if "/" in model_family else None
        fam_target = normalize_match_key(core_slug(model_family))
        for m in ranked:
            mid = m["id"]
            if fam_provider and model_provider_key(mid) != fam_provider:
                continue
            if normalize_match_key(core_slug(mid)) == fam_target:
                matched.append(mid)

    return sorted(set(matched), key=lambda mid: (rank_by_id.get(mid, 9999), mid))


def build_by_model_index(
    plans: List[Dict[str, Any]],
    models: List[Dict[str, Any]],
) -> Tuple[Dict[str, List[Dict[str, Any]]], List[Dict[str, Any]]]:
    ranked_ids = {m["id"] for m in models if m.get("rank") is not None}
    index: Dict[str, List[Dict[str, Any]]] = {}
    matched_plans: List[Dict[str, Any]] = []

    for plan in plans:
        matched = [mid for mid in resolve_target_models(plan, models) if mid in ranked_ids]
        if not matched:
            continue
        plan["target_models"] = matched
        matched_plans.append(plan)

        entry = {
            "id": plan["id"],
            "provider": plan.get("provider"),
            "provider_display": plan.get("provider_display"),
            "plan": plan.get("plan"),
            "type": plan.get("type"),
            "badge": plan.get("badge"),
            "cost": plan.get("cost"),
            "cost_usd": plan.get("cost_usd"),
            "confidence": plan.get("confidence"),
            "data_date": plan.get("data_date"),
            "note": plan.get("note"),
            "url": plan.get("url"),
            "pricing_source": plan.get("pricing_source"),
            "source_url": plan.get("source_url"),
        }
        for model_id in matched:
            index.setdefault(model_id, []).append(dict(entry))

    for model_id, entries in index.items():
        # Deduplicate identical (provider, plan, cost) entries if any
        seen = set()
        deduped = []
        entries.sort(key=lambda e: cost_sort_value(e.get("cost")))
        for e in entries:
            sig = (e.get("provider"), e.get("plan"), e.get("cost"))
            if sig in seen:
                continue
            seen.add(sig)
            e["rank"] = len(deduped) + 1
            deduped.append(e)
        index[model_id] = deduped

    unmatched = ranked_ids - set(index)
    print(
        f"  Ranked models: {len(index)} with channel pricing, "
        f"{len(unmatched)} without ({len(matched_plans)} active plan entries matched)"
    )
    return index, matched_plans


def build_coding_plans(models: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    session = make_http_session()
    sources: Dict[str, str] = {}

    rap_payload, sources["real_api_pricing"] = fetch_real_api_pricing(session)
    rap_snapshot = rap_payload.get("generatedAt") or ""
    rap_mix = rap_payload.get("mix") or {"cache": 0.97, "input": 0.025, "output": 0.005}

    all_plans = build_real_api_pricing_plans(rap_payload)

    try:
        iteracompute_json, sources["iteracompute"] = fetch_text(
            ITERACOMPUTE_MODELS_URL, session
        )
    except Exception as exc:
        print(f"  Warning: IteraCompute models fetch failed ({exc}); skipping")
        iteracompute_json = ""
        sources["iteracompute"] = "unavailable"
    all_plans.extend(build_iteracompute_api_plans(iteracompute_json, models))

    all_plans.sort(key=lambda p: cost_sort_value(p.get("cost")))

    by_model, active_plans = build_by_model_index(all_plans, models or [])
    for idx, plan in enumerate(active_plans, start=1):
        plan["rank"] = idx

    return {
        "updated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "upstream_snapshot": rap_snapshot,
        "methodology": {
            "unit": "effective blended price (¥/M tokens, coding-agent token mix)",
            "cache_hit_rate": rap_mix.get("cache", DEFAULT_CACHE_HIT_RATE),
            "token_mix": (
                f"real-api-pricing standard mix ({rap_mix.get('cache', 0.97):.0%} cache / "
                f"{rap_mix.get('input', 0.025):.1%} input / {rap_mix.get('output', 0.005):.1%} output); "
                "direct measured totals kept as-is"
            ),
            "sort_by": "effective blended cost ascending",
            "upstream": "Fei-Craft/real-api-pricing (MIT code; third-party measurements include CC BY 4.0 awesome-coding-plan)",
            "upstream_url": REAL_API_PRICING_REPO,
            "upstream_snapshot": rap_snapshot,
            "iteracompute_api": "public keyless GET /v1/models USD per-1M text token pricing converted via USD_TO_CNY and agent_token_weights; aliases deduplicated per model family",
            "confidence_note": "Each entry retains upstream confidence (high / medium / low) and data_date",
            "target_scope": "all ranked leaderboard models",
            "usd_to_cny": USD_TO_CNY,
        },
        "sources": sources,
        "total_plans": len(active_plans),
        "by_model": by_model,
        "plans": active_plans,
    }


def save_coding_plans(payload: Dict[str, Any]) -> Path:
    OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")
    return OUTPUT_FILE


def main(models: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    print("Building coding plan leaderboard (syncing Fei-Craft/real-api-pricing)...")
    payload = build_coding_plans(models)
    path = save_coding_plans(payload)
    print(f"  Wrote {payload['total_plans']} active plans to {path}")
    for plan in payload["plans"][:5]:
        print(
            f"    #{plan['rank']} {plan['provider_display']} · {plan['plan']} "
            f"(¥{plan['cost']}/M, {plan.get('confidence')})"
        )
    return payload


if __name__ == "__main__":
    models = None
    models_file = Path(__file__).parent.parent / "data" / "models.json"
    if models_file.exists():
        with open(models_file, encoding="utf-8") as f:
            models = json.load(f).get("models", [])
    main(models)
