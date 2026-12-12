"""NOUS's socket server and the TypeScript contracts name the same actions and
limits, and the server module carries no comments (#53).

The action names and request limits used to be kept in step by comments
("change both sides together"); this test is what keeps them in step now.
"""

import io
import re
import tokenize
from pathlib import Path

from src.server import socketio_server

REPO = Path(__file__).resolve().parents[4]
CONTRACTS = REPO / "packages" / "websocket-contracts" / "src" / "services"


def _ts_string(path, key):
    match = re.search(rf'\b{key}:\s*"([^"]+)"', path.read_text())
    assert match, f"{key} not found in {path.relative_to(REPO)}"
    return match.group(1)


def _ts_number(path, name):
    match = re.search(rf"export const {name}\s*=\s*([0-9_]+)\s*;", path.read_text())
    assert match, f"{name} not found in {path.relative_to(REPO)}"
    return int(match.group(1).replace("_", ""))


def test_action_names_and_limits_match_the_typescript_contracts():
    nous = CONTRACTS / "nous.ts"
    resolve = CONTRACTS / "archivist" / "resolve.ts"
    suggest = CONTRACTS / "archivist" / "suggest-supertype.ts"
    pairs = [
        ("SESSION_SUGGEST", socketio_server.SESSION_SUGGEST, _ts_string(nous, "SESSION_SUGGEST")),
        ("SESSION_SUGGESTIONS", socketio_server.SESSION_SUGGESTIONS, _ts_string(nous, "SESSION_SUGGESTIONS")),
        ("EMBED", socketio_server.EMBED, _ts_string(nous, "EMBED")),
        ("JUDGE", socketio_server.JUDGE, _ts_string(nous, "JUDGE")),
        ("PLACE", socketio_server.PLACE, _ts_string(nous, "PLACE")),
        ("EMBED_MAX_TEXTS_PER_REQUEST", socketio_server.EMBED_MAX_TEXTS_PER_REQUEST, _ts_number(nous, "EMBED_MAX_TEXTS_PER_REQUEST")),
        ("PLACE_MAX_SPINE_ROWS", socketio_server.PLACE_MAX_SPINE_ROWS, _ts_number(nous, "PLACE_MAX_SPINE_ROWS")),
        ("PLACE_MAX_FOUND", socketio_server.PLACE_MAX_FOUND, _ts_number(nous, "PLACE_MAX_FOUND")),
        ("JUDGE_MAX_ITEMS", socketio_server.JUDGE_MAX_ITEMS, _ts_number(resolve, "RESOLVE_MAX_MENTIONS")),
        ("JUDGE_MAX_CANDIDATES", socketio_server.JUDGE_MAX_CANDIDATES, _ts_number(resolve, "RESOLVE_MAX_CANDIDATES")),
        ("PLACE_MAX_CONCEPTS", socketio_server.PLACE_MAX_CONCEPTS, _ts_number(suggest, "SUGGEST_SUPERTYPE_MAX_CONCEPTS")),
    ]
    different = [(name, py, ts) for name, py, ts in pairs if py != ts]
    assert not different, f"NOUS and the contracts differ (name, NOUS, contracts): {different}"


def test_the_socketio_server_module_carries_no_comments():
    source = Path(socketio_server.__file__).read_text()
    comments = [
        (token.start[0], token.string)
        for token in tokenize.generate_tokens(io.StringIO(source).readline)
        if token.type == tokenize.COMMENT
    ]
    assert not comments, comments
