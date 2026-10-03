"""
Configuration module for NOUS service.
Loads configuration from environment variables.
"""
import os
from pathlib import Path
from dotenv import load_dotenv

# Load environment variables from the monorepo root .env file.
#
# CAUTION (#989): that file does NOT exist, so this call is a silent no-op and
# every value below comes from the ambient process environment. Do not "fix"
# this by pointing it at `packages_py/nous/.env` — that file is badly stale and
# would do real damage:
#
#     NOUS_PORT=2204      <- Portal's port; NOUS would collide with Portal
#     PORTAL_PORT=2174    <- Portal is on 2204
#     APERTURE_PORT=2175  <- Aperture is on 3003
#     CLARITY_PORT=2176   <- Clarity2 is on 3001
#
# The broken loader is what currently keeps those from taking effect. It is
# also why `LANGCHAIN_TRACING_V2=true` in that file has no effect today — but
# tracing is gated explicitly in `agent/model.py` rather than relying on this,
# because a loader that fails is not an access control.
env_path = Path(__file__).resolve().parent.parent.parent.parent / '.env'
load_dotenv(env_path)

# Service configuration
NOUS_PORT = int(os.getenv('NOUS_PORT', '3006'))
NOUS_HOST = '0.0.0.0'  # Bind to all interfaces

# Portal is the ONLY service NOUS talks to (ADR-026). Archivist and Aperture
# have no authentication at all, so identity and collection scope there are
# whatever the payload claims — NOUS must not be the author of its own
# authorization. Portal re-resolves scope server-side from the caller's JWT.
PORTAL_URL = os.getenv('PORTAL_URL', 'http://localhost:2204')

# APERTURE_URL / ARCHIVIST_URL / CLARITY_URL are gone (#988). NOUS no longer
# addresses those services at all — reaching them directly means asserting its
# own identity and collection scope, which ADR-026 rejects. Everything goes
# through PORTAL_URL.

# WebSocket configuration
SOCKETIO_CORS_ORIGINS = '*'  # Configure based on your security needs
SOCKETIO_ASYNC_MODE = 'aiohttp'

# Logging configuration
LOG_LEVEL = os.getenv('LOG_LEVEL', 'INFO')

# Where the agent's searches are logged for search eval sets (#1204): a file
# path, or unset for no log at all. Only dev sets it.
NOUS_SEARCH_LOG = os.getenv('NOUS_SEARCH_LOG', '')

# The quintessential category roots now live in `agent/grounding.py`, where the
# names are read back from the live graph rather than asserted here (#989).
#
# The old table lived at this spot carrying `# TODO: Verify these UIDs` and
# `# placeholder` on every line — never verified, and missing `information`
# (970002) entirely, which has been its own category since #866. The issue
# named it as the exact failure mode to design against, so it is gone rather
# than corrected in place: a second, unverified copy of this mapping is worth
# less than no copy.
#
# For an entity's category at runtime, ask the graph: the `get_entity_category`
# tool answers it from the entity's own classification chain.
