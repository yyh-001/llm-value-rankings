#!/usr/bin/env python3
"""
Fetch LLM model data from OpenRouter to calculate value rankings.
"""

import json
import os
import re
import statistics
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta
from pathlib import Path

import requests

# Configuration
OPENROUTER_API = "https://openrouter.ai/api/v1/models"
OPENROUTER_BENCHMARKS_API = "https://openrouter.ai/api/v1/benchmarks"
OUTPUT_DIR = Path(__file__).parent.parent / "data"
OUTPUT_FILE = OUTPUT_DIR / "models.json"
HISTORY_FILE = OUTPUT_DIR / "rank_history.json"
REPO_META_FILE = OUTPUT_DIR / "repo.json"
GITHUB_REPO = "yyh-001/llm-value-rankings"


def load_local_env():
    """Load .env.local / .env into os.environ when keys are not already set."""
    root = Path(__file__).parent.parent
    for name in (".env.local", ".env"):
        env_file = root / name
        if not env_file.exists():
            continue
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value

# Scoring: 2^((intelligence - 30) / 4) × speed^0.45 / price
# Every +4 AA points doubles capability weight; display scores use log10 normalization to [15, 100].
AA_CAPABILITY_FIELD = "intelligence_index"
MIN_INTELLIGENCE = 25
INTELLIGENCE_BASE = 30.0
INTELLIGENCE_DOUBLE_STEP = 4.0
SPEED_EXPONENT = 0.45
SCORE_DISPLAY_MIN = 15.0
SCORE_DISPLAY_MAX = 100.0
DEFAULT_CACHE_HIT_RATE = 0.95
INPUT_TOKEN_WEIGHT = 3
OUTPUT_TOKEN_WEIGHT = 1
USD_TO_CNY = 7.25

# Observed coding-agent token mix per request (OpenCode Go docs).
DEFAULT_AGENT_TOKEN_PATTERN = {"input": 800, "cached": 50_000, "output": 200}
AGENT_TOKEN_PATTERNS = [
    ("deepseek/deepseek-v4-flash-vision", {"input": 410, "cached": 71_300, "output": 310}),
    ("deepseek/deepseek-v4-flash", {"input": 410, "cached": 71_300, "output": 310}),
    ("deepseek/deepseek-v4-pro", {"input": 750, "cached": 82_000, "output": 290}),
    ("z-ai/glm-5.3-flash", {"input": 1_000, "cached": 55_000, "output": 200}),
    ("z-ai/glm-5.3", {"input": 700, "cached": 52_000, "output": 150}),
    ("z-ai/glm-5.2", {"input": 700, "cached": 52_000, "output": 150}),
    ("z-ai/glm-5.1", {"input": 700, "cached": 52_000, "output": 150}),
    ("openai/gpt-5.6-luna", {"input": 1_000, "cached": 50_000, "output": 220}),
    ("moonshotai/kimi-k3", {"input": 1_050, "cached": 76_500, "output": 300}),
    ("moonshotai/kimi-k2.7", {"input": 870, "cached": 55_000, "output": 200}),
    ("moonshotai/kimi-k2.6", {"input": 870, "cached": 55_000, "output": 200}),
    ("meituan/longcat-2.0", {"input": 920, "cached": 88_900, "output": 200}),
    ("minimax/minimax-m3", {"input": 510, "cached": 56_000, "output": 190}),
    ("minimax/minimax-m2.7", {"input": 300, "cached": 55_000, "output": 125}),
    ("meta/muse-spark", {"input": 620, "cached": 71_400, "output": 300}),
    ("xiaomi/mimo-v2.5-pro", {"input": 790, "cached": 86_000, "output": 305}),
    ("xiaomi/mimo-v2.5", {"input": 830, "cached": 71_500, "output": 295}),
    ("qwen/qwen3.8", {"input": 420, "cached": 66_000, "output": 200}),
    ("qwen/qwen3.7", {"input": 420, "cached": 66_000, "output": 200}),
    ("qwen/qwen3.6", {"input": 500, "cached": 57_000, "output": 190}),
    ("x-ai/grok-4.6", {"input": 390, "cached": 32_500, "output": 120}),
    ("tencent/hy3", {"input": 830, "cached": 71_500, "output": 295}),
]
# DeepSeek peak: CST 09:00-12:00 (3h) + 14:00-18:00 (4h). Off-peak is half of peak.
DEEPSEEK_PEAK_HOURS = 7
DEEPSEEK_OFF_PEAK_HOURS = 17
# Official provider API prices (CNY / 1M tokens) when OpenRouter resell pricing differs.
OFFICIAL_PRICING_CNY_PER_M = {
    "xiaomi/mimo-v2.5-pro": {
        "prompt": 3.0,
        "cache_read": 0.025,
        "completion": 6.0,
        "source_label": "Xiaomi MiMo 官方 API",
        "source_url": "https://mimo.mi.com/docs/zh-CN/price/pay-as-you-go",
    },
}

OPENROUTER_ENDPOINTS_API = "https://openrouter.ai/api/v1/models/{model_id}/endpoints"
OPENROUTER_MODEL_PAGE = "https://openrouter.ai/{model_id}"
ENDPOINT_FETCH_WORKERS = 8
PAGE_FETCH_WORKERS = 6
ENDPOINT_FETCH_TIMEOUT = 25
PAGE_FETCH_TIMEOUT = 30
USER_AGENT = (
    "LLM-Value-Rankings/1.0 (+https://yyh-001.github.io/llm-value-rankings/)"
)

# Provider logo mapping
PROVIDER_LOGOS = {
    "openai": "https://upload.wikimedia.org/wikipedia/commons/4/4d/OpenAI_Logo.svg",
    "anthropic": "https://upload.wikimedia.org/wikipedia/commons/7/78/Anthropic_logo.svg",
    "google": "https://upload.wikimedia.org/wikipedia/commons/2/2f/Google_2015_logo.svg",
    "meta": "https://upload.wikimedia.org/wikipedia/commons/7/7b/Meta_Platforms_Inc._logo.svg",
    "mistral": "https://upload.wikimedia.org/wikipedia/commons/e/e5/Mistral_AI_logo.svg",
    "deepseek": "https://upload.wikimedia.org/wikipedia/commons/9/91/DeepSeek_logo.svg",
    "qwen": "https://upload.wikimedia.org/wikipedia/commons/9/9e/Alibaba_Cloud_logo.svg",
    "xai": "https://upload.wikimedia.org/wikipedia/commons/5/55/X.ai_logo.svg",
    "cohere": "https://upload.wikimedia.org/wikipedia/commons/5/5e/Cohere_logo.svg",
    "amazon": "https://upload.wikimedia.org/wikipedia/commons/a/a9/Amazon_logo.svg",
}

# Provider name normalization
PROVIDER_NAMES = {
    "openai": "OpenAI",
    "anthropic": "Anthropic",
    "google": "Google",
    "meta": "Meta",
    "mistral": "Mistral",
    "deepseek": "DeepSeek",
    "alibaba": "Alibaba",
    "xai": "xAI",
    "cohere": "Cohere",
    "amazon": "Amazon",
    "nvidia": "NVIDIA",
    "microsoft": "Microsoft",
}


def fetch_openrouter_models():
    """Fetch model data from OpenRouter API."""
    print("Fetching models from OpenRouter...")
    try:
        response = make_http_session().get(OPENROUTER_API, timeout=30)
        response.raise_for_status()
        data = response.json()
        models = data.get("data", [])
        print(f"  Found {len(models)} models from OpenRouter")
        return models
    except Exception as e:
        print(f"  Error fetching OpenRouter models: {e}")
        return []


def extract_provider(model_id):
    """Extract provider name from model ID."""
    parts = model_id.split("/")
    if len(parts) >= 2:
        return parts[0].lower()
    return "unknown"


def get_provider_display_name(provider_id):
    """Get display name for provider."""
    return PROVIDER_NAMES.get(provider_id, provider_id.title())


def make_http_session():
    """HTTP session that ignores broken local proxy env and sends OpenRouter auth when set."""
    session = requests.Session()
    session.trust_env = False
    session.headers.update({"User-Agent": USER_AGENT, "Accept": "text/html,application/json"})
    api_key = os.environ.get("OPENROUTER_API_KEY")
    if api_key:
        session.headers["Authorization"] = f"Bearer {api_key}"
    return session


def get_openrouter_headers():
    """Headers for OpenRouter API; optional API key unlocks latency/throughput stats."""
    headers = {"Accept": "application/json"}
    api_key = os.environ.get("OPENROUTER_API_KEY")
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    return headers


def price_per_million(token_price):
    """Convert OpenRouter per-token price string to USD per 1M tokens."""
    if token_price is None or token_price == "":
        return None
    value = float(token_price)
    if value == 0:
        return 0.0
    return round(value * 1_000_000, 6)


def parse_p50_stat(stat):
    """Extract p50 from OpenRouter percentile stats (number or {p50: ...})."""
    if stat is None:
        return None
    if isinstance(stat, (int, float)):
        return float(stat)
    if isinstance(stat, dict):
        p50 = stat.get("p50")
        return float(p50) if p50 is not None else None
    return None


def normalize_latency_seconds(latency):
    """Normalize latency to seconds (API may return seconds or milliseconds)."""
    if latency is None:
        return None
    if latency > 20:
        return round(latency / 1000, 3)
    return round(latency, 3)


def weighted_average(values, weights):
    """Weighted average; falls back to simple mean when weights are missing."""
    if not values:
        return None
    if not weights or len(weights) != len(values):
        return round(sum(values) / len(values), 6)
    total_weight = sum(weights)
    if total_weight <= 0:
        return round(sum(values) / len(values), 6)
    return round(sum(v * w for v, w in zip(values, weights)) / total_weight, 6)


def blend_token_price(input_price, output_price):
    """Blend input/output $/1M rates using typical chat token mix (3:1 input:output)."""
    if input_price is None or output_price is None:
        return None
    total_weight = INPUT_TOKEN_WEIGHT + OUTPUT_TOKEN_WEIGHT
    return round(
        (INPUT_TOKEN_WEIGHT * input_price + OUTPUT_TOKEN_WEIGHT * output_price) / total_weight,
        4,
    )


def get_agent_token_pattern(model_id=None):
    """Return coding-agent token counts per request for a model (or default)."""
    if not model_id:
        return dict(DEFAULT_AGENT_TOKEN_PATTERN)
    normalized = model_id.lower()
    for prefix, pattern in AGENT_TOKEN_PATTERNS:
        if normalized == prefix or normalized.startswith(prefix + "/") or normalized.startswith(prefix):
            return dict(pattern)
    return dict(DEFAULT_AGENT_TOKEN_PATTERN)


def agent_token_weights(pattern=None):
    pattern = pattern or DEFAULT_AGENT_TOKEN_PATTERN
    total = pattern["input"] + pattern["cached"] + pattern["output"]
    if total <= 0:
        return 0.0, 0.0, 0.0
    return (
        pattern["input"] / total,
        pattern["cached"] / total,
        pattern["output"] / total,
    )


def agent_blended_price(prompt, cache_read, completion, pattern=None):
    """Blend $/1M rates using observed agent token mix (fresh in / cache / out)."""
    if prompt is None or completion is None:
        return None
    w_in, w_cache, w_out = agent_token_weights(pattern)
    if cache_read is None:
        return round((w_in + w_cache) * prompt + w_out * completion, 4)
    return round(w_in * prompt + w_cache * cache_read + w_out * completion, 4)


def agent_list_blended_price(prompt, completion, pattern=None):
    """Agent-mix list price: all input-side tokens billed at prompt rate."""
    if prompt is None or completion is None:
        return None
    w_in, w_cache, w_out = agent_token_weights(pattern)
    return round((w_in + w_cache) * prompt + w_out * completion, 4)


def attach_agent_token_mix(pricing, model_id=None):
    if not pricing:
        return pricing
    pattern = get_agent_token_pattern(model_id)
    w_in, w_cache, w_out = agent_token_weights(pattern)
    pricing["agent_token_mix"] = {
        "fresh_input": round(w_in, 4),
        "cached": round(w_cache, 4),
        "output": round(w_out, 4),
    }
    return pricing


def effective_input_price(prompt, cache_read, cache_hit_rate):
    """Apply cache-hit discount to input price when cache read pricing exists."""
    if prompt is None:
        return None
    if cache_read is not None and cache_hit_rate is not None:
        return prompt * (1 - cache_hit_rate) + cache_read * cache_hit_rate
    return prompt


def get_list_blended_price(pricing, model_id=None):
    """List-price blended rate from catalog pricing ($/1M tokens)."""
    if not pricing:
        return None

    prompt_price = price_per_million(pricing.get("prompt"))
    completion_price = price_per_million(pricing.get("completion"))

    if prompt_price is None or completion_price is None:
        return None
    if prompt_price == 0 and completion_price == 0:
        return None

    pattern = get_agent_token_pattern(model_id)
    return agent_list_blended_price(prompt_price, completion_price, pattern)


def refresh_pricing_blended(pricing, model_id=None):
    """Recompute blended prices from stored prompt/completion/cache fields."""
    if not pricing:
        return pricing

    prompt = pricing.get("prompt")
    completion = pricing.get("completion")
    if prompt is None or completion is None:
        return pricing

    cache_read = pricing.get("cache_read")
    pattern = get_agent_token_pattern(model_id)
    pricing.pop("cache_hit_rate", None)
    pricing["blended_list"] = agent_list_blended_price(prompt, completion, pattern)
    pricing["blended"] = agent_blended_price(prompt, cache_read, completion, pattern)
    return attach_agent_token_mix(pricing, model_id)


def cny_per_m_to_usd_per_m(cny):
    """Convert CNY / 1M tokens to USD / 1M tokens."""
    return round(float(cny) / USD_TO_CNY, 6)


def usd_pricing_from_cny(prompt, cache_read, completion, model_id=None):
    """Build USD pricing fields from CNY / 1M token rates."""
    return refresh_pricing_blended(
        {
            "prompt": cny_per_m_to_usd_per_m(prompt),
            "completion": cny_per_m_to_usd_per_m(completion),
            "cache_read": cny_per_m_to_usd_per_m(cache_read),
        },
        model_id=model_id,
    )


def time_weighted_cny_rates(spec):
    """Average peak/off-peak CNY rates by clock hours in a day."""
    peak = spec["peak"]
    off_peak = spec["off_peak"]
    peak_hours = spec.get("peak_hours", DEEPSEEK_PEAK_HOURS)
    off_peak_hours = spec.get("off_peak_hours", DEEPSEEK_OFF_PEAK_HOURS)
    total_hours = peak_hours + off_peak_hours
    return {
        key: (peak[key] * peak_hours + off_peak[key] * off_peak_hours) / total_hours
        for key in ("prompt", "cache_read", "completion")
    }


def apply_official_pricing_override(model_id, pricing_payload):
    """Replace pricing with official provider API rates when configured."""
    spec = OFFICIAL_PRICING_CNY_PER_M.get(model_id)
    if not spec:
        return pricing_payload

    if "peak" in spec and "off_peak" in spec:
        weighted = time_weighted_cny_rates(spec)
        updated = usd_pricing_from_cny(
            weighted["prompt"], weighted["cache_read"], weighted["completion"], model_id
        )
        updated["tod"] = {
            "scheme": "peak_off_peak",
            "peak": usd_pricing_from_cny(
                spec["peak"]["prompt"],
                spec["peak"]["cache_read"],
                spec["peak"]["completion"],
                model_id,
            ),
            "off_peak": usd_pricing_from_cny(
                spec["off_peak"]["prompt"],
                spec["off_peak"]["cache_read"],
                spec["off_peak"]["completion"],
                model_id,
            ),
        }
    else:
        updated = usd_pricing_from_cny(
            spec["prompt"], spec["cache_read"], spec["completion"], model_id
        )
    updated["pricing_source"] = spec.get("source_label")
    updated["pricing_source_url"] = spec.get("source_url")
    return updated


def apply_pricing_channel_label(model_id, pricing_payload):
    """Ensure every model has a visible pricing channel label."""
    if not pricing_payload:
        return pricing_payload

    if not pricing_payload.get("pricing_source"):
        pricing_payload["pricing_source"] = "OpenRouter"
        pricing_payload["pricing_source_url"] = OPENROUTER_MODEL_PAGE.format(model_id=model_id)
    return pricing_payload


def fetch_model_endpoints(model_id, session=None):
    """Fetch per-provider endpoint stats for a model."""
    url = OPENROUTER_ENDPOINTS_API.format(model_id=model_id)
    http = session or requests
    try:
        response = http.get(
            url,
            headers=get_openrouter_headers(),
            timeout=ENDPOINT_FETCH_TIMEOUT,
        )
        response.raise_for_status()
        payload = response.json().get("data") or {}
        return payload.get("endpoints") or []
    except Exception as exc:
        print(f"  Warning: endpoints for {model_id}: {exc}")
        return []


def fetch_endpoints_batch(model_ids):
    """Fetch endpoint stats for many models in parallel."""
    unique_ids = list(dict.fromkeys(model_ids))
    results = {}
    session = make_http_session()
    session.headers.update(get_openrouter_headers())

    print(f"Fetching OpenRouter endpoint stats for {len(unique_ids)} models...")
    with ThreadPoolExecutor(max_workers=ENDPOINT_FETCH_WORKERS) as executor:
        futures = {
            executor.submit(fetch_model_endpoints, model_id, session): model_id
            for model_id in unique_ids
        }
        done = 0
        for future in as_completed(futures):
            model_id = futures[future]
            try:
                results[model_id] = future.result()
            except Exception as exc:
                print(f"  Warning: failed endpoints for {model_id}: {exc}")
                results[model_id] = []
            done += 1
            if done % 50 == 0 or done == len(unique_ids):
                print(f"  Endpoints progress: {done}/{len(unique_ids)}")

    with_stats = sum(
        1
        for endpoints in results.values()
        if aggregate_endpoint_metrics(endpoints).get("throughput") is not None
    )
    print(f"  Models with live throughput data: {with_stats}/{len(unique_ids)}")
    return results


def scrape_model_page_performance(model_id, session=None):
    """
    Scrape throughput / TTFT from an OpenRouter model page via Next.js RSC payload.

    Plain HTML is client-rendered and empty; the RSC response embeds provider stats.
    """
    url = OPENROUTER_MODEL_PAGE.format(model_id=model_id)
    http = session or make_http_session()
    try:
        response = http.get(
            url,
            headers={
                "RSC": "1",
                "Accept": "text/x-component",
                "User-Agent": USER_AGENT,
            },
            timeout=PAGE_FETCH_TIMEOUT,
        )
        response.raise_for_status()
        payload = response.text
    except Exception as exc:
        print(f"  Warning: page scrape for {model_id}: {exc}")
        return {"throughput": None, "ttft": None}

    throughputs = []
    latencies = []

    for match in re.finditer(
        r'"throughput_last_30m"\s*:\s*(\{[^}]+\})',
        payload,
    ):
        block = match.group(1)
        p50_match = re.search(r'"p50"\s*:\s*([\d.]+)', block)
        if p50_match:
            throughputs.append(float(p50_match.group(1)))

    for match in re.finditer(
        r'"throughput_last_30m"\s*:\s*(?:\{"p50"\s*:\s*([\d.]+)\}|([\d.]+))',
        payload,
    ):
        value = match.group(1) or match.group(2)
        if value:
            throughputs.append(float(value))

    for match in re.finditer(
        r'"latency_last_30m"\s*:\s*(?:\{"p50"\s*:\s*([\d.]+)\}|([\d.]+))',
        payload,
    ):
        value = match.group(1) or match.group(2)
        if value:
            latencies.append(normalize_latency_seconds(float(value)))

    for value in re.findall(r'p50_throughput(?:_last_30m)?":(\d+(?:\.\d+)?)', payload):
        throughputs.append(float(value))

    for value in re.findall(r'p50_latency(?:_last_30m)?":(\d+(?:\.\d+)?)', payload):
        latencies.append(normalize_latency_seconds(float(value)))

    throughput = round(sum(throughputs) / len(throughputs), 1) if throughputs else None
    ttft = round(min(latencies), 3) if latencies else None
    return {"throughput": throughput, "ttft": ttft}


def fetch_page_stats_batch(model_ids, endpoints_map):
    """Scrape OpenRouter model pages for models missing endpoint throughput."""
    need_scrape = [
        model_id
        for model_id in model_ids
        if aggregate_endpoint_metrics(endpoints_map.get(model_id, [])).get("throughput") is None
    ]
    results = {}
    if not need_scrape:
        return results

    session = make_http_session()
    print(f"Scraping OpenRouter model pages for speed: {len(need_scrape)} models...")
    with ThreadPoolExecutor(max_workers=PAGE_FETCH_WORKERS) as executor:
        futures = {
            executor.submit(scrape_model_page_performance, model_id, session): model_id
            for model_id in need_scrape
        }
        done = 0
        for future in as_completed(futures):
            model_id = futures[future]
            try:
                results[model_id] = future.result()
            except Exception as exc:
                print(f"  Warning: page stats for {model_id}: {exc}")
                results[model_id] = {"throughput": None, "ttft": None, "intelligence": None}
            done += 1
            if done % 50 == 0 or done == len(need_scrape):
                print(f"  Page scrape progress: {done}/{len(need_scrape)}")

    with_stats = sum(1 for stats in results.values() if stats.get("throughput") is not None)
    print(f"  Models with scraped throughput: {with_stats}/{len(need_scrape)}")
    return results


def aggregate_endpoint_metrics(endpoints, model_id=None):
    """
    Aggregate provider endpoint stats into model-level speed, TTFT, and effective price.

    Speed uses uptime-weighted average of provider p50 throughput.
    TTFT uses the lowest provider latency.
    Blended price uses observed coding-agent token mix per model.
    """
    healthy = [ep for ep in endpoints if ep.get("status") == 0]
    if not healthy:
        healthy = list(endpoints)

    throughputs = []
    throughput_weights = []
    latencies = []
    prompt_prices = []
    prompt_weights = []
    completion_prices = []
    completion_weights = []
    cache_reads = []
    cache_weights = []
    has_cache = False

    for ep in healthy:
        pricing = ep.get("pricing") or {}
        prompt = price_per_million(pricing.get("prompt"))
        completion = price_per_million(pricing.get("completion"))
        cache_read = price_per_million(pricing.get("input_cache_read"))

        if prompt is None and completion is None:
            continue

        weight = ep.get("uptime_last_1d") or ep.get("uptime_last_30m") or 1.0

        if prompt is not None:
            prompt_prices.append(prompt)
            prompt_weights.append(weight)
            if cache_read is not None:
                has_cache = True
                cache_reads.append(cache_read)
                cache_weights.append(weight)

        if completion is not None:
            completion_prices.append(completion)
            completion_weights.append(weight)

        throughput = parse_p50_stat(ep.get("throughput_last_30m"))
        if throughput is not None and throughput > 0:
            throughputs.append(throughput)
            throughput_weights.append(weight)

        latency = normalize_latency_seconds(parse_p50_stat(ep.get("latency_last_30m")))
        if latency is not None and latency > 0:
            latencies.append(latency)

    prompt_list = weighted_average(prompt_prices, prompt_weights)
    completion_list = weighted_average(completion_prices, completion_weights)
    cache_read_avg = weighted_average(cache_reads, cache_weights)
    pattern = get_agent_token_pattern(model_id)

    blended_list = None
    blended_effective = None
    if prompt_list is not None and completion_list is not None:
        blended_list = agent_list_blended_price(prompt_list, completion_list, pattern)
        blended_effective = agent_blended_price(
            prompt_list, cache_read_avg, completion_list, pattern
        )

    throughput_weighted = weighted_average(throughputs, throughput_weights)

    return {
        "throughput": round(throughput_weighted, 1) if throughput_weighted is not None else None,
        "ttft": min(latencies) if latencies else None,
        "prompt_list": prompt_list,
        "completion_list": completion_list,
        "cache_read": cache_read_avg,
        "cache_hit_rate": round(agent_token_weights(pattern)[1], 4) if has_cache else None,
        "blended_list": blended_list,
        "blended_effective": blended_effective,
        "endpoint_count": len(healthy),
    }


def build_pricing_payload(catalog_pricing, endpoint_metrics, model_id=None):
    """Merge catalog list prices with endpoint-derived effective prices."""
    prompt_list = endpoint_metrics.get("prompt_list")
    completion_list = endpoint_metrics.get("completion_list")

    if prompt_list is None:
        prompt_list = price_per_million((catalog_pricing or {}).get("prompt"))
    if completion_list is None:
        completion_list = price_per_million((catalog_pricing or {}).get("completion"))

    cache_read = endpoint_metrics.get("cache_read")
    if cache_read is None and catalog_pricing:
        cache_read = price_per_million(catalog_pricing.get("input_cache_read"))

    blended_effective = endpoint_metrics.get("blended_effective")
    blended_list = endpoint_metrics.get("blended_list")
    pattern = get_agent_token_pattern(model_id)
    if blended_list is None and prompt_list is not None and completion_list is not None:
        blended_list = agent_list_blended_price(prompt_list, completion_list, pattern)
    if blended_effective is None and prompt_list is not None and completion_list is not None:
        blended_effective = agent_blended_price(
            prompt_list, cache_read, completion_list, pattern
        )
    if blended_list is None:
        blended_list = get_list_blended_price(catalog_pricing, model_id)
    blended = blended_effective or blended_list

    payload = {
        "prompt": prompt_list,
        "completion": completion_list,
        "cache_read": cache_read,
        "blended": blended,
        "blended_list": blended_list,
    }
    return attach_agent_token_mix(payload, model_id)


def is_text_llm(model):
    """Return True only for text-output LLMs (exclude image generation models)."""
    architecture = model.get("architecture") or {}
    output_modalities = architecture.get("output_modalities") or []
    if "image" in output_modalities:
        return False
    model_id = model.get("id", "")
    if model_id in ("openrouter/auto",):
        return False
    return True


def is_rankable_model(model):
    """Return True for canonical, non-variant models suitable for the leaderboard."""
    if not is_text_llm(model):
        return False

    model_id = str(model.get("id") or "").strip().lower()
    canonical_slug = str(model.get("canonical_slug") or "").strip().lower()
    if not model_id:
        return False

    # `~family-latest` is a moving router alias, not a reproducible snapshot.
    if model_id.startswith("~") or canonical_slug.startswith("~"):
        return False
    if model_id.endswith("-latest") or canonical_slug.endswith("-latest"):
        return False

    # Keep one canonical entry instead of :free/:nitro/:batch-style variants.
    if ":" in model_id:
        return False
    return True


def normalize_permaslug(slug):
    """Normalize OpenRouter permaslugs for benchmark lookup."""
    if not slug:
        return ""
    normalized = slug.lower().split(":")[0]
    normalized = normalized.replace(".", "-")
    normalized = re.sub(r"-\d{4}-\d{2}-\d{2}$", "", normalized)
    normalized = re.sub(r"-\d{8}$", "", normalized)
    return normalized


def model_family_key(model):
    """Return a stable family key shared by dated snapshots of one model."""
    model_id = str(model.get("id") or "")
    canonical_slug = str(model.get("canonical_slug") or "")
    key = normalize_permaslug(canonical_slug or model_id)
    if not key:
        return ""

    # Some older catalog records only expose a short MMDD suffix in `id`.
    return re.sub(r"-(0[1-9]|1[0-2])[0-3]\d$", "", key)


def model_release_sort_key(model):
    """Sort snapshots by release date, then OpenRouter catalog creation time."""
    canonical_slug = str(model.get("canonical_slug") or "").lower().split(":")[0]
    dated = re.search(r"-(\d{8})$", canonical_slug)
    release_date = int(dated.group(1)) if dated else 0

    try:
        created = int(model.get("created") or 0)
    except (TypeError, ValueError):
        created = 0
    return (release_date, created, canonical_slug, str(model.get("id") or ""))


def select_latest_models(models):
    """Keep the newest canonical snapshot for each logical model family."""
    latest = {}
    for model in models:
        if not is_rankable_model(model):
            continue
        family = model_family_key(model)
        if not family:
            continue
        current = latest.get(family)
        if current is None or model_release_sort_key(model) > model_release_sort_key(current):
            latest[family] = model

    selected = list(latest.values())
    print(
        f"  Selected {len(selected)} canonical latest models "
        f"from {len(models)} OpenRouter catalog entries"
    )
    return selected


def slug_tokens(slug):
    """Tokenize a slug for fuzzy matching (handles claude-5-fable vs claude-fable-5)."""
    normalized = normalize_permaslug(slug)
    tokens = []
    for segment in normalized.split("/"):
        tokens.extend(part for part in segment.split("-") if part)
    return tuple(sorted(tokens))


def extract_embedded_aa_score(model):
    """Read AA intelligence_index attached to an OpenRouter model record."""
    benchmarks = model.get("benchmarks") or {}
    artificial_analysis = benchmarks.get("artificial_analysis") or {}
    value = artificial_analysis.get(AA_CAPABILITY_FIELD)
    if value is None:
        return None
    return round(float(value))


def benchmark_match_score(model_slug, benchmark_slug):
    """Score slug similarity for benchmark fallback (exact or token-reorder only)."""
    if not model_slug or not benchmark_slug:
        return 0

    left_raw = str(model_slug).lower().split(":")[0]
    right_raw = str(benchmark_slug).lower().split(":")[0]
    if left_raw == right_raw:
        return 110

    left = normalize_permaslug(model_slug)
    right = normalize_permaslug(benchmark_slug)
    if left == right:
        return 100
    if slug_tokens(left) == slug_tokens(right):
        return 90
    return 0


def build_intelligence_map(benchmark_rows, openrouter_models):
    """Map model IDs to AA scores, preferring exact authenticated benchmark rows."""
    scored_rows = [
        row
        for row in benchmark_rows
        if row.get(AA_CAPABILITY_FIELD) is not None and row.get("model_permaslug")
    ]
    intelligence_map = {}
    embedded_count = 0
    slug_count = 0

    for model in openrouter_models:
        model_id = model.get("id")
        if not model_id:
            continue

        embedded = extract_embedded_aa_score(model)
        if embedded is not None:
            intelligence_map[model_id] = embedded
            embedded_count += 1

    for model in openrouter_models:
        model_id = model.get("id")
        if not model_id:
            continue

        best_score = 0
        best_intel = None
        for row in scored_rows:
            permaslug = row["model_permaslug"]
            score = max(
                benchmark_match_score(model_id, permaslug),
                benchmark_match_score(model.get("canonical_slug"), permaslug),
            )
            if score > best_score:
                best_score = score
                best_intel = round(float(row[AA_CAPABILITY_FIELD]))

        # Prefer an authenticated exact/normalized API match over a stale
        # embedded value; only use token-reordered matching when no embedded
        # score exists at all.
        if best_intel is not None and (
            best_score >= 100
            or (model_id not in intelligence_map and best_score >= 90)
        ):
            intelligence_map[model_id] = best_intel
            slug_count += 1

    print(f"  Embedded AA {AA_CAPABILITY_FIELD}: {embedded_count}, slug fallback: {slug_count}")
    return intelligence_map



def fetch_openrouter_intelligence_scores(openrouter_models):
    """
    Build capability scores from OpenRouter model records and benchmarks API.

    Uses the authenticated AA benchmark snapshot when available, falling back to
    scores embedded in the model catalog when the endpoint is unavailable.
    """
    embedded_map = build_intelligence_map([], openrouter_models)
    api_key = os.environ.get("OPENROUTER_API_KEY")
    if not api_key:
        print(
            "  Warning: OPENROUTER_API_KEY not set; "
            f"using {len(embedded_map)} embedded benchmark scores"
        )
        return embedded_map

    print(f"Fetching AA {AA_CAPABILITY_FIELD} from OpenRouter...")
    session = make_http_session()
    try:
        response = session.get(
            OPENROUTER_BENCHMARKS_API,
            params={
                "source": "artificial-analysis",
            },
            headers=get_openrouter_headers(),
            timeout=ENDPOINT_FETCH_TIMEOUT,
        )
        response.raise_for_status()
        payload = response.json()
    except Exception as exc:
        print(f"  Error fetching OpenRouter benchmarks: {exc}")
        if embedded_map:
            print(
                "  Falling back to "
                f"{len(embedded_map)} embedded benchmark scores"
            )
        return embedded_map

    rows = payload.get("data", [])
    intelligence_map = build_intelligence_map(rows, openrouter_models)
    with_scores = sum(1 for row in rows if row.get(AA_CAPABILITY_FIELD) is not None)

    meta = payload.get("meta") or {}
    as_of = meta.get("as_of")
    print(f"  Loaded {len(rows)} benchmark rows ({with_scores} with {AA_CAPABILITY_FIELD})")
    print(f"  Matched {len(intelligence_map)} OpenRouter models")
    if as_of:
        print(f"  Benchmark snapshot: {as_of}")
    return intelligence_map


def fetch_intelligence_scores(openrouter_models):
    """Fetch intelligence scores from OpenRouter."""
    return fetch_openrouter_intelligence_scores(openrouter_models)


def compute_avg_intelligence(intelligence_map):
    """Mean intelligence across models with AA benchmark scores."""
    values = list(intelligence_map.values())
    if not values:
        return None
    return sum(values) / len(values)


def lookup_intelligence_score(model_id, intelligence_map):
    """Resolve intelligence for an OpenRouter model."""
    return intelligence_map.get(model_id)


def transform_capability_score(raw, avg=None):
    """
    Exponential capability curve: 2^((raw - 30) / 4).

    Every +4 AA Intelligence points doubles capability weight. Independent of
    catalog mean drift and free of cliffs near MIN_INTELLIGENCE.
    """
    if raw is None or raw < MIN_INTELLIGENCE:
        return None
    return 2.0 ** ((float(raw) - INTELLIGENCE_BASE) / INTELLIGENCE_DOUBLE_STEP)


def calculate_value_scores(intelligence, price, speed, avg_intelligence=None):
    """
    Calculate raw value score: 2^((intelligence - 30) / 4) × speed^0.45 / price.

    Models below MIN_INTELLIGENCE are excluded. Normalized to 15–100 on a log10
    scale in rank_models() while retaining exact raw ordering.
    """
    if intelligence is None or price is None or price <= 0:
        return None

    if intelligence < MIN_INTELLIGENCE:
        return None

    if speed is None or speed <= 0:
        return None

    capability = transform_capability_score(intelligence, avg_intelligence)
    if capability is None or capability <= 0:
        return None

    return capability * (float(speed) ** SPEED_EXPONENT) / float(price)


def process_models(openrouter_models, intelligence_map, endpoints_map, page_stats_map):
    """Process and combine model data from OpenRouter + endpoint/page stats."""
    processed = []
    seen = set()
    avg_intelligence = compute_avg_intelligence(intelligence_map)

    for model in openrouter_models:
        model_id = model.get("id", "")
        if not is_rankable_model(model):
            continue

        provider = extract_provider(model_id)
        model_name = model.get("name", "")

        pricing = model.get("pricing")
        if not pricing:
            continue

        endpoint_metrics = aggregate_endpoint_metrics(endpoints_map.get(model_id, []), model_id)
        pricing_payload = build_pricing_payload(pricing, endpoint_metrics, model_id)
        pricing_payload = apply_official_pricing_override(model_id, pricing_payload)
        pricing_payload = apply_pricing_channel_label(model_id, pricing_payload)
        blended_price = pricing_payload.get("blended")
        if blended_price is None or blended_price <= 0:
            continue

        page_stats = page_stats_map.get(model_id) or {}
        intelligence = lookup_intelligence_score(model_id, intelligence_map)
        speed = endpoint_metrics.get("throughput") or page_stats.get("throughput")
        ttft = endpoint_metrics.get("ttft") or page_stats.get("ttft")

        if "distill" in model_id.lower():
            value_score = None
        else:
            value_score = calculate_value_scores(
                intelligence, blended_price, speed, avg_intelligence
            )

        family = model_family_key(model) or model_id
        if family in seen:
            continue
        seen.add(family)

        processed.append({
            "id": model_id,
            "name": model_name or model_id.split("/")[-1],
            "provider": provider,
            "provider_display": get_provider_display_name(provider),
            "context_length": model.get("context_length"),
            "pricing": pricing_payload,
            "intelligence_score": intelligence,
            "speed": speed,
            "ttft": ttft,
            "value_score": value_score,
            "created": model.get("created"),
            "description": model.get("description", ""),
        })

    return processed


def rank_models(models):
    """Rank models by raw value score, excluding distill models.

    Display scores are log10-normalized to [SCORE_DISPLAY_MIN, SCORE_DISPLAY_MAX]
    so the top model is 100.0 while preserving discrimination across wide price ranges.
    """
    import math

    ranked = [m for m in models if m["value_score"] is not None and "distill" not in m["id"].lower()]
    unranked = [m for m in models if m["value_score"] is None or "distill" in m["id"].lower()]

    ranked.sort(key=lambda x: x["value_score"], reverse=True)

    raw_logs = [math.log10(m["value_score"]) for m in ranked if m["value_score"] > 0]
    log_max = max(raw_logs) if raw_logs else 0.0
    log_min = min(raw_logs) if raw_logs else 0.0
    span = log_max - log_min

    for i, model in enumerate(ranked, 1):
        raw = float(model["value_score"])
        model["rank"] = i
        model["raw_value_score"] = round(raw, 6)
        if span > 0 and raw > 0:
            norm = SCORE_DISPLAY_MIN + (SCORE_DISPLAY_MAX - SCORE_DISPLAY_MIN) * (
                (math.log10(raw) - log_min) / span
            )
            model["value_score"] = round(norm, 1)
        else:
            model["value_score"] = SCORE_DISPLAY_MAX

    for model in unranked:
        model["rank"] = None
        model["raw_value_score"] = None
        model["value_score"] = None

    return ranked + unranked


def load_rank_history():
    """Load daily rank snapshots."""
    if not HISTORY_FILE.exists():
        return {"snapshots": {}}
    with open(HISTORY_FILE, encoding="utf-8") as f:
        data = json.load(f)
    if "snapshots" not in data:
        return {"snapshots": data}
    return data


def save_rank_history(history):
    """Persist rank snapshots, keeping the last 30 days."""
    snapshots = history.get("snapshots", {})
    cutoff = (datetime.utcnow() - timedelta(days=30)).strftime("%Y-%m-%d")
    history["snapshots"] = {
        day: ranks for day, ranks in snapshots.items() if day >= cutoff
    }
    with open(HISTORY_FILE, "w", encoding="utf-8") as f:
        json.dump(history, f, indent=2, ensure_ascii=False)


def get_yesterday_ranks(history):
    """Return the most recent snapshot before today."""
    today = datetime.utcnow().strftime("%Y-%m-%d")
    snapshots = history.get("snapshots", {})
    previous_days = sorted(day for day in snapshots if day < today)
    if not previous_days:
        return None, {}
    compare_day = previous_days[-1]
    return compare_day, snapshots[compare_day]


def seed_yesterday_from_previous_output(history):
    """Use the previous models.json as yesterday's baseline on first comparison."""
    _, yesterday_ranks = get_yesterday_ranks(history)
    if yesterday_ranks:
        return
    if not OUTPUT_FILE.exists():
        return
    with open(OUTPUT_FILE, encoding="utf-8") as f:
        previous = json.load(f)
    old_ranks = {
        m["id"]: m["rank"]
        for m in previous.get("models", [])
        if m.get("rank") is not None
    }
    if not old_ranks:
        return
    yesterday = (datetime.utcnow() - timedelta(days=1)).strftime("%Y-%m-%d")
    history.setdefault("snapshots", {})[yesterday] = old_ranks
    save_rank_history(history)
    print(f"  Seeded baseline ranks from previous data ({len(old_ranks)} models)")


def apply_rank_changes(models, history):
    """Attach day-over-day rank change vs the previous snapshot."""
    compare_day, yesterday_ranks = get_yesterday_ranks(history)
    today = datetime.utcnow().strftime("%Y-%m-%d")

    for model in models:
        rank = model.get("rank")
        if rank is None:
            model["rank_change"] = None
            model["rank_new"] = False
            continue

        previous_rank = yesterday_ranks.get(model["id"])
        if previous_rank is None:
            model["rank_change"] = None
            model["rank_new"] = bool(yesterday_ranks)
        else:
            model["rank_change"] = previous_rank - rank
            model["rank_new"] = False

    current_ranks = {
        model["id"]: model["rank"]
        for model in models
        if model.get("rank") is not None
    }
    history.setdefault("snapshots", {})[today] = current_ranks
    save_rank_history(history)

    return compare_day


def save_data(models, compare_day=None, avg_intelligence=None, avg_intelligence_count=None):
    """Save processed data to JSON file."""
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    data = {
        "updated_at": datetime.utcnow().isoformat() + "Z",
        "total_models": len(models),
        "ranked_models": len([m for m in models if m["rank"] is not None]),
        "rank_compared_to": compare_day,
    }
    if avg_intelligence is not None:
        data["avg_intelligence"] = round(avg_intelligence, 2)
    if avg_intelligence_count is not None:
        data["avg_intelligence_count"] = avg_intelligence_count
    data["models"] = models

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)

    print(f"\nData saved to {OUTPUT_FILE}")
    print(f"  Total models: {data['total_models']}")
    print(f"  Ranked models: {data['ranked_models']}")
    if avg_intelligence is not None:
        print(f"  Avg intelligence: {data['avg_intelligence']} ({data.get('avg_intelligence_count', '?')} models)")
    print(f"  Updated at: {data['updated_at']}")


def fetch_repo_meta():
    """Fetch GitHub repo star count for static hosting (avoids browser API limits)."""
    print("Fetching GitHub repo meta...")
    try:
        response = requests.get(
            f"https://api.github.com/repos/{GITHUB_REPO}",
            headers={"Accept": "application/vnd.github.v3+json"},
            timeout=15,
        )
        if response.ok:
            stars = response.json().get("stargazers_count")
            if isinstance(stars, int):
                meta = {
                    "repo": GITHUB_REPO,
                    "stars": stars,
                    "updated_at": datetime.utcnow().isoformat() + "Z",
                }
                OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
                with open(REPO_META_FILE, "w", encoding="utf-8") as f:
                    json.dump(meta, f, indent=2, ensure_ascii=False)
                print(f"  GitHub stars: {stars}")
                return
        print(f"  Warning: GitHub API returned {response.status_code}")
    except Exception as exc:
        print(f"  Warning: failed to fetch repo meta: {exc}")

    if REPO_META_FILE.exists():
        print("  Keeping existing repo.json")
        return

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    with open(REPO_META_FILE, "w", encoding="utf-8") as f:
        json.dump({"repo": GITHUB_REPO, "stars": None, "updated_at": None}, f, indent=2)


def main():
    """Main entry point."""
    load_local_env()
    print("=" * 60)
    print("LLM Value Rankings - Data Fetcher")
    print("=" * 60)

    # Fetch data
    catalog_models = fetch_openrouter_models()
    if not catalog_models:
        print("Error: No models fetched from OpenRouter")
        sys.exit(1)

    openrouter_models = select_latest_models(catalog_models)
    if not openrouter_models:
        raise RuntimeError("No canonical models were available after deduplication")

    intelligence_map = fetch_intelligence_scores(openrouter_models)
    avg_intelligence = compute_avg_intelligence(intelligence_map)
    avg_intelligence_count = len(intelligence_map)
    if avg_intelligence_count == 0:
        raise RuntimeError(
            "No Artificial Analysis intelligence scores were available; "
            "refusing to overwrite the published data. Check "
            "OPENROUTER_API_KEY and the OpenRouter benchmarks endpoint."
        )

    candidate_ids = []
    seen_ids = set()
    for model in openrouter_models:
        model_id = model.get("id", "")
        if not is_rankable_model(model) or not model.get("pricing"):
            continue
        family = model_family_key(model) or model_id
        if family in seen_ids:
            continue
        seen_ids.add(family)
        candidate_ids.append(model_id)

    endpoints_map = fetch_endpoints_batch(candidate_ids)
    page_stats_map = fetch_page_stats_batch(candidate_ids, endpoints_map)

    # Process and rank
    processed = process_models(openrouter_models, intelligence_map, endpoints_map, page_stats_map)
    ranked = rank_models(processed)
    ranked_count = sum(1 for model in ranked if model.get("rank") is not None)
    if ranked_count == 0:
        raise RuntimeError(
            "No models were ranked; refusing to overwrite the published data. "
            "Check pricing, throughput, and intelligence-score inputs."
        )

    history = load_rank_history()
    seed_yesterday_from_previous_output(history)
    compare_day = apply_rank_changes(ranked, history)

    # Save
    save_data(ranked, compare_day, avg_intelligence, avg_intelligence_count)
    fetch_repo_meta()

    try:
        from fetch_coding_plans import main as fetch_coding_plans_main

        fetch_coding_plans_main(ranked)
    except Exception as exc:
        print(f"  Warning: coding plan update failed: {exc}")

    # Print top 10
    print("\n" + "=" * 60)
    print("Top 10 Best Value Models:")
    print("=" * 60)
    top10 = [m for m in ranked if m["rank"] is not None][:10]
    for m in top10:
        speed_str = f"{m['speed']:>5.0f} tok/s" if m.get("speed") else "N/A"
        ttft_str = f"{m['ttft']:>5.2f}s" if m.get("ttft") else "N/A"
        print(f"  #{m['rank']:2d} {m['name']:<30s} "
              f"Score: {m['intelligence_score'] or 'N/A':>3} "
              f"Speed: {speed_str:>12s} "
              f"TTFT: {ttft_str:>8s} "
              f"Price: ${m['pricing']['blended']:>8.4f}/1M "
              f"Value: {m['value_score']:>8.2f}")


if __name__ == "__main__":
    main()
