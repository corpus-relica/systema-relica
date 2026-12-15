"""The public agent docs name nothing that exists only on the maintainer's machine (#24)."""
import re
import subprocess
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


PRIVATE_POINTER = re.compile(
    "|".join(
        [
            r"-ctx\b",
            r"PROJECT_LORE",
            r"\blore\b",
            r"\bctx\s+`",
            r"\bctx\s+\d{2,4}-",
            r"\(ctx\s+\d",
            r"\bctx repo\b",
            r"context\s+(repo|repository|director(y|ies)|folder)",
            r"taxonomy-cache-audit",
            r"\b(place|resolve|import)-eval/",
        ]
    ),
    re.IGNORECASE,
)
NOT_CHECKED = ("db/", "packages/archivist/search-eval/sets/")


def _tracked_text_files():
    names = subprocess.run(
        ["git", "ls-files", "-z"], cwd=REPO, capture_output=True, check=True
    ).stdout.decode().split("\0")
    this_file = Path(__file__).resolve().relative_to(REPO).as_posix()
    for name in names:
        if not name or name.startswith(NOT_CHECKED) or name == this_file:
            continue
        path = REPO / name
        if not path.is_file():
            continue
        data = path.read_bytes()
        if b"\0" in data:
            continue
        try:
            yield name, data.decode("utf-8")
        except UnicodeDecodeError:
            continue


def test_no_tracked_file_names_the_private_context():
    found = []
    for name, text in _tracked_text_files():
        for match in PRIVATE_POINTER.finditer(text):
            line = text.count("\n", 0, match.start()) + 1
            found.append(f"{name}:{line}: {match.group(0)}")
    assert found == [], "pointers into the maintainer's private notes:\n" + "\n".join(found)
