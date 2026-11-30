"""History folding for the Harness executor (FR-022).

KEEP_RECENT entries are retained verbatim; older entries are condensed into a
single summary entry every CONDENSE_EVERY entries. Both values are config-driven
(`history.keepRecent`, `history.condenseEvery`).
"""

import time
from dataclasses import dataclass
from typing import Any


@dataclass
class HistoryEntry:
    timestamp: int
    nodeId: str
    nodeType: str
    message: str
    level: str = "info"
    condensed: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "timestamp": self.timestamp,
            "nodeId": self.nodeId,
            "nodeType": self.nodeType,
            "message": self.message,
            "level": self.level,
            "condensed": self.condensed,
        }


class HistoryFolder:
    """Folds old execution history while keeping the most recent entries."""

    def __init__(self, keep_recent: int = 24, condense_every: int = 16):
        self.keep_recent = max(1, keep_recent)
        self.condense_every = max(1, condense_every)
        self.entries: list[HistoryEntry] = []
        self.folded_count = 0

    def reset(self) -> None:
        self.entries = []
        self.folded_count = 0

    def add(
        self,
        node_id: str,
        node_type: str,
        message: str,
        level: str = "info",
    ) -> None:
        self.entries.append(
            HistoryEntry(
                timestamp=int(time.time() * 1000),
                nodeId=node_id,
                nodeType=node_type,
                message=message,
                level=level,
            )
        )
        self._condense()

    def _condense(self) -> None:
        if len(self.entries) <= self.keep_recent:
            return

        older = self.entries[: -self.keep_recent]
        pending = [entry for entry in older if not entry.condensed]
        if len(pending) < self.condense_every:
            return

        # Collapse all older entries (including a previous summary) into one.
        self.folded_count += len(older)
        summary = HistoryEntry(
            timestamp=int(time.time() * 1000),
            nodeId="history",
            nodeType="history",
            message=f"[condensed] {self.folded_count} earlier entries",
            level="info",
            condensed=True,
        )
        self.entries = [summary, *self.entries[-self.keep_recent :]]

    def export(self) -> list[dict[str, Any]]:
        return [entry.to_dict() for entry in self.entries]

    def get_stats(self) -> dict[str, Any]:
        return {
            "entries": len(self.entries),
            "folded": self.folded_count,
            "keep_recent": self.keep_recent,
            "condense_every": self.condense_every,
        }
