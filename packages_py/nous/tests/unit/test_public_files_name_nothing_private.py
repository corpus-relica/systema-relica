"""The public agent docs name nothing that exists only on the maintainer's machine (#24)."""
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
PUBLIC_AGENT_DOCS = ["CLAUDE.md", "AGENTS.md", "CONTEXT.md", "docs/agents"]
MAINTAINER_ONLY = re.compile(r"escapement|PROJECT_LORE|-ctx\b", re.IGNORECASE)


def _files(entry):
    path = REPO / entry
    return sorted(path.rglob("*.md")) if path.is_dir() else [path]


def test_claude_agents_and_context_docs_name_no_maintainer_only_thing():
    found = []
    for entry in PUBLIC_AGENT_DOCS:
        for path in _files(entry):
            for number, line in enumerate(path.read_text().splitlines(), 1):
                if MAINTAINER_ONLY.search(line):
                    found.append(f"{path.relative_to(REPO)}:{number}: {line.strip()}")
    assert found == [], "maintainer-only names in public agent docs:\n" + "\n".join(found)
