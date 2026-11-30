"""JSON/NDJSON serialization utilities for Harness backend."""

import contextlib
import json
from typing import Any

from ..protocol.messages import (
    ProtocolMessage,
    ProtocolMessageType,
    create_error_message,
    create_message,
)
from .secrets import scrub_secrets


def serialize_message(message: ProtocolMessage) -> str:
    """Serialize a protocol message to a JSON line with secrets scrubbed."""
    return json.dumps(scrub_secrets(message.model_dump()), separators=(',', ':')) + "\n"


def deserialize_message(line: str) -> ProtocolMessage | None:
    """Deserialize NDJSON line to protocol message."""
    line = line.strip()
    if not line:
        return None
    try:
        data = json.loads(line)
        return ProtocolMessage(**data)
    except (json.JSONDecodeError, Exception):
        return None


def create_ndjson_message(
    type: ProtocolMessageType,
    payload: Any,
    message_id: str | None = None
) -> str:
    """Create and serialize an NDJSON message."""
    msg = create_message(type, payload, message_id)
    return serialize_message(msg)


def create_ndjson_error(
    code: str,
    message: str,
    recoverable: bool = True,
    message_id: str | None = None
) -> str:
    """Create and serialize an error NDJSON message."""
    msg = create_error_message(code, message, recoverable)
    if message_id:
        msg.requestId = message_id
    return serialize_message(msg)


def parse_ndjson_stream(stream: Any) -> Any:
    """Parse NDJSON stream into messages."""
    for line in stream:
        line = line.strip()
        if not line:
            continue
        try:
            yield json.loads(line)
        except json.JSONDecodeError:
            continue


class NDJSONEncoder:
    """Encode messages to NDJSON."""
    
    def __init__(self) -> None:
        self.encoder = json.JSONEncoder(separators=(',', ':'))
    
    def encode(self, message: ProtocolMessage) -> str:
        return self.encoder.encode(message.model_dump()) + "\n"
    
    def iterencode(self, messages: Any) -> Any:
        for message in messages:
            yield self.encode(message)


class NDJSONDecoder:
    """Decode NDJSON stream to messages."""
    
    def __init__(self) -> None:
        self.buffer = ""
    
    def decode(self, chunk: str) -> list:
        """Decode chunk of NDJSON data."""
        self.buffer += chunk
        lines = self.buffer.split("\n")
        self.buffer = lines.pop()  # Keep incomplete line in buffer
        
        messages = []
        for line in lines:
            line = line.strip()
            if not line:
                continue
            with contextlib.suppress(json.JSONDecodeError):
                messages.append(json.loads(line))
        return messages
    
    def flush(self) -> list:
        """Flush remaining buffer."""
        if self.buffer.strip():
            try:
                return [json.loads(self.buffer)]
            except json.JSONDecodeError:
                pass
        return []