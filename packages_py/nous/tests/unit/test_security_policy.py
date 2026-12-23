"""SECURITY.md says Relica is pre-release, lists its known weaknesses, and says how to report a new one, and the pages that describe the appliance agree with it (#160)."""
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
SECURITY = REPO / "SECURITY.md"
README = REPO / "README.md"
SELF_HOSTING = REPO / "docs" / "self-hosting.md"
ISSUES = "https://github.com/corpus-relica/systema-relica/issues/"
KNOWN_WEAKNESSES = (94, 96, 104, 133, 134, 137, 151, 174, 178, 183, 190, 193, 194, 195, 196, 197)
ISSUE_LINK = re.compile(re.escape(ISSUES) + r"(\d+)\)")
LINK = re.compile(r"\[[^\]]*\]\([^)]*\)")
APPLIANCE_PAGES = (README, SELF_HOSTING)


def _prose(path: Path) -> str:
    return " ".join(path.read_text().split())


def _sentences(path: Path) -> list:
    return re.split(r"(?<=[.!?])\s+", _prose(path))


def _weakness_rows() -> dict:
    rows = {}
    for line in SECURITY.read_text().splitlines():
        found = ISSUE_LINK.findall(line)
        if len(found) == 1:
            rows[int(found[0])] = line
    return rows


def test_security_policy_links_every_known_weakness():
    assert SECURITY.is_file(), "SECURITY.md is missing"
    rows = _weakness_rows()
    missing = [n for n in KNOWN_WEAKNESSES if n not in rows]
    assert missing == [], f"SECURITY.md has no row linking {missing}"
    unlisted = sorted(set(rows) - set(KNOWN_WEAKNESSES))
    assert unlisted == [], f"SECURITY.md links {unlisted}, which KNOWN_WEAKNESSES doesn't list"
    bare = []
    for number in KNOWN_WEAKNESSES:
        text = LINK.sub("", rows[number]).strip(" -*|")
        if len(text) < 30:
            bare.append(number)
    assert bare == [], f"no line beside the link for {bare}"


def test_security_policy_says_what_the_issue_asks():
    assert SECURITY.is_file(), "SECURITY.md is missing"
    text = _prose(SECURITY)
    for needed in (
        "pre-release",
        "not for production",
        "evaluation and development",
        "a machine or network you control",
        "Report a vulnerability",
        "not a public issue",
        "7 days",
        "latest release",
        "KNOWN_WEAKNESSES",
    ):
        assert needed in text, f"SECURITY.md doesn't say {needed!r}"
    trust = [s for s in _sentences(SECURITY) if "Portal" in s and "nginx" in s and "outside" in s]
    assert trust, "SECURITY.md doesn't say only Portal, through nginx, may be reachable from outside"
    assert any("only authentication boundary" in s for s in _sentences(SECURITY)), (
        "SECURITY.md doesn't say Portal is the only authentication boundary"
    )
    for needed in ("version or commit", "steps", "impact"):
        assert needed in text, f"SECURITY.md doesn't say to include {needed!r} in a report"


def test_no_page_calls_the_appliance_fit_for_production():
    for page in APPLIANCE_PAGES:
        name = page.relative_to(REPO)
        text = _prose(page)
        assert "SECURITY.md" in text, f"{name} doesn't link SECURITY.md"
        for needed in ("evaluation and development", "pre-release"):
            assert needed in text, f"{name} doesn't say {needed!r}"
        claims = [
            s
            for s in _sentences(page)
            if "appliance" in s.lower() and "production" in s.lower() and "not for production" not in s.lower()
        ]
        assert claims == [], f"{name} calls the appliance fit for production: {claims}"
