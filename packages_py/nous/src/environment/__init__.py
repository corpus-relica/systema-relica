"""Awareness of what the user currently has loaded.

Live via Portal's forwarded Aperture event stream, corrected each turn by a
reconcile against Aperture itself — the stream is an accelerator, not the
source of truth.
"""

from .diff import EnvironmentDiff, characterize
from .tracker import EnvironmentTracker

__all__ = ["EnvironmentDiff", "EnvironmentTracker", "characterize"]
