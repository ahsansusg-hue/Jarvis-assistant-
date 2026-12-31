"""Universal cloud LLM adapters for J.A.R.V.I.S.

Supports OpenAI-compatible endpoints (OpenAI, OpenRouter, Groq, DeepSeek,
custom gateways) plus native lightweight adapters for Google Gemini and
Anthropic Claude. API keys are only used server-side / locally and are never
included in logs or WebSocket payloads.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional, Tuple

LLM_PRESETS: Dict[str, Dict[str, str]] = {
    "openai": {
        "label": "OpenAI",
        "adapter": "openai",
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4o-mini",
    },
    "openrouter": {
        "label": "OpenRouter",
        "adapter": "openai",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "openai/gpt-4o-mini",
    },
    "groq": {
        "label": "Groq",
        "adapter": "openai",
        "base_url": "https://api.groq.com/openai/v1",
        "default_model": "llama-3.1-8b-instant",
    },
    "deepseek": {
        "label": "DeepSeek",
        "adapter": "openai",
        "base_url": "https://api.deepseek.com/v1",
        "default_model": "deepseek-chat",
    },
    "gemini": {
        "label": "Gemini",
        "adapter": "gemini",
        "base_url": "https://generativelanguage.googleapis.com",
        "default_model": "gemini-2.0-flash",
    },
    "anthropic": {
        "label": "Anthropic",
        "adapter": "anthropic",
        "base_url": "https://api.anthropic.com",
        "default_model": "claude-3-5-haiku-latest",
    },
    "custom": {
        "label": "Custom / OpenAI-Compatible",
        "adapter": "openai",
        "base_url": "",
        "default_model": "",
    },
}

VALID_ADAPTERS = ("openai", "gemini", "anthropic")


def resolve_adapter(provider: str, adapter: Optional[str] = None) -> str:
    chosen = str(adapter or "").strip().lower()
    if chosen in VALID_ADAPTERS:
        return chosen
    preset = LLM_PRESETS.get(str(provider or "").strip().lower())
    if preset:
        return preset["adapter"]
    return "openai"


def normalize_base_url(adapter: str, base_url: str) -> str:
    raw = str(base_url or "").strip().rstrip("/")
    if not raw:
        return ""
    if adapter == "openai":
        return raw
    if adapter == "anthropic":
        if raw.endswith("/v1"):
            return raw[: -len("/v1")]
        return raw
    if adapter == "gemini":
        if raw.endswith("/v1beta"):
            return raw[: -len("/v1beta")]
        return raw
    return raw


def llm_config_from_settings(settings: Optional[Dict[str, Any]]) -> Dict[str, str]:
    data = settings or {}
    provider = str(data.get("llm_provider") or "").strip().lower()
    preset = LLM_PRESETS.get(provider, {})
    adapter = resolve_adapter(provider, str(data.get("llm_adapter") or "") or preset.get("adapter"))
    base_url = str(data.get("llm_base_url") or preset.get("base_url") or "").strip()
    model = str(data.get("llm_model") or "").strip()
    api_key = str(data.get("llm_api_key") or "").strip()
    return {
        "provider": provider,
        "adapter": adapter,
        "base_url": base_url,
        "model": model,
        "api_key": api_key,
    }


def _http_json(
    url: str,
    method: str = "GET",
    headers: Optional[Dict[str, str]] = None,
    payload: Optional[Dict[str, Any]] = None,
    timeout: float = 15.0,
) -> Tuple[int, Any]:
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    req_headers = {"Accept": "application/json"}
    if payload is not None:
        req_headers["Content-Type"] = "application/json"
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=body, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            try:
                return int(resp.status), json.loads(raw) if raw else {}
            except Exception:
                return int(resp.status), raw
    except urllib.error.HTTPError as exc:
        raw = ""
        try:
            raw = exc.read().decode("utf-8", errors="replace")
        except Exception:
            raw = ""
        parsed: Any = raw
        try:
            parsed = json.loads(raw) if raw else {}
        except Exception:
            pass
        return int(exc.code), parsed


def _error_message(status: int, data: Any) -> str:
    detail = ""
    if isinstance(data, dict):
        err = data.get("error")
        if isinstance(err, dict):
            detail = str(err.get("message") or err.get("status") or "")
        elif isinstance(err, str):
            detail = err
        if not detail:
            detail = str(data.get("message") or data.get("detail") or "")
    elif isinstance(data, str):
        detail = data.strip()
    detail = " ".join(detail.split())[:180]
    if status == 401:
        return f"Unauthorized (401). Check the API key. {detail}".strip()
    if status == 403:
        return f"Forbidden (403). {detail}".strip()
    if status == 404:
        return f"Endpoint or model not found (404). {detail}".strip()
    if status == 429:
        return f"Rate limited or quota exceeded (429). {detail}".strip()
    return f"HTTP {status}. {detail}".strip()


def _require_fields(config: Dict[str, str]) -> Optional[str]:
    base_url = str(config.get("base_url") or "").strip()
    model = str(config.get("model") or "").strip()
    api_key = str(config.get("api_key") or "").strip()
    provider = str(config.get("provider") or "custom").strip().lower()
    if not base_url:
        return "Base URL is required."
    if not model:
        return "Model ID is required."
    if not api_key and provider != "custom":
        return "API key is required."
    return None


def verify_llm(config: Dict[str, str], timeout: float = 15.0) -> Dict[str, Any]:
    """Pings the selected provider and returns a crisp status result."""
    started = time.monotonic()
    cfg = {
        "provider": str(config.get("provider") or "custom").strip().lower(),
        "adapter": resolve_adapter(str(config.get("provider") or ""), config.get("adapter")),
        "base_url": normalize_base_url(
            resolve_adapter(str(config.get("provider") or ""), config.get("adapter")),
            str(config.get("base_url") or ""),
        ),
        "model": str(config.get("model") or "").strip(),
        "api_key": str(config.get("api_key") or "").strip(),
    }

    missing = _require_fields(cfg)
    if missing:
        return {
            "ok": False,
            "status": "invalid",
            "message": missing,
            "latencyMs": int((time.monotonic() - started) * 1000),
            "model": cfg["model"],
            "provider": cfg["provider"],
        }

    adapter = cfg["adapter"]
    base_url = cfg["base_url"]
    model = cfg["model"]
    api_key = cfg["api_key"]
    provider = cfg["provider"]

    try:
        if adapter == "gemini":
            model_id = model[len("models/"):] if model.startswith("models/") else model
            url = (
                f"{base_url}/v1beta/models/{urllib.parse.quote(model_id)}:generateContent"
                f"?key={urllib.parse.quote(api_key)}"
            )
            status, data = _http_json(
                url,
                method="POST",
                payload={
                    "contents": [{"parts": [{"text": "ping"}]}],
                    "generationConfig": {"maxOutputTokens": 1},
                },
                timeout=timeout,
            )
        elif adapter == "anthropic":
            headers = {
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
            }
            status, data = _http_json(
                f"{base_url}/v1/messages",
                method="POST",
                headers=headers,
                payload={
                    "model": model,
                    "max_tokens": 1,
                    "messages": [{"role": "user", "content": "ping"}],
                },
                timeout=timeout,
            )
        else:
            headers: Dict[str, str] = {}
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            if provider == "openrouter":
                headers["HTTP-Referer"] = "https://jarvis.local"
                headers["X-Title"] = "J.A.R.V.I.S."
            models_status, models_data = _http_json(
                f"{base_url}/models", method="GET", headers=headers, timeout=timeout
            )
            if models_status == 200:
                status, data = models_status, models_data
            elif models_status in (401, 403, 429):
                status, data = models_status, models_data
            else:
                status, data = _http_json(
                    f"{base_url}/chat/completions",
                    method="POST",
                    headers=headers,
                    payload={
                        "model": model,
                        "messages": [{"role": "user", "content": "ping"}],
                        "max_tokens": 1,
                        "stream": False,
                    },
                    timeout=timeout,
                )

        latency = int((time.monotonic() - started) * 1000)
        if 200 <= int(status) < 300:
            return {
                "ok": True,
                "status": "verified",
                "message": f"{provider.upper()} endpoint verified ({latency}ms).",
                "latencyMs": latency,
                "model": model,
                "provider": provider,
                "adapter": adapter,
            }
        return {
            "ok": False,
            "status": "failed",
            "message": _error_message(int(status), data),
            "latencyMs": latency,
            "model": model,
            "provider": provider,
            "adapter": adapter,
        }
    except urllib.error.URLError as exc:
        return {
            "ok": False,
            "status": "failed",
            "message": f"Connection failed: {getattr(exc, 'reason', exc)}",
            "latencyMs": int((time.monotonic() - started) * 1000),
            "model": model,
            "provider": provider,
            "adapter": adapter,
        }
    except Exception as exc:
        return {
            "ok": False,
            "status": "failed",
            "message": f"Verification error: {exc}",
            "latencyMs": int((time.monotonic() - started) * 1000),
            "model": model,
            "provider": provider,
            "adapter": adapter,
        }


def cloud_complete(config: Dict[str, str], prompt: str, system: str, timeout: float = 45.0) -> str:
    """Generate a reply through the configured cloud provider."""
    adapter = resolve_adapter(str(config.get("provider") or ""), config.get("adapter"))
    base_url = normalize_base_url(adapter, str(config.get("base_url") or ""))
    model = str(config.get("model") or "").strip()
    api_key = str(config.get("api_key") or "").strip()
    provider = str(config.get("provider") or "custom").strip().lower()
    if not base_url or not model:
        raise ValueError("Cloud LLM is not fully configured.")
    if not api_key and provider != "custom":
        raise ValueError("Cloud LLM API key is missing.")

    if adapter == "gemini":
        model_id = model[len("models/"):] if model.startswith("models/") else model
        url = (
            f"{base_url}/v1beta/models/{urllib.parse.quote(model_id)}:generateContent"
            f"?key={urllib.parse.quote(api_key)}"
        )
        status, data = _http_json(
            url,
            method="POST",
            payload={
                "system_instruction": {"parts": [{"text": system}]},
                "contents": [{"parts": [{"text": prompt}]}],
            },
            timeout=timeout,
        )
        if not (200 <= int(status) < 300):
            raise RuntimeError(_error_message(int(status), data))
        candidates = data.get("candidates") if isinstance(data, dict) else None
        if isinstance(candidates, list) and candidates:
            parts = (candidates[0].get("content") or {}).get("parts") or []
            text = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
            if text:
                return text
        raise RuntimeError("Empty response from Gemini.")

    if adapter == "anthropic":
        status, data = _http_json(
            f"{base_url}/v1/messages",
            method="POST",
            headers={
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
            },
            payload={
                "model": model,
                "max_tokens": 512,
                "system": system,
                "messages": [{"role": "user", "content": prompt}],
            },
            timeout=timeout,
        )
        if not (200 <= int(status) < 300):
            raise RuntimeError(_error_message(int(status), data))
        blocks = data.get("content") if isinstance(data, dict) else None
        if isinstance(blocks, list):
            text = "".join(
                str(b.get("text") or "") for b in blocks if isinstance(b, dict) and b.get("type") == "text"
            ).strip()
            if text:
                return text
        raise RuntimeError("Empty response from Anthropic.")

    headers = {}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    if provider == "openrouter":
        headers["HTTP-Referer"] = "https://jarvis.local"
        headers["X-Title"] = "J.A.R.V.I.S."
    status, data = _http_json(
        f"{base_url}/chat/completions",
        method="POST",
        headers=headers,
        payload={
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": prompt},
            ],
            "stream": False,
        },
        timeout=timeout,
    )
    if not (200 <= int(status) < 300):
        raise RuntimeError(_error_message(int(status), data))
    choices = data.get("choices") if isinstance(data, dict) else None
    if isinstance(choices, list) and choices:
        message = choices[0].get("message") or {}
        text = str(message.get("content") or "").strip()
        if text:
            return text
    raise RuntimeError("Empty response from cloud provider.")
