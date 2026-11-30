"""Backend daemon for Harness - NDJSON protocol over stdin/stdout only.

Per FR-005 and Constitution VII the frontend <-> backend transport is NDJSON
over stdin/stdout. The daemon is spawned as a child process by the CLI or by
the desktop shell's Node runtime; there is no HTTP or WebSocket server.
"""

import argparse
import asyncio
import json
import sys
from typing import Any

from .graph.executor import GraphExecutor
from .protocol.handler import MessageHandler
from .protocol.messages import ProtocolMessage, ProtocolMessageType, create_error_message
from .protocol.ndjson import NDJSONReader, NDJSONWriter
from .utils.logging import configure_logging, get_logger
from .utils.secrets import scrub_secrets


class Daemon:
    """Main daemon class handling the NDJSON protocol over stdin/stdout."""

    def __init__(self, project_root: str | None = None):
        self.project_root = project_root or "."
        self.reader = NDJSONReader(sys.stdin.buffer)
        self.writer = NDJSONWriter(sys.stdout.buffer)
        self.handler = MessageHandler(self.project_root)
        self.handler.on_retry = self._start_retry
        self.graph_executor = GraphExecutor(self.project_root)
        self.running = False
        self.active_runs: dict[str, dict[str, Any]] = {}
        # Share the executor and run registry so node:approve/deny decisions
        # reach the running execution's approval futures (FR-011).
        self.handler.graph_executor = self.graph_executor
        self.handler.active_runs = self.active_runs
        self.handler.checkpoint_manager = self.graph_executor.checkpoint_manager
        self.handler.on_log_subscriber = self._start_log_subscription
        # Messages emitted from inside a node (node:waiting_approval) bypass
        # the handler's async generator; the sink writes them to stdout.
        self.graph_executor.set_message_sink(self._send)
        self._execution_tasks: set[asyncio.Task[Any]] = set()

    async def start(self) -> None:
        """Start the daemon."""
        configure_logging()
        self.logger = get_logger("harness.daemon")
        self.running = True
        self.logger.info("daemon.started", project_root=self.project_root)
        # Read messages from stdin until EOF.
        asyncio.create_task(self._read_loop())

    async def _read_loop(self) -> None:
        """Read messages from stdin and process them."""
        while self.running:
            try:
                line = await asyncio.get_event_loop().run_in_executor(
                    None, sys.stdin.buffer.readline
                )
                if not line:
                    break

                decoded = line.decode("utf-8").strip()
                if not decoded:
                    continue

                try:
                    message = json.loads(decoded)
                    await self._handle_message(message)
                except json.JSONDecodeError:
                    await self._send_error(
                        "INVALID_MESSAGE", "Failed to parse JSON", recoverable=True
                    )

            except Exception as e:
                self.logger.error("daemon.read_loop_error", error=str(e))
                await asyncio.sleep(0.1)

    async def stop(self) -> None:
        """Stop the daemon."""
        self.running = False
        for task in list(self._execution_tasks):
            task.cancel()
        self._execution_tasks.clear()
        self.logger.info("daemon.stopped")

    async def _handle_message(self, message: dict[str, Any]) -> None:
        """Handle an incoming protocol message."""
        try:
            protocol_message = ProtocolMessage(**message)
        except Exception as e:
            await self._send_error(
                "INVALID_MESSAGE", f"Invalid protocol message: {e}", recoverable=True
            )
            return

        try:
            # Handle graph:execute specially since it yields multiple messages.
            # Run it in a background task so the read loop stays free to process
            # pause/resume/stop/step control messages while a graph is running.
            if protocol_message.type == ProtocolMessageType.GRAPH_EXECUTE:
                task = asyncio.create_task(self._run_graph_execution(protocol_message))
                self._execution_tasks.add(task)
                task.add_done_callback(self._execution_tasks.discard)
            else:
                response = await self.handler.handle(protocol_message)
                if response:
                    await self._send(response)

        except Exception as e:
            await self._send_error("INTERNAL_ERROR", str(e), recoverable=False)

    def _start_retry(
        self,
        graph_id: str | None,
        project_root: str,
        checkpoint_id: str,
        run_id: str | None = None,
    ) -> None:
        """Restart a failed graph from its last checkpoint."""
        payload: dict[str, Any] = {
            "graphId": graph_id,
            "projectRoot": project_root,
            "resumeFromCheckpoint": checkpoint_id,
        }
        if run_id:
            payload["runId"] = run_id
        message = ProtocolMessage(
            type=ProtocolMessageType.GRAPH_EXECUTE,
            payload=payload,
        )
        task = asyncio.create_task(self._run_graph_execution(message))
        self._execution_tasks.add(task)
        task.add_done_callback(self._execution_tasks.discard)

    async def _run_graph_execution(self, message: ProtocolMessage) -> None:
        """Consume a graph execution stream and forward every message."""
        try:
            async for response in self.handler.handle_graph_execute(message):
                await self._send(response)
        except Exception as e:
            await self._send_error("INTERNAL_ERROR", str(e), recoverable=False)

    def _start_log_subscription(self, queue: asyncio.Queue) -> None:
        """Drain a log:subscribe queue to stdout (FR-005)."""

        async def drain() -> None:
            while self.running:
                message = await queue.get()
                await self._send(message)

        task = asyncio.create_task(drain())
        self._execution_tasks.add(task)
        task.add_done_callback(self._execution_tasks.discard)

    async def _send(self, message: ProtocolMessage) -> None:
        """Send a protocol message to stdout."""
        try:
            line = json.dumps(scrub_secrets(message.model_dump())) + "\n"
            sys.stdout.write(line)
            sys.stdout.flush()
        except Exception as e:
            self.logger.error("daemon.send_error", error=str(e))

    async def _send_error(self, code: str, message: str, recoverable: bool = True) -> None:
        """Send an error response to stdout."""
        error_message = create_error_message(code, message, recoverable)
        await self._send(error_message)


async def main(project_root: str | None = None) -> None:
    """Main entry point for the daemon."""
    daemon = Daemon(project_root)
    await daemon.start()

    try:
        while daemon.running:
            await asyncio.sleep(1)
    except KeyboardInterrupt:
        await daemon.stop()


def parse_args() -> argparse.Namespace:
    """Parse command line arguments."""
    parser = argparse.ArgumentParser(description="Harness backend daemon (NDJSON stdio)")
    parser.add_argument("project_root", nargs="?", help="Project root directory")
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    asyncio.run(main(args.project_root))
