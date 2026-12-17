"""The appliance is the quick start, and the README, docs/self-hosting.md and docs/deployment.md agree on which path is for what (#5) and on the first seed's measured time (#71)."""
import re
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
README = REPO / "README.md"
SELF_HOSTING = REPO / "docs" / "self-hosting.md"
OLD_PAGE = REPO / "docs" / "dev" / "appliance.md"
DEPLOYMENT = REPO / "docs" / "deployment.md"
SETUP_WIZARD = REPO / "packages" / "viewfinder" / "src" / "pages" / "Setup" / "SetupWizard.tsx"
AI_KEYS = ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "TYPESAFE_API_KEY")
START_SCRIPTS = (
    "archivist",
    "clarity2",
    "aperture",
    "shutter",
    "prism",
    "portal",
    "nous",
    "viewfinder",
)
REWORDED_APPLIANCE_FILES = (
    "docker/appliance/appliance.sh",
    "docker/appliance/compose.yml",
    "docker/appliance/appliance.env.example",
    "docker/appliance/migrate.sh",
    "docs/self-hosting.md",
)
MAINTAINER_FRAMING = re.compile(r"beside the dev stack|dogfood|#1409|/home/", re.IGNORECASE)
OLD_PAGE_LINK = re.compile(r"dev/appliance\.md|\]\(\.\./appliance\.md\)")
OWN_INSTANCE = "run your own instance"
SEED_WITH_KEY = re.compile(r"(\d+) minutes with `OPENAI_API_KEY`")
SEED_WITHOUT_KEY = re.compile(r"(\d+) minutes without it")


def _prose(path: Path) -> str:
    return " ".join(path.read_text().split())


def _section(text: str, heading: str) -> str:
    match = re.search(rf"^## {re.escape(heading)}\s*$", text, re.M)
    assert match, f"no '## {heading}' heading"
    rest = text[match.end():]
    end = re.search(r"^## ", rest, re.M)
    return rest[: end.start()] if end else rest


def test_the_self_hosting_page_replaces_the_appliance_runbook():
    assert SELF_HOSTING.is_file(), "docs/self-hosting.md is missing"
    assert not OLD_PAGE.exists(), "docs/dev/appliance.md is still there"


def test_the_self_hosting_page_states_requirements_and_keys():
    text = _prose(SELF_HOSTING)
    for needed in ("Docker", "12 GB", "git", "openssl"):
        assert needed in text, f"docs/self-hosting.md doesn't say {needed!r}"
    missing = [key for key in AI_KEYS if f"`{key}`" not in text]
    assert missing == [], f"docs/self-hosting.md doesn't name {missing}"
    assert "README.md#ai-keys-all-optional" in text, "docs/self-hosting.md doesn't link the README's key table"


def test_the_reworded_appliance_files_carry_no_maintainer_framing():
    found = []
    for name in REWORDED_APPLIANCE_FILES:
        for number, line in enumerate((REPO / name).read_text().splitlines(), 1):
            if MAINTAINER_FRAMING.search(line):
                found.append(f"{name}:{number}: {line.strip()}")
    assert found == [], "maintainer framing in the appliance files:\n" + "\n".join(found)


def test_the_readme_quick_start_is_the_appliance():
    quick_start = _section(README.read_text(), "Quick start")
    for command in ("appliance.sh init", "appliance.sh build", "appliance.sh up"):
        assert command in quick_start, f"the Quick start doesn't run {command!r}"
    assert "docs/self-hosting.md" in quick_start, "the Quick start doesn't link docs/self-hosting.md"
    for dev_mode in ("yarn start:dev", "tmux", "start-databases.sh"):
        assert dev_mode not in quick_start, f"the Quick start still has dev mode's {dev_mode!r}"


def test_dev_mode_and_tmux_sit_under_developing_relica():
    developing = _section(README.read_text(), "Developing Relica")
    for needed in ("yarn start:dev", "tmux", "tmux attach -t systema-relica"):
        assert needed in developing, f"'Developing Relica' doesn't have {needed!r}"
    missing = [s for s in START_SCRIPTS if f"./scripts/start-{s}.sh" not in developing]
    assert missing == [], f"'Developing Relica' doesn't list the start scripts for {missing}"


def test_no_tracked_file_links_to_the_old_appliance_page():
    names = subprocess.run(
        ["git", "ls-files", "-z"], cwd=REPO, capture_output=True, check=True
    ).stdout.decode().split("\0")
    this_file = Path(__file__).resolve().relative_to(REPO).as_posix()
    found = []
    for name in names:
        path = REPO / name
        if not name or name == this_file or not path.is_file():
            continue
        data = path.read_bytes()
        if b"\0" in data:
            continue
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            continue
        for number, line in enumerate(text.splitlines(), 1):
            if OLD_PAGE_LINK.search(line):
                found.append(f"{name}:{number}: {line.strip()}")
    assert found == [], "links to docs/dev/appliance.md:\n" + "\n".join(found)


def test_the_three_pages_agree_on_which_path_is_for_what():
    readme = _prose(README)
    self_hosting = _prose(SELF_HOSTING)
    deployment_note = " ".join(DEPLOYMENT.read_text().split("\n## ", 1)[0].split())
    for name, text in (("README.md", readme), ("docs/self-hosting.md", self_hosting), ("docs/deployment.md", deployment_note)):
        assert OWN_INSTANCE in text, f"{name} doesn't say the appliance is how you {OWN_INSTANCE}"
    for name, text in (("README.md", readme), ("docs/self-hosting.md", self_hosting)):
        assert "production" in text, f"{name} doesn't say the appliance is for production too"
    assert "self-hosting.md" in deployment_note, "docs/deployment.md's note doesn't point to the self-hosting page"
    assert "example" in deployment_note, "docs/deployment.md's note doesn't call it an example"
    assert "Recommended" not in DEPLOYMENT.read_text(), "docs/deployment.md still recommends PM2"
    assert "Developing Relica" in self_hosting, "docs/self-hosting.md doesn't send developers to dev mode"


def test_the_self_hosting_page_says_which_hosts_are_tested():
    text = _prose(SELF_HOSTING).lower()
    for needed in ("linux", "macos", "bash 3.2", "wsl2", "untested"):
        assert needed in text, f"docs/self-hosting.md doesn't say {needed!r} about the hosts"


def test_the_readme_and_the_self_hosting_page_give_the_same_measured_seed_time():
    pages = {
        "README.md's Quick start": " ".join(_section(README.read_text(), "Quick start").split()),
        "docs/self-hosting.md's First run": " ".join(_section(SELF_HOSTING.read_text(), "First run").split()),
    }
    figures = {}
    for name, text in pages.items():
        with_key = SEED_WITH_KEY.search(text)
        without_key = SEED_WITHOUT_KEY.search(text)
        assert with_key, f"{name} doesn't give the first seed's minutes with OPENAI_API_KEY"
        assert without_key, f"{name} doesn't give the first seed's minutes without it"
        figures[name] = (with_key.group(1), without_key.group(1))
    assert len(set(figures.values())) == 1, f"the pages give different seed times: {figures}"


def test_the_setup_wizard_gives_the_pages_seed_time():
    with_key = SEED_WITH_KEY.search(" ".join(_section(SELF_HOSTING.read_text(), "First run").split()))
    assert with_key, "docs/self-hosting.md's First run doesn't give the first seed's minutes with OPENAI_API_KEY"
    wizard = " ".join(SETUP_WIZARD.read_text().split())
    assert f"about {with_key.group(1)} minutes" in wizard, (
        f"the setup wizard's estimate doesn't say about {with_key.group(1)} minutes, as docs/self-hosting.md does"
    )
