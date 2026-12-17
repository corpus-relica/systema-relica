"""The env examples leave every API key empty and say what each one adds (#7)."""
import re
from pathlib import Path

from dotenv import dotenv_values

REPO = Path(__file__).resolve().parents[4]
EXAMPLES = (
    REPO / ".env.example",
    REPO / ".env.stage.example",
    REPO / "docker" / "appliance" / "appliance.env.example",
)
API_KEYS = ("OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GROQ_API_KEY", "TYPESAFE_API_KEY")
README_KEYS = ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "TYPESAFE_API_KEY")
TYPESAFE_EXPLAINED_BY = ("optional", "judge", "placer", "typesafe.ai", "ambiguous", "review")


def _name(path: Path) -> str:
    return str(path.relative_to(REPO))


def _comment_above(path: Path, key: str) -> str:
    lines = path.read_text().splitlines()
    at = next((i for i, line in enumerate(lines) if line.startswith(f"{key}=")), None)
    if at is None:
        return ""
    above = []
    for line in reversed(lines[:at]):
        if not line.startswith("#"):
            break
        above.append(line)
    return "\n".join(reversed(above))


def test_no_example_sets_an_api_key():
    placeholders = {}
    for path in EXAMPLES:
        values = dotenv_values(path)
        set_keys = sorted(key for key in API_KEYS if values.get(key))
        if set_keys:
            placeholders[_name(path)] = set_keys
    assert placeholders == {}, f"a non-empty value counts as a key: {placeholders}"


def test_the_main_example_is_headed_for_local_use():
    header = "\n".join((REPO / ".env.example").read_text().splitlines()[:3]).lower()
    assert "production" not in header
    assert "local" in header


def test_every_example_names_typesafe_api_key():
    for path in EXAMPLES:
        values = dotenv_values(path)
        assert "TYPESAFE_API_KEY" in values, f"{_name(path)} has no TYPESAFE_API_KEY line"
        assert values["TYPESAFE_API_KEY"] == "", f"{_name(path)} sets TYPESAFE_API_KEY"


def test_typesafe_key_is_explained_in_every_example():
    missing = {}
    for path in EXAMPLES:
        comment = _comment_above(path, "TYPESAFE_API_KEY").lower()
        absent = [word for word in TYPESAFE_EXPLAINED_BY if word not in comment]
        if absent:
            missing[_name(path)] = absent
    assert missing == {}, f"the comment above TYPESAFE_API_KEY doesn't say: {missing}"


def test_the_readme_has_a_row_for_each_api_key():
    readme = (REPO / "README.md").read_text()
    missing = [key for key in README_KEYS if not re.search(rf"^\| `{key}` \|", readme, re.M)]
    assert missing == [], f"README.md has no table row for {missing}"
