"""
Configuration module for NOUS service.
Loads configuration from environment variables.
"""
import os
from pathlib import Path
from dotenv import load_dotenv

# Load environment variables from the monorepo root's `.env`, then its
# `.env.local`, the files the Nest services read (their `envFilePath`). The
# earlier file wins, and neither overrides what the process environment already
# sets, so exported keys (the shell profile's API keys) keep precedence. Put a
# local NOUS setting such as `NOUS_SEARCH_LOG` in the root `.env.local`
# (gitignored).
#
# CAUTION (#989): on dev the root `.env` does not exist, and before
# `.env.local` was added every value below came from the ambient process
# environment alone. Do not "fix" anything by pointing this at
# `packages_py/nous/.env` — that file is badly stale and would do real damage:
#
#     NOUS_PORT=2204      <- Portal's port; NOUS would collide with Portal
#     PORTAL_PORT=2174    <- Portal is on 2204
#     APERTURE_PORT=2175  <- Aperture is on 3003
#     CLARITY_PORT=2176   <- Clarity2 is on 3001
#
# Not reading that file is what keeps those from taking effect. It is also why
# `LANGCHAIN_TRACING_V2=true` in that file has no effect today — but tracing is
# gated explicitly in `agent/model.py` rather than relying on this, because
# which files a loader reads is not an access control.
_repo_root = Path(__file__).resolve().parent.parent.parent.parent
for _env_file in ('.env', '.env.local'):
    load_dotenv(_repo_root / _env_file)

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

# Embeddings (#962): NOUS is the one place that decides how texts become
# vectors; callers (Archivist) send texts and store whatever model id comes
# back. Defaults are the #961 choice. Read with `or`: the droplets' pm2
# ecosystem forwards an unset variable as '' and `os.getenv(X, default)` would
# return that ''.
EMBED_PROVIDER = os.getenv('EMBED_PROVIDER') or 'openai'
EMBED_MODEL = os.getenv('EMBED_MODEL') or 'text-embedding-3-large'

# The document importer's model (#1273), separate from chat's NOUS_AGENT_MODEL:
# a careful reading of a scene matters more there than speed (operator,
# 2026-10-08). `or`, not a getenv default: pm2 passes an unset variable as ''.
IMPORT_MODEL = os.getenv('NOUS_IMPORT_MODEL') or 'anthropic:claude-opus-5-5'
EMBED_DIMENSIONS = int(os.getenv('EMBED_DIMENSIONS') or '1536')
# Per provider request. Kept well under the 30 s a caller's socket waits for an
# answer, and the whole embed call is bounded by EMBED_DEADLINE_SECONDS.
EMBED_TIMEOUT_SECONDS = float(os.getenv('EMBED_TIMEOUT_SECONDS') or '12')
EMBED_MAX_RETRIES = int(os.getenv('EMBED_MAX_RETRIES') or '1')
EMBED_DEADLINE_SECONDS = float(os.getenv('EMBED_DEADLINE_SECONDS') or '25')

# Resolve's judge (#1309): a decision model picks which candidate a mention
# means (ctx `resolve-eval/DECISIONS.md`). Jev through TypeSafe's own API
# (TYPESAFE_API_KEY), pinned: the cut-off is tuned per version. `openai` uses the
# Decisions API (gpt-6-luna, OPENAI_API_KEY), the lab's comparison. #1310
# measured jev-1.13.0 at 0.75 on resolve-eval set 3's hold-out (ctx `resolve-eval/
# runs/holdout-set3.md`), on the Gellish 2012 library.
# That setting is not measured on the Gellish 2020 library, so since #23 nothing is
# calibrated and `calibrated` is false by default for every model and cut-off;
# #49 re-measures, and adds a pair here only where its hold-out supports it.
# JUDGE_CALIBRATED overrides it. Read with `or`, as above.
CALIBRATED_JUDGES: set[tuple[str, float]] = set()
JUDGE_PROVIDER = os.getenv('JUDGE_PROVIDER') or 'typesafe'
JUDGE_MODEL = os.getenv('JUDGE_MODEL') or ('gpt-6-luna' if JUDGE_PROVIDER == 'openai' else 'jev-1.13.0')
JUDGE_CUTOFF = float(os.getenv('JUDGE_CUTOFF') or '0.75')
JUDGE_CALIBRATED = (os.getenv('JUDGE_CALIBRATED') or
                    str((JUDGE_MODEL, JUDGE_CUTOFF) in CALIBRATED_JUDGES)).lower() == 'true'
# Per mention, and for a whole request: under the 22 s Archivist waits
# (websocket-clients JUDGE_TIMEOUT_MS), itself under a WS request's 30 s.
JUDGE_TIMEOUT_SECONDS = float(os.getenv('JUDGE_TIMEOUT_SECONDS') or '15')
JUDGE_DEADLINE_SECONDS = float(os.getenv('JUDGE_DEADLINE_SECONDS') or '20')

# The placer (#1427): which existing kinds a new concept is a kind of. Jev walks the
# caller's 1146 spine (services/placer, from ctx `place-eval/`, #1426); a placement is
# `confident` at PLACEMENT_CUTOFF. The operator chose jev-1.13.0 at 0.9 on place-eval
# set 4's tune split, with the "to occur" verb tree left out of the spine. #1427 measured
# it on the set's hold-out, three runs: 82-85% of 39 acceptable or better, 6 wrong,
# confident right 10 of 13 (ctx `place-eval/runs/holdout-set4.md`), on the Gellish 2012
# library. That setting is not measured on the Gellish 2020 library
# (no verb tree there, so nothing is left out since #21; a different spine and different
# definitions), so since #23 nothing is calibrated and `calibrated` is false by default;
# #49 re-measures, and adds a pair here only where its hold-out supports it.
# PLACEMENT_CALIBRATED overrides it. A change to the questions
# (services/placer/questions.py) or the retrieval is a re-run on a new set, as a new
# model or cut-off is.
CALIBRATED_PLACEMENTS: set[tuple[str, float]] = set()
PLACEMENT_PROVIDER = os.getenv('PLACEMENT_PROVIDER') or 'typesafe'
PLACEMENT_MODEL = os.getenv('PLACEMENT_MODEL') or 'jev-1.13.0'
PLACEMENT_CUTOFF = float(os.getenv('PLACEMENT_CUTOFF') or '0.9')
PLACEMENT_CALIBRATED = (os.getenv('PLACEMENT_CALIBRATED') or
                        str((PLACEMENT_MODEL, PLACEMENT_CUTOFF) in CALIBRATED_PLACEMENTS)).lower() == 'true'
# The limits nest: one Jev request < one concept < the whole call < the 24 s Archivist
# waits (websocket-clients PLACE_TIMEOUT_MS) < a WS request's 30 s. A concept takes
# about 2 s (10 requests, #1427 T0); one that runs out of time or requests is `review`.
PLACEMENT_REQUEST_TIMEOUT_SECONDS = float(os.getenv('PLACEMENT_REQUEST_TIMEOUT_SECONDS') or '15')
PLACEMENT_CONCEPT_SECONDS = float(os.getenv('PLACEMENT_CONCEPT_SECONDS') or '18')
PLACEMENT_DEADLINE_SECONDS = float(os.getenv('PLACEMENT_DEADLINE_SECONDS') or '22')
PLACEMENT_MAX_REQUESTS = int(os.getenv('PLACEMENT_MAX_REQUESTS') or '40')
PLACEMENT_CONCURRENCY = int(os.getenv('PLACEMENT_CONCURRENCY') or '4')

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
