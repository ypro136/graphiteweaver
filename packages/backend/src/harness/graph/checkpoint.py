"""Checkpoint management for Harness backend using LangGraph SQLite checkpointing exclusively.

Per Constitution VIII: Full LangGraph SQLite checkpointing is enabled from Phase 1.
Every node execution creates a checkpoint; graphs resume exactly from interruption points.
Checkpoints are stored per-project at `{project}/.harness/checkpoints.db` and survive daemon restarts.
Graph version migration preserves checkpoint compatibility.
"""

import builtins
import contextlib
import json
import os
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.base import Checkpoint
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from langgraph.checkpoint.sqlite import SqliteSaver

from ..utils.secrets import scrub_secrets


@dataclass
class CheckpointInfo:
    id: str
    graph_id: str
    run_id: str
    node_id: str
    created_at: int
    metadata: dict[str, Any] | None = None
    size_bytes: int = 0


class CheckpointManager:
    """Manages checkpoints using LangGraph SqliteSaver exclusively.

    Uses LangGraph's built-in checkpoint tables (checkpoints, checkpoint_blobs, checkpoint_writes)
    for all checkpoint storage. Metadata is stored in the checkpoint's metadata column.
    """

    def __init__(self, project_root: str):
        self.project_root = Path(project_root)
        self.harness_dir = self.project_root / ".harness"
        self.harness_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.harness_dir / "checkpoints.db"
        # LangGraph's SqliteSaver.from_conn_string expects a plain file path.
        self._conn_string = str(self.db_path)
        # Ensure LangGraph's tables exist for direct save/list calls.
        try:
            with SqliteSaver.from_conn_string(self._conn_string) as saver:
                saver.setup()
        except Exception:
            pass
        if self.db_path.exists():
            self._secure_mode(self.db_path)

    @staticmethod
    def _secure_mode(path: Path) -> None:
        """Restrict a file to its owner (Constitution: Security)."""
        with contextlib.suppress(OSError):
            os.chmod(path, 0o600)

    @staticmethod
    def _serde() -> JsonPlusSerializer:
        return JsonPlusSerializer(
            allowed_msgpack_modules=[
                ("harness.graph.schema", name)
                for name in ("NodeType", "NodeStatus", "EdgeCondition", "GraphNode", "GraphEdge")
            ]
        )

    @contextmanager
    def _saver_context(self) -> Iterator[SqliteSaver]:
        """Context manager for SqliteSaver."""
        with SqliteSaver.from_conn_string(self._conn_string) as saver:
            saver.serde = self._serde()
            yield saver

    def get_saver(self) -> Any:
        """Get the checkpointer for LangGraph compilation.

        Returns a context manager that yields SqliteSaver.
        """
        return SqliteSaver.from_conn_string(self._conn_string)

    def _make_config(self, thread_id: str, checkpoint_id: str | None = None) -> RunnableConfig:
        """Create a RunnableConfig for checkpoint operations."""
        config: dict[str, Any] = {"configurable": {"thread_id": thread_id}}
        if checkpoint_id:
            config["configurable"]["checkpoint_id"] = checkpoint_id
        return config  # type: ignore[return-value]

    async def save(self, run_id: str, node_id: str, state: dict[str, Any], graph_id: str = "") -> str:
        """Save a checkpoint using LangGraph's SqliteSaver.

        Note: LangGraph handles checkpoint saving automatically via the checkpointer
        during graph execution. This method provides a way to manually trigger
        or track checkpoints for external use.
        """
        checkpoint_id = f"chk-{run_id}-{node_id}-{int(datetime.now().timestamp() * 1000)}"

        import aiosqlite

        async with aiosqlite.connect(self.db_path) as db:
            metadata = {
                "graph_id": graph_id,
                "node_id": node_id,
                "run_id": run_id,
                "version": 1,
                "created_at": int(datetime.now().timestamp() * 1000),
            }

            # Insert into LangGraph's checkpoints table (its schema has no
            # created_at column; the timestamp lives in metadata).
            await db.execute("""
                INSERT OR REPLACE INTO checkpoints 
                (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (
                run_id,  # thread_id
                f"graph-{node_id}",  # checkpoint_ns
                checkpoint_id,  # checkpoint_id
                None,  # parent_checkpoint_id
                "checkpoint",  # type
                json.dumps(scrub_secrets(state)).encode(),  # checkpoint (serialized state, secrets scrubbed)
                json.dumps(metadata).encode(),  # metadata
            ))
            await db.commit()

        self._secure_mode(self.db_path)
        return checkpoint_id

    async def annotate(
        self, checkpoint_id: str, node_id: str, graph_id: str = ""
    ) -> None:
        """Attach Harness metadata (node id, graph id, timestamp) to a
        LangGraph checkpoint row without changing LangGraph's own fields."""
        import aiosqlite

        try:
            async with aiosqlite.connect(self.db_path) as db:
                db.row_factory = aiosqlite.Row
                cursor = await db.execute(
                    "SELECT metadata FROM checkpoints WHERE checkpoint_id = ? LIMIT 1",
                    (checkpoint_id,),
                )
                row = await cursor.fetchone()
                if not row:
                    return
                raw = row["metadata"]
                try:
                    metadata = json.loads(raw.decode() if isinstance(raw, bytes) else raw)
                except Exception:
                    metadata = {}
                metadata.update(
                    {
                        "node_id": node_id,
                        "graph_id": graph_id,
                        "created_at": int(datetime.now().timestamp() * 1000),
                    }
                )
                await db.execute(
                    "UPDATE checkpoints SET metadata = ? WHERE checkpoint_id = ?",
                    (json.dumps(metadata).encode(), checkpoint_id),
                )
                await db.commit()
        except Exception:
            # Metadata enrichment is best-effort; execution must not fail.
            return

    async def load(self, checkpoint_id: str) -> dict[str, Any] | None:
        """Load a checkpoint by ID using LangGraph's SqliteSaver."""
        import aiosqlite

        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cursor = await db.execute(
                "SELECT thread_id, checkpoint_ns FROM checkpoints WHERE checkpoint_id = ? LIMIT 1",
                (checkpoint_id,)
            )
            row = await cursor.fetchone()

            if row:
                # Use LangGraph's saver to load the checkpoint
                try:
                    with SqliteSaver.from_conn_string(self._conn_string) as saver:
                        config = self._make_config(row["thread_id"], checkpoint_id)
                        checkpoint: Checkpoint | None = saver.get(config)
                        if checkpoint:
                            return checkpoint.get("channel_values")
                except Exception:
                    pass

        return None

    async def find_checkpoint_by_step(
        self, thread_id: str, step: int
    ) -> str | None:
        """Return the checkpoint id for a given LangGraph super-step."""
        import aiosqlite

        try:
            async with aiosqlite.connect(self.db_path) as db:
                cursor = await db.execute(
                    "SELECT checkpoint_id FROM checkpoints "
                    "WHERE thread_id = ? AND json_extract(metadata, '$.step') = ? "
                    "ORDER BY rowid DESC LIMIT 1",
                    (thread_id, step),
                )
                row = await cursor.fetchone()
                return row[0] if row else None
        except Exception:
            return None

    async def latest_checkpoint_id(self, thread_id: str) -> str | None:
        """Return the latest checkpoint id for a thread."""
        import aiosqlite

        try:
            async with aiosqlite.connect(self.db_path) as db:
                cursor = await db.execute(
                    "SELECT checkpoint_id FROM checkpoints WHERE thread_id = ? "
                    "ORDER BY rowid DESC LIMIT 1",
                    (thread_id,),
                )
                row = await cursor.fetchone()
                return row[0] if row else None
        except Exception:
            return None

    async def load_with_thread(
        self, checkpoint_id: str
    ) -> tuple[dict[str, Any], str, str] | None:
        """Load a checkpoint's state with its thread id and namespace."""
        import aiosqlite

        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cursor = await db.execute(
                "SELECT thread_id, checkpoint_ns FROM checkpoints WHERE checkpoint_id = ? LIMIT 1",
                (checkpoint_id,)
            )
            row = await cursor.fetchone()

        if not row:
            return None

        state = await self.load(checkpoint_id)
        if state is None:
            return None

        return state, row["thread_id"], row["checkpoint_ns"] or ""

    async def load_by_thread(self, thread_id: str, checkpoint_id: str | None = None) -> dict[str, Any] | None:
        """Load checkpoint by thread_id (run_id) and optional checkpoint_id."""
        with SqliteSaver.from_conn_string(self._conn_string) as saver:
            saver.serde = self._serde()
            config = self._make_config(thread_id, checkpoint_id)
            checkpoint: Checkpoint | None = saver.get(config)
            if checkpoint:
                return checkpoint.get("channel_values")
        return None

    async def list(self, graph_id: str | None, run_id: str | None = None) -> list[dict[str, Any]]:
        """List checkpoints for a graph."""
        import aiosqlite

        try:
            async with aiosqlite.connect(self.db_path) as db:
                db.row_factory = aiosqlite.Row

                query = """
                    SELECT thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, metadata
                    FROM checkpoints
                    WHERE 1=1
                """
                params: list[Any] = []

                if run_id:
                    query += " AND thread_id = ?"
                    params.append(run_id)

                query += " ORDER BY rowid DESC"

                cursor = await db.execute(query, params)
                rows = await cursor.fetchall()

                results = []
                for row in rows:
                    try:
                        metadata = json.loads(row["metadata"].decode() if isinstance(row["metadata"], bytes) else row["metadata"])
                        # Filter by graph_id if present in metadata
                        if graph_id and metadata.get("graph_id") and metadata["graph_id"] != graph_id:
                            continue

                        results.append({
                            "id": row["checkpoint_id"],
                            "graph_id": metadata.get("graph_id") or graph_id or "",
                            "run_id": row["thread_id"] or "",
                            "node_id": metadata.get("node_id") or row["checkpoint_ns"].replace("graph-", "") or "",
                            "created_at": metadata.get("created_at", 0),
                            "metadata": metadata,
                            "size_bytes": len(row["metadata"]) if row["metadata"] else 0,
                        })
                    except Exception:
                        continue

                return results
        except Exception:
            # The database or LangGraph tables may not exist yet.
            return []

    async def list_by_run(self, run_id: str) -> builtins.list[CheckpointInfo]:
        """List checkpoints for a specific run."""
        import aiosqlite

        try:
            async with aiosqlite.connect(self.db_path) as db:
                db.row_factory = aiosqlite.Row
                cursor = await db.execute(
                    "SELECT thread_id, checkpoint_ns, checkpoint_id, metadata FROM checkpoints WHERE thread_id = ? ORDER BY rowid DESC",
                    (run_id,)
                )
                rows = await cursor.fetchall()

                results: list[CheckpointInfo] = []
                for row in rows:
                    metadata = (
                        json.loads(row["metadata"].decode() if isinstance(row["metadata"], bytes) else row["metadata"])
                        if row["metadata"]
                        else {}
                    )
                    results.append(
                        CheckpointInfo(
                            id=row["checkpoint_id"],
                            graph_id=metadata.get("graph_id") or "",
                            run_id=row["thread_id"] or "",
                            node_id=metadata.get("node_id") or row["checkpoint_ns"].replace("graph-", "") or "",
                            created_at=metadata.get("created_at", 0),
                            metadata=metadata or None,
                            size_bytes=len(row["metadata"]) if row["metadata"] else 0,
                        )
                    )
                return results
        except Exception:
            return []

    async def delete(self, checkpoint_id: str) -> bool:
        """Delete a checkpoint from all LangGraph tables."""
        import aiosqlite

        try:
            async with aiosqlite.connect(self.db_path) as db:
                # LangGraph's schema uses the checkpoints and writes tables.
                await db.execute("DELETE FROM checkpoints WHERE checkpoint_id = ?", (checkpoint_id,))
                await db.execute("DELETE FROM writes WHERE checkpoint_id = ?", (checkpoint_id,))
                await db.commit()
                return True
        except Exception:
            return False

    async def prune(self, older_than_days: int) -> int:
        """Delete checkpoints older than specified days."""
        from datetime import timedelta

        import aiosqlite

        cutoff = int((datetime.now() - timedelta(days=older_than_days)).timestamp() * 1000)

        try:
            async with aiosqlite.connect(self.db_path) as db:
                db.row_factory = aiosqlite.Row
                cursor = await db.execute("SELECT checkpoint_id, metadata FROM checkpoints")
                rows = await cursor.fetchall()

                to_delete: list[str] = []
                for row in rows:
                    try:
                        metadata = json.loads(
                            row["metadata"].decode()
                            if isinstance(row["metadata"], bytes)
                            else row["metadata"]
                        )
                    except Exception:
                        metadata = {}
                    created_at = metadata.get("created_at")
                    if created_at is not None and created_at < cutoff:
                        to_delete.append(row["checkpoint_id"])

                for checkpoint_id in to_delete:
                    await db.execute(
                        "DELETE FROM checkpoints WHERE checkpoint_id = ?", (checkpoint_id,)
                    )
                    await db.execute(
                        "DELETE FROM writes WHERE checkpoint_id = ?", (checkpoint_id,)
                    )

                await db.commit()
                return len(to_delete)
        except Exception:
            return 0

    async def get_latest_checkpoint(self, run_id: str) -> CheckpointInfo | None:
        """Get the latest checkpoint for a run."""
        checkpoints = await self.list_by_run(run_id)
        return checkpoints[0] if checkpoints else None