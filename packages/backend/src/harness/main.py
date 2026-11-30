"""Main entry point for the Harness backend daemon."""

import asyncio
import sys

from .daemon import Daemon
from .utils.logging import configure_logging, get_logger


async def main() -> int:
    """Main entry point."""
    daemon = Daemon()
    
    try:
        await daemon.start()
        # Keep running until interrupted
        while True:
            await asyncio.sleep(1)
    except KeyboardInterrupt:
        configure_logging()
        get_logger("harness.main").info("daemon.shutdown_requested")
    finally:
        await daemon.stop()
    
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))