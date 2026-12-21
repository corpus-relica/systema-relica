"""No tracked config hands a server install a usable secret or password, and the deploy refuses the
published ones (#136)."""
import json
import os
import re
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


DEPLOY_SECRETS = REPO / "scripts" / "lib" / "deploy-secrets.sh"
SHIPPED_DEFAULTS = (
    "password",
    "redis",
    DEVELOPMENT_JWT_SECRET,
    "your_secure_postgres_password",
    "your_secure_redis_password",
    "your_secure_jwt_secret_key_change_in_production",
    "your-secret-key",
    "your-secret-key-here",
)
GENERATED = {
    "POSTGRES_PASSWORD": "4f" * 24,
    "REDIS_PASSWORD": "a1" * 24,
    "JWT_SECRET": "9c" * 32,
}


def _env_file(path: Path, values: dict[str, str], line_end: str = "\n") -> Path:
    path.write_text("".join(f"{key}={value}{line_end}" for key, value in values.items()))
    return path


def _check(env_file: Path) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["bash", "-c", f'set -euo pipefail; . "{DEPLOY_SECRETS}"; check_deploy_secrets "$1"', "_", str(env_file)],
        capture_output=True,
        text=True,
    )


def _code_lines(path: Path) -> list[str]:
    return [line.rstrip("\n") for line in path.read_text().splitlines()]


def _first_line(lines: list[str], wanted, after: int = -1) -> int:
    for index, line in enumerate(lines):
        stripped = line.strip()
        if index > after and stripped and not stripped.startswith("#") and wanted(stripped):
            return index
    return -1


def _assert_called_before_anything_runs(script: Path, call: str, source: str, changes) -> None:
    lines = _code_lines(script)
    strict = _first_line(lines, lambda s: s.startswith("set -e"))
    sourced = _first_line(lines, lambda s: s == source)
    called = next((i for i, line in enumerate(lines) if line == call), -1)
    name = script.relative_to(REPO)
    assert strict != -1, f"{name} must run under set -e"
    assert sourced != -1, f"{name} must source the check with: {source}"
    assert called != -1, f"{name} must call the check as a plain top-level line: {call}"
    assert strict < sourced < called
    first_change = _first_line(lines, changes)
    assert first_change != -1, f"{name}: nothing found that changes the running install"
    assert called < first_change, f"{name} calls the check after line {first_change + 1}: {lines[first_change]}"


def test_the_deploy_check_refuses_every_default_the_repo_shipped(tmp_path):
    for key in GENERATED:
        for default in SHIPPED_DEFAULTS:
            result = _check(_env_file(tmp_path / ".env.stage", {**GENERATED, key: default}))
            assert result.returncode == 1, f"{key}={default} passed the deploy check"
            assert f"FAIL  {key}: a default value published" in result.stdout
    short = _check(_env_file(tmp_path / ".env.stage", {**GENERATED, "JWT_SECRET": "b" * 31}))
    assert short.returncode == 1 and "FAIL  JWT_SECRET: shorter than 32 characters" in short.stdout
    shutter = (REPO / "packages/shutter/src/auth/jwt-secret.ts").read_text()
    refused_by_shutter = set(re.findall(r'^\s+"([^"]+)",$', shutter, re.M)) | {DEVELOPMENT_JWT_SECRET}
    listed = set(SHIPPED_DEFAULTS)
    assert refused_by_shutter <= listed, f"Shutter refuses values the deploy doesn't: {refused_by_shutter - listed}"
    in_script = DEPLOY_SECRETS.read_text()
    assert all(f"\n  {default}\n" in in_script for default in SHIPPED_DEFAULTS)


def test_the_deploy_check_refuses_an_empty_or_missing_value(tmp_path):
    for key in GENERATED:
        empty = _check(_env_file(tmp_path / "empty.env", {**GENERATED, key: ""}))
        assert empty.returncode == 1 and f"FAIL  {key}: empty" in empty.stdout
        blank = _check(_env_file(tmp_path / "blank.env", {**GENERATED, key: "   "}))
        assert blank.returncode == 1 and f"FAIL  {key}: empty" in blank.stdout
        without = {k: v for k, v in GENERATED.items() if k != key}
        missing = _check(_env_file(tmp_path / "missing.env", without))
        assert missing.returncode == 1 and f"FAIL  {key}: empty" in missing.stdout
    no_file = _check(tmp_path / "absent.env")
    assert no_file.returncode == 1 and "not found" in no_file.stdout
    passing = _check(_env_file(tmp_path / "generated.env", GENERATED))
    assert passing.returncode == 0, passing.stdout
    assert all(value not in passing.stdout for value in GENERATED.values())


def test_the_deploy_check_reads_values_the_way_dotenv_does(tmp_path):
    cases = [
        'JWT_SECRET="password"\n',
        "export JWT_SECRET='development-secret-change-in-production'\n",
        "JWT_SECRET=redis   # the old default\n",
        f"JWT_SECRET={GENERATED['JWT_SECRET']}\nJWT_SECRET=password\n",
    ]
    base = "".join(f"{k}={v}\n" for k, v in GENERATED.items() if k != "JWT_SECRET")
    for case in cases:
        path = tmp_path / ".env.stage"
        path.write_text(base + case)
        assert dotenv_values(path)["JWT_SECRET"] in SHIPPED_DEFAULTS
        result = _check(path)
        assert result.returncode == 1, f"passed: {case!r}"
        assert "FAIL  JWT_SECRET" in result.stdout
    crlf = _env_file(tmp_path / "crlf.env", {**GENERATED, "REDIS_PASSWORD": "redis"}, line_end="\r\n")
    result = _check(crlf)
    assert result.returncode == 1 and "FAIL  REDIS_PASSWORD" in result.stdout
    quoted = tmp_path / "quoted.env"
    quoted.write_text("".join(f'{k}="{v}"\r\n' for k, v in GENERATED.items()))
    assert _check(quoted).returncode == 0


def test_the_release_ships_the_check():
    build = (REPO / "scripts/ci/build-release.sh").read_text()
    assert 'mkdir -p "$RELEASE_DIR/scripts/lib"' in build
    assert 'cp scripts/lib/deploy-secrets.sh "$RELEASE_DIR/scripts/lib/deploy-secrets.sh"' in build


def test_the_deploy_script_calls_the_check_before_it_changes_anything():
    _assert_called_before_anything_runs(
        REPO / "scripts/deploy-cd-artifact.sh",
        call='check_deploy_secrets "$SHARED_DIR/.env.stage"',
        source='. "$RELEASE_DIR/scripts/lib/deploy-secrets.sh"',
        changes=lambda s: s.startswith('ln -sfn "$RELEASE_DIR" "$CURRENT_LINK"')
        or re.match(r"pm2 (delete|start|reload|restart)\b", s) is not None
        or "pm2 delete" in s,
    )


def test_the_stage_script_calls_the_check_before_pm2_starts():
    script = REPO / "scripts/deploy-stage.sh"
    _assert_called_before_anything_runs(
        script,
        call='check_deploy_secrets "$ENV_FILE"',
        source='. "$SCRIPT_DIR/lib/deploy-secrets.sh"',
        changes=lambda s: s.startswith("yarn ") or s.startswith("./scripts/start-databases.sh") or s.startswith("pm2 "),
    )
    assert "Using defaults" not in script.read_text()


def test_appliance_init_writes_a_secret_shutter_accepts(tmp_path):
    env_file = tmp_path / "appliance.env"
    init = subprocess.run(
        ["bash", str(REPO / "docker/appliance/appliance.sh"), "init"],
        env={**os.environ, "APPLIANCE_ENV_FILE": str(env_file)},
        capture_output=True,
        text=True,
    )
    assert init.returncode == 0, init.stderr
    secret = dotenv_values(env_file)["JWT_SECRET"]
    assert secret and len(secret) >= 32
    shutter = REPO / "packages" / "shutter"
    ts_node = shutter / "node_modules" / ".bin" / "ts-node"
    if not ts_node.exists():
        ts_node = REPO / "node_modules" / ".bin" / "ts-node"
    accepted = subprocess.run(
        [str(ts_node), "-T", "-e",
         'process.stdout.write(require("./src/auth/jwt-secret").jwtSecretFrom(process.env) === process.env.JWT_SECRET'
         ' ? "accepted" : "changed")'],
        cwd=shutter,
        env={**os.environ, "NODE_ENV": "production", "JWT_SECRET": secret,
             "NODE_OPTIONS": "--max-old-space-size=512"},
        capture_output=True,
        text=True,
    )
    assert accepted.returncode == 0, accepted.stderr
    assert accepted.stdout == "accepted"
    assert _check(env_file).returncode == 0
