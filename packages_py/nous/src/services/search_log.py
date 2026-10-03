"""The agent's searches, one JSON line each, for search eval sets (#1204).

#960's eval sets have an `agent` bucket: searches an AI agent really makes. Set
1's were reconstructed, because nobody kept the words agents typed. This file
keeps them: what NOUS searched for, with what filter, how many hits came back
and which one it went on to use (`agent/search_tracker.py` works that out).

Off unless `NOUS_SEARCH_LOG` names a file; only dev sets it. A record carries
no user, environment or conversation id, no user message and no token — the
search words are the only thing anyone typed, and the tracker builds records
without the rest.

Writing must never cost a chat turn anything: a failure is logged once and the
record dropped.
"""

import json
import logging
from logging.handlers import RotatingFileHandler
from typing import Any, Dict, Iterable, Optional

logger = logging.getLogger(__name__)

# Rotate at 5 MB, keeping 5 old files: months of dev searches at a few hundred
# bytes a line.
MAX_BYTES = 5 * 1024 * 1024
BACKUP_COUNT = 5


class SearchLog:
    """Appends records to `path` as JSON lines; does nothing without a path."""

    def __init__(self, path: Optional[str]):
        self.path = path or None
        self._file_logger: Optional[logging.Logger] = None
        self._failed = False

    @property
    def enabled(self) -> bool:
        return self.path is not None

    def _lines(self) -> logging.Logger:
        if self._file_logger is None:
            handler = RotatingFileHandler(
                self.path, maxBytes=MAX_BYTES, backupCount=BACKUP_COUNT, encoding="utf-8"
            )
            handler.setFormatter(logging.Formatter("%(message)s"))
            # Its own logger, not propagating: these lines are data for the
            # file, not messages for NOUS's console.
            file_logger = logging.getLogger(f"{__name__}.file.{id(self)}")
            file_logger.setLevel(logging.INFO)
            file_logger.propagate = False
            file_logger.addHandler(handler)
            self._file_logger = file_logger
        return self._file_logger

    def write(self, records: Iterable[Dict[str, Any]]) -> None:
        """Append `records`. Never raises."""
        if not self.enabled:
            return
        try:
            lines = self._lines()
            for record in records:
                lines.info(json.dumps(record, ensure_ascii=False, separators=(",", ":")))
        except Exception as exc:  # noqa: BLE001 — a log must not break a turn
            if not self._failed:
                logger.warning("search log %s not written: %s", self.path, exc)
            self._failed = True
