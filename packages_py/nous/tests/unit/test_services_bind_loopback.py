"""Every service listens on its bind-host setting, loopback unless set, and the server and appliance
configs reach services on 127.0.0.1 (#95)."""
import json
import re
import shutil
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
NEST_SERVICES = {
    "archivist": "ARCHIVIST",
    "aperture": "APERTURE",
    "clarity2": "CLARITY2",
    "portal": "PORTAL",
    "prism": "PRISM",
    "shutter": "SHUTTER",
}
SERVICE_HOST_KEYS = {"ARCHIVIST_HOST", "CLARITY_HOST", "APERTURE_HOST", "SHUTTER_HOST", "PRISM_HOST", "NOUS_HOST"}
LISTEN = re.compile(r"\.listen\(([^;]*?)\);", re.S)


def _pm2_apps(config: Path) -> list[dict]:
    node = shutil.which("node")
    assert node, "node is needed to read the pm2 config"
    out = subprocess.run(
        [node, "-e", "process.stdout.write(JSON.stringify(require(process.argv[1]).apps))", str(config)],
        cwd="/",
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return json.loads(out)


def test_every_nest_service_listens_on_the_bind_host_helper():
    mains = {p.parents[1].name: p.read_text() for p in sorted(REPO.glob("packages/*/src/main.ts"))}
    assert set(mains) == set(NEST_SERVICES), "a new service's main.ts must join NEST_SERVICES"
    wrong = []
    for name, text in mains.items():
        calls = LISTEN.findall(text)
        expected = f'bindHostOf("{NEST_SERVICES[name]}", process.env)'
        if len(calls) != 1 or expected not in calls[0]:
            wrong.append(f"{name}: listen({calls}) should pass {expected}")
        if "0.0.0.0" in text:
            wrong.append(f"{name}: names 0.0.0.0")
    assert wrong == []


def test_nous_passes_its_bind_host_to_the_server():
    main = (REPO / "packages_py/nous/main.py").read_text()
    config = (REPO / "packages_py/nous/src/config.py").read_text()
    assert re.search(r"^\s*web\.run_app\(.*\bhost=NOUS_HOST\b", main, re.M)
    assert not re.search(r"^\s*NOUS_HOST\s*=", main, re.M)
    assert re.findall(r"^NOUS_HOST\s*=.*$", config, re.M) == ["NOUS_HOST = bind_host(os.environ)"]


def test_nginx_and_the_ecosystem_reach_services_on_127_0_0_1():
    nginx = (REPO / "config/nginx/systema-relica.conf").read_text()
    targets = re.findall(r"proxy_pass\s+([^;]+);", nginx)
    assert targets and all(t.startswith("http://127.0.0.1:") for t in targets), targets

    hosts = {}
    wrong = []
    for app in _pm2_apps(REPO / "ecosystem.config.js"):
        env = app.get("env") or {}
        for key, value in env.items():
            if key in SERVICE_HOST_KEYS:
                hosts[f"{app['name']}.{key}"] = value
            if key == "BIND_HOST" or key.endswith("_BIND_HOST"):
                wrong.append(f"{app['name']} sets {key}: the default is the point")
        if "ARCHIVIST_URL" in env and not env["ARCHIVIST_URL"].startswith("http://127.0.0.1:"):
            wrong.append(f"{app['name']}.ARCHIVIST_URL is {env['ARCHIVIST_URL']}")
    assert hosts, "no service hosts found in ecosystem.config.js"
    wrong += [f"{key} is {value!r}" for key, value in hosts.items() if value != "127.0.0.1"]
    assert wrong == []

    appliance = (REPO / "docker/appliance/ecosystem.appliance.config.js").read_text()
    assert "require('./ecosystem.config.js')" in appliance and "...base.apps" in appliance
    jobs = (REPO / "docker/appliance/archivist-jobs.js").read_text()
    assert 'process.env.ARCHIVIST_URL || "http://127.0.0.1:3000"' in jobs


def test_every_pm2_app_merges_its_logs():
    apps = _pm2_apps(REPO / "ecosystem.config.js")
    assert apps and [a["name"] for a in apps if a.get("merge_logs") is not True] == [], (
        "without merge_logs pm2 names log files by process id, and every deploy leaves a new set "
        "that log rotation never touches"
    )
