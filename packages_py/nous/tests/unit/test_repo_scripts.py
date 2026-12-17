"""Root package.json scripts and scripts/*.sh point only at paths that exist (#10)."""
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
SCRIPT_FILE = re.compile(r"(?:^|[\s;&|])(?:\./|node\s+)?(scripts/[\w./-]+\.(?:sh|js|cjs|mjs|py))")
CD_PACKAGE = re.compile(r"^\s*cd\s+\"?((?:packages|packages_py)/[\w.-]+)", re.MULTILINE)


def test_root_scripts_and_shell_scripts_point_at_paths_that_exist():
    missing = []
    scripts = json.loads((REPO / "package.json").read_text())["scripts"]
    for name, command in scripts.items():
        for target in SCRIPT_FILE.findall(command):
            if not (REPO / target).is_file():
                missing.append(f"package.json {name}: {target}")
    for shell_script in sorted((REPO / "scripts").glob("*.sh")):
        for target in CD_PACKAGE.findall(shell_script.read_text()):
            if not (REPO / target).is_dir():
                missing.append(f"{shell_script.relative_to(REPO)}: cd {target}")
    assert missing == [], "paths that don't exist:\n" + "\n".join(missing)
