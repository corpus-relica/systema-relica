"""Public files name nothing that exists only on the maintainer's machine (#24), no path into a local checkout (#11), and no separate application built on Relica (#70)."""
import re
import subprocess
import zipfile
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
NOT_CHECKED = ("packages/archivist/search-eval/sets/",)


def _tracked_text_files(skip=NOT_CHECKED):
    names = subprocess.run(
        ["git", "ls-files", "-z"], cwd=REPO, capture_output=True, check=True
    ).stdout.decode().split("\0")
    this_file = Path(__file__).resolve().relative_to(REPO).as_posix()
    for name in names:
        if not name or (skip and name.startswith(skip)) or name == this_file:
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


LOCAL_CHECKOUT = re.compile(
    r"~/Relica/|/home/[A-Za-z0-9_.-]+/|\bdev/(?:relica-mcp|systema-relica-sdk)\b"
)
LOCAL_CHECKOUT_SAMPLES = (
    "~/Relica/dev/notes.md",
    "/home/someone/projects/relica",
    "see dev/relica-mcp/src/index.ts",
    "from dev/systema-relica-sdk/packages/backend",
)
NOT_A_LOCAL_CHECKOUT = (
    "~/relica-appliance/backups",
    'r"dogfood|/home/", re.IGNORECASE',
    "https://github.com/corpus-relica/systema-relica-sdk",
    "https://github.com/corpus-relica/relica-mcp#quick-start",
)


def test_no_tracked_file_names_a_local_checkout():
    missed = [sample for sample in LOCAL_CHECKOUT_SAMPLES if not LOCAL_CHECKOUT.search(sample)]
    assert missed == [], f"the local-checkout pattern misses {missed}"
    wrongly = [text for text in NOT_A_LOCAL_CHECKOUT if LOCAL_CHECKOUT.search(text)]
    assert wrongly == [], f"the local-checkout pattern matches {wrongly}"
    found = []
    for name, text in _tracked_text_files(skip=()):
        for match in LOCAL_CHECKOUT.finditer(text):
            line = text.count("\n", 0, match.start()) + 1
            found.append(f"{name}:{line}: {match.group(0)}")
    assert found == [], "paths into a local checkout in a public file:\n" + "\n".join(found)


SEPARATE_APPLICATION = re.compile(
    "(?:" + "sig" + "ht|li" + "ght)[-_]?" + "co" + "ne", re.IGNORECASE
)


def test_no_tracked_file_names_a_separate_application():
    found = []
    for name, text in _tracked_text_files(skip=()):
        for match in SEPARATE_APPLICATION.finditer(text):
            line = text.count("\n", 0, match.start()) + 1
            found.append(f"{name}:{line}: {match.group(0)}")
    assert found == [], "a separate application named in a public file:\n" + "\n".join(found)


def test_no_seed_workbook_names_a_separate_application():
    workbooks = sorted((REPO / "seed_xls").glob("*.xlsx"))
    assert workbooks, "no seed workbooks found"
    found = []
    for path in workbooks:
        with zipfile.ZipFile(path) as book:
            for member in book.namelist():
                if not member.endswith(".xml"):
                    continue
                text = book.read(member).decode("utf-8", errors="replace")
                for match in SEPARATE_APPLICATION.finditer(text):
                    found.append(f"{path.name}:{member}: {match.group(0)}")
    assert found == [], "a separate application named in a seed workbook:\n" + "\n".join(found)
