"""No tracked config hands a server install a usable secret or password, and the deploy refuses the
published ones (#136)."""
import json
import os
import shutil
import subprocess
from pathlib import Path

from dotenv import dotenv_values

REPO = Path(__file__).resolve().parents[4]
DEVELOPMENT_JWT_SECRET = "development-secret-change-in-production"
SECRET_KEYS = ("JWT_SECRET", "POSTGRES_PASSWORD", "REDIS_PASSWORD")
SERVER_EXAMPLES = (
    REPO / ".env.stage.example",
    REPO / "docker" / "appliance" / "appliance.env.example",
)
REFUSED_LISTS = {
    "packages/shutter/src/auth/jwt-secret.ts",
    "packages/shutter/src/auth/jwt-secret.spec.ts",
    "scripts/lib/deploy-secrets.sh",
    "packages_py/nous/tests/unit/test_default_secrets.py",
}


def _ecosystem_apps(cwd: Path) -> list[dict]:
    node = shutil.which("node")
    assert node, "node is needed to read the pm2 config"
    env = {key: value for key, value in os.environ.items() if key not in (*SECRET_KEYS, "DB_PASSWORD")}
    out = subprocess.run(
        [node, "-e", "process.stdout.write(JSON.stringify(require(process.argv[1]).apps))",
         str(REPO / "ecosystem.config.js")],
        cwd=cwd,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return json.loads(out)


def _tracked_files() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=REPO, capture_output=True, check=True).stdout
    return [name for name in out.decode().split("\0") if name]


def test_the_ecosystem_gives_no_app_a_default_secret_or_password(tmp_path):
    apps = _ecosystem_apps(tmp_path)
    assert apps, "no apps in ecosystem.config.js"
    given = {}
    for app in apps:
        env = app.get("env") or {}
        for key in (*SECRET_KEYS, "DB_PASSWORD"):
            if env.get(key):
                given[f"{app['name']}.{key}"] = env[key]
    assert given == {}, f"ecosystem.config.js gives a default with nothing set: {given}"
    shutter = next(app for app in apps if app["name"] == "shutter")
    assert "JWT_SECRET" in shutter["env"], "Shutter must still be passed JWT_SECRET"
    assert shutter["env"]["NODE_ENV"] == "production"


def test_the_server_and_appliance_examples_leave_secrets_empty():
    set_values = {}
    for path in SERVER_EXAMPLES:
        values = dotenv_values(path)
        for key in SECRET_KEYS:
            assert key in values, f"{path.relative_to(REPO)} has no {key} line"
            if values[key]:
                set_values[f"{path.relative_to(REPO)}:{key}"] = values[key]
    for name in _tracked_files():
        if not name.endswith(".env.example") and not name.endswith(".env.stage.example"):
            continue
        values = dotenv_values(REPO / name)
        if values.get("JWT_SECRET"):
            set_values[f"{name}:JWT_SECRET"] = values["JWT_SECRET"]
    assert set_values == {}, f"an example sets a secret someone could keep: {set_values}"


def test_no_tracked_file_carries_the_development_secret_outside_the_refused_lists():
    carriers = []
    for name in _tracked_files():
        path = REPO / name
        if name in REFUSED_LISTS or not path.is_file():
            continue
        try:
            text = path.read_text()
        except (UnicodeDecodeError, OSError):
            continue
        if DEVELOPMENT_JWT_SECRET in text:
            carriers.append(name)
    assert carriers == [], f"files offering the development JWT secret: {carriers}"
