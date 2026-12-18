"""docs/getting-started.md walks a newcomer from nothing to an API token, then hands off to relica-mcp and the SDK without repeating their setup, and the README and docs/self-hosting.md point to it (#11)."""
import re
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
PAGE = REPO / "docs" / "getting-started.md"
README = REPO / "README.md"
SELF_HOSTING = REPO / "docs" / "self-hosting.md"
ADDRESS = "http://localhost:8204"
MCP_REPO = "https://github.com/corpus-relica/relica-mcp"
SDK_REPO = "https://github.com/corpus-relica/systema-relica-sdk"
STEPS = (
    ("1. Start the appliance", ("appliance.sh init", "appliance.sh build", "appliance.sh up", "self-hosting.md", ADDRESS)),
    ("2. Run the setup wizard", ("Begin Setup", "Create Admin User", "admin account", "seed", "Launch Application", "sign in")),
    ("3. Make an API token", ("Settings", "API Access Tokens", "Create Token", "srt_", "only once", "never as an admin", "../README.md#api-tokens")),
    ("4. Use Relica from Claude: relica-mcp", (MCP_REPO, f"{MCP_REPO}#quick-start", "Claude Code", "Claude Desktop", ADDRESS, "srt_", "first question")),
    ("5. Use Relica from code: the SDK", (SDK_REPO, f"{SDK_REPO}/tree/main/examples/hello-world", ADDRESS, "srt_")),
)
CLIENT_SETUP = re.compile(
    r"claude mcp add|mcpServers|claude_desktop_config|\bnpx\b|npm install|yarn add|PortalClient|RELICA_API_TOKEN|RELICA_BASE_URL|\bimport\s*\{|require\("
)
SEED_WITH_KEY = re.compile(r"(\d+–\d+) minutes with")
SEED_WITHOUT_KEY = re.compile(r"(\d+–\d+) minutes without")
MARKDOWN_LINK = re.compile(r"\]\(([^)\s]+)\)")


def _prose(text: str) -> str:
    return " ".join(text.split())


def _section(text: str, heading: str) -> str:
    match = re.search(rf"^## {re.escape(heading)}\s*$", text, re.M)
    assert match, f"no '## {heading}' heading"
    rest = text[match.end():]
    end = re.search(r"^## ", rest, re.M)
    return rest[: end.start()] if end else rest


def _slug(heading: str) -> str:
    text = heading.strip().lower()
    text = re.sub(r"[^\w\- ]", "", text)
    return text.replace(" ", "-")


def _anchors(path: Path) -> set:
    return {_slug(line.lstrip("#")) for line in path.read_text().splitlines() if line.startswith("#")}


def _tracked() -> set:
    names = subprocess.run(
        ["git", "ls-files", "-z"], cwd=REPO, capture_output=True, check=True
    ).stdout.decode().split("\0")
    return {name for name in names if name}


def test_the_page_covers_the_five_steps_and_gives_no_client_setup():
    assert PAGE.is_file(), "docs/getting-started.md is missing"
    text = PAGE.read_text()
    for heading, needed in STEPS:
        section = _prose(_section(text, heading))
        missing = [item for item in needed if item not in section]
        assert missing == [], f"'## {heading}' doesn't have {missing}"
    found = [
        f"docs/getting-started.md:{number}: {line.strip()}"
        for number, line in enumerate(text.splitlines(), 1)
        if CLIENT_SETUP.search(line)
    ]
    assert found == [], "client-tool setup on the getting-started page (link to it instead):\n" + "\n".join(found)
    blocks = re.findall(r"^```(\w*)", text, re.M)[::2]
    assert set(blocks) <= {"bash"}, f"code blocks other than shell commands: {blocks}"


def test_the_page_gives_the_seed_time_the_readme_gives():
    page = _prose(_section(PAGE.read_text(), "2. Run the setup wizard"))
    readme = _prose(_section(README.read_text(), "Quick start"))
    for name, pattern in (("with", SEED_WITH_KEY), ("without", SEED_WITHOUT_KEY)):
        on_page = pattern.search(page)
        assert on_page, f"the setup wizard step doesn't give the first seed's time {name} an OpenAI key as a range of minutes"
        in_readme = pattern.search(readme)
        assert in_readme, f"README.md's Quick start doesn't give the first seed's time {name} an OpenAI key"
        assert on_page.group(1) == in_readme.group(1), (
            f"the seed time {name} a key differs: page {on_page.group(1)}, README {in_readme.group(1)}"
        )


def test_the_page_links_resolve_and_the_readme_and_self_hosting_link_it():
    tracked = _tracked()
    broken = []
    for target in MARKDOWN_LINK.findall(PAGE.read_text()):
        if re.match(r"[a-z]+:", target):
            continue
        file_part, _, anchor = target.partition("#")
        path = (PAGE.parent / file_part).resolve() if file_part else PAGE.resolve()
        try:
            name = path.relative_to(REPO).as_posix()
        except ValueError:
            broken.append(f"{target}: outside the repository")
            continue
        if name not in tracked:
            broken.append(f"{target}: {name} isn't a tracked file")
        elif anchor and anchor not in _anchors(path):
            broken.append(f"{target}: {name} has no heading #{anchor}")
    assert broken == [], "broken links on docs/getting-started.md:\n" + "\n".join(broken)
    readme = README.read_text()
    for heading in ("Quick start", "Documentation"):
        assert "docs/getting-started.md" in _section(readme, heading), f"README.md's {heading} doesn't link docs/getting-started.md"
    assert "getting-started.md" in SELF_HOSTING.read_text(), "docs/self-hosting.md doesn't link the getting-started page"


def test_the_readme_names_the_two_companion_repositories():
    readme = README.read_text()
    lines = readme.splitlines()
    for repo in (MCP_REPO, SDK_REPO):
        naming = [line for line in lines if f"]({repo})" in line]
        assert len(naming) == 1, f"README.md should name {repo} on exactly one line, found {len(naming)}"
        description = re.sub(r"\[[^\]]*\]\([^)]*\)", "", naming[0]).strip(" -—:*")
        assert len(description.split()) >= 4, f"README.md's line for {repo} doesn't say what it is for: {naming[0]!r}"
    found = [line for line in lines if CLIENT_SETUP.search(line)]
    assert found == [], "client-tool setup in README.md (link to it instead):\n" + "\n".join(found)
