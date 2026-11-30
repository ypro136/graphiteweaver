"""Secret scrubbing for logs and checkpoints."""

import re
from typing import Any

# Patterns for sensitive data
SECRET_PATTERNS = [
    (re.compile(r'(api[_-]?key|apikey)["\']?\s*[:=]\s*["\']?([a-zA-Z0-9_\-]{20,})', re.IGNORECASE), r'\1="***"'),
    (re.compile(r'(secret|password|token)["\']?\s*[:=]\s*["\']?([a-zA-Z0-9_\-]{8,})', re.IGNORECASE), r'\1="***"'),
    (re.compile(r'(authorization|bearer)\s+([a-zA-Z0-9_\-]{20,})', re.IGNORECASE), r'\1 ***'),
    (re.compile(r'sk-[a-zA-Z0-9]{32,}'), 'sk-***'),
    (re.compile(r'gh[pousr]_[a-zA-Z0-9]{36,}'), 'gh***'),
]


def scrub_secrets(data: Any) -> Any:
    """Recursively scrub secrets from data structures."""
    if isinstance(data, str):
        return _scrub_string(data)
    elif isinstance(data, dict):
        return {k: scrub_secrets(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [scrub_secrets(item) for item in data]
    return data


def _scrub_string(text: str) -> str:
    """Scrub secrets from a string."""
    result = text
    for pattern, replacement in SECRET_PATTERNS:
        result = pattern.sub(replacement, result)
    return result


def scrub_dict_secrets(data: dict[str, Any], sensitive_keys: list[str] | None = None) -> dict[str, Any]:
    """Scrub specific keys from a dictionary."""
    sensitive_keys = sensitive_keys or [
        'api_key', 'apikey', 'secret', 'password', 'token', 
        'authorization', 'bearer', 'private_key', 'access_token'
    ]
    
    result: dict[str, Any] = {}
    for key, value in data.items():
        if any(sk in key.lower() for sk in sensitive_keys):
            result[key] = "***"
        elif isinstance(value, dict):
            result[key] = scrub_dict_secrets(value, sensitive_keys)
        elif isinstance(value, list):
            result[key] = [scrub_dict_secrets(item, sensitive_keys) if isinstance(item, dict) else item for item in value]
        else:
            result[key] = value
    return result