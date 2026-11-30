"""NDJSON reader/writer for stdin/stdout communication."""

import json
import sys
from collections.abc import AsyncIterator, Iterator
from typing import Any, cast


class NDJSONReader:
    """Reads NDJSON messages from a stream."""
    
    def __init__(self, stream: Any) -> None:
        self.stream = stream
    
    async def read_message(self) -> dict | None:
        """Read a single NDJSON message."""
        while True:
            raw = await self.stream.readline()
            if not raw:
                return None

            line = raw.decode('utf-8') if isinstance(raw, bytes) else str(raw)
            line = line.strip()
            if not line:
                continue

            try:
                return cast(dict[str, Any], json.loads(line))
            except json.JSONDecodeError:
                continue
    
    async def messages(self) -> AsyncIterator[dict]:
        """Iterate over messages."""
        while True:
            message = await self.read_message()
            if message is None:
                break
            yield message


class NDJSONWriter:
    """Writes NDJSON messages to a stream."""
    
    def __init__(self, stream: Any) -> None:
        self.stream = stream
    
    async def write(self, message: dict) -> None:
        """Write a message as NDJSON."""
        line = json.dumps(message) + "\n"
        self.stream.write(line.encode('utf-8'))
        drain = getattr(self.stream, "drain", None)
        if drain is not None:
            await drain()
    
    async def close(self) -> None:
        """Close the writer."""
        close = getattr(self.stream, "close", None)
        if close is not None:
            close()
        wait_closed = getattr(self.stream, "wait_closed", None)
        if wait_closed is not None:
            await wait_closed()


class SyncNDJSONReader:
    """Synchronous NDJSON reader for stdin."""
    
    def __init__(self) -> None:
        self.stdin = sys.stdin
        self.buffer = ""
    
    def read_message(self) -> dict | None:
        """Read a single NDJSON message."""
        line = sys.stdin.readline()
        if not line:
            return None
        
        line = line.strip()
        if not line:
            return None
        
        try:
            return cast(dict[str, Any], json.loads(line))
        except json.JSONDecodeError:
            return None

    def messages(self) -> Iterator[dict]:
        """Iterate over messages."""
        while True:
            message = self.read_message()
            if message is None:
                break
            yield message


class SyncNDJSONWriter:
    """Synchronous NDJSON writer for stdout."""
    
    def __init__(self) -> None:
        self.stdout = sys.stdout
    
    def write(self, message: dict) -> None:
        """Write a message as NDJSON."""
        line = json.dumps(message) + "\n"
        sys.stdout.write(line)
        sys.stdout.flush()
    
    def close(self) -> None:
        """Close the writer."""
        pass