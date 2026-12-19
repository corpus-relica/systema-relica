"""
Configuration module for NOUS service.
Loads configuration from environment variables.
"""
import os
from pathlib import Path
from dotenv import load_dotenv

_repo_root = Path(__file__).resolve().parent.parent.parent.parent
for _env_file in ('.env', '.env.local'):
    load_dotenv(_repo_root / _env_file)

DEFAULT_BIND_HOST = '127.0.0.1'


def bind_host(env) -> str:
    """The address NOUS listens on: NOUS_BIND_HOST, else BIND_HOST, else loopback. Empty counts as unset."""
    return env.get('NOUS_BIND_HOST') or env.get('BIND_HOST') or DEFAULT_BIND_HOST


NOUS_PORT = int(os.getenv('NOUS_PORT', '3006'))
NOUS_HOST = bind_host(os.environ)

PORTAL_URL = os.getenv('PORTAL_URL', 'http://localhost:2204')


SOCKETIO_CORS_ORIGINS = '*'
SOCKETIO_ASYNC_MODE = 'aiohttp'

LOG_LEVEL = os.getenv('LOG_LEVEL', 'INFO')

NOUS_SEARCH_LOG = os.getenv('NOUS_SEARCH_LOG', '')

EMBED_PROVIDER = os.getenv('EMBED_PROVIDER') or 'openai'
EMBED_MODEL = os.getenv('EMBED_MODEL') or 'text-embedding-3-large'

IMPORT_MODEL = os.getenv('NOUS_IMPORT_MODEL') or 'anthropic:claude-opus-5-5'
EMBED_DIMENSIONS = int(os.getenv('EMBED_DIMENSIONS') or '1536')
EMBED_TIMEOUT_SECONDS = float(os.getenv('EMBED_TIMEOUT_SECONDS') or '12')
EMBED_MAX_RETRIES = int(os.getenv('EMBED_MAX_RETRIES') or '1')
EMBED_DEADLINE_SECONDS = float(os.getenv('EMBED_DEADLINE_SECONDS') or '25')

CALIBRATED_JUDGES: set[tuple[str, float]] = set()
JUDGE_PROVIDER = os.getenv('JUDGE_PROVIDER') or 'typesafe'
JUDGE_MODEL = os.getenv('JUDGE_MODEL') or ('gpt-6-luna' if JUDGE_PROVIDER == 'openai' else 'jev-1.13.0')
JUDGE_CUTOFF = float(os.getenv('JUDGE_CUTOFF') or '0.75')
JUDGE_CALIBRATED = (os.getenv('JUDGE_CALIBRATED') or
                    str((JUDGE_MODEL, JUDGE_CUTOFF) in CALIBRATED_JUDGES)).lower() == 'true'
JUDGE_TIMEOUT_SECONDS = float(os.getenv('JUDGE_TIMEOUT_SECONDS') or '15')
JUDGE_DEADLINE_SECONDS = float(os.getenv('JUDGE_DEADLINE_SECONDS') or '20')

CALIBRATED_PLACEMENTS: set[tuple[str, float]] = set()
PLACEMENT_PROVIDER = os.getenv('PLACEMENT_PROVIDER') or 'typesafe'
PLACEMENT_MODEL = os.getenv('PLACEMENT_MODEL') or 'jev-1.13.0'
PLACEMENT_CUTOFF = float(os.getenv('PLACEMENT_CUTOFF') or '0.9')
PLACEMENT_CALIBRATED = (os.getenv('PLACEMENT_CALIBRATED') or
                        str((PLACEMENT_MODEL, PLACEMENT_CUTOFF) in CALIBRATED_PLACEMENTS)).lower() == 'true'
PLACEMENT_REQUEST_TIMEOUT_SECONDS = float(os.getenv('PLACEMENT_REQUEST_TIMEOUT_SECONDS') or '15')
PLACEMENT_CONCEPT_SECONDS = float(os.getenv('PLACEMENT_CONCEPT_SECONDS') or '18')
PLACEMENT_DEADLINE_SECONDS = float(os.getenv('PLACEMENT_DEADLINE_SECONDS') or '22')
PLACEMENT_MAX_REQUESTS = int(os.getenv('PLACEMENT_MAX_REQUESTS') or '40')
PLACEMENT_CONCURRENCY = int(os.getenv('PLACEMENT_CONCURRENCY') or '4')

