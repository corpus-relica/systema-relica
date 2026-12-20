"""Files cleaned of comments under the repo's no-comments rule keep none (#24).

A suppression is kept only with its reason on the same line, after ` -- `.
"""
import io
import re
import tokenize
from pathlib import Path

NOUS = Path(__file__).resolve().parents[2]
CLEANED = [
    "main.py",
    "src/agent/grounding.py",
    "src/agent/prompt.py",
    "src/config.py",
    "src/request_log.py",
    "src/services/definition_generator.py",
    "src/services/embedder.py",
    "src/services/importer/tools.py",
    "src/services/placer/place.py",
    "src/services/placer/questions.py",
    "src/services/placer/taxonomy.py",
    "src/services/resolver/__init__.py",
    "src/server/socketio_server.py",
    "src/services/resolver/cards.py",
    "src/tools/registry.py",
    "tests/smoke/test_tools_smoke.py",
    "tests/unit/test_comment_policy.py",
    "tests/unit/test_config_timeouts.py",
    "tests/unit/test_environment_tools.py",
    "tests/unit/test_getting_started_doc.py",
    "tests/unit/test_grounding_roots.py",
    "tests/unit/test_nous_logs_no_credentials.py",
    "tests/unit/test_public_files_name_nothing_private.py",
    "tests/unit/test_socketio_caller_credential.py",
]
JUSTIFIED_SUPPRESSION = re.compile(r"#\s*(type:\s*ignore\S*|noqa\S*)\s+--\s+\S")


def test_touched_python_files_have_no_comments():
    found = []
    for name in CLEANED:
        source = (NOUS / name).read_text()
        for token in tokenize.generate_tokens(io.StringIO(source).readline):
            if token.type == tokenize.COMMENT and not JUSTIFIED_SUPPRESSION.match(token.string):
                found.append(f"{name}:{token.start[0]}: {token.string}")
    assert found == [], "comments in files cleaned under the no-comments rule:\n" + "\n".join(found)
