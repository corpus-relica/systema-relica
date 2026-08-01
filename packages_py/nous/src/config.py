"""
Configuration module for NOUS service.
Loads configuration from environment variables.
"""
import os
from pathlib import Path
from dotenv import load_dotenv

# Load environment variables from the monorepo root .env file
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

# Concept placement category root UIDs
# TODO: Verify these UIDs match actual ontology structure
CATEGORY_ROOTS = {
    'physical object': 730044,  # placeholder - verify actual UID
    'aspect': 790229,          # placeholder - verify actual UID  
    'role': 160170,            # placeholder - verify actual UID
    'relation': 2850,          # placeholder - verify actual UID
    'state': 790123,             # placeholder - verify actual UID
    'occurrence': 193671,        # placeholder - verify actual UID
    'other': 730000           # fallback to 'anything' - verify actual UID
}
