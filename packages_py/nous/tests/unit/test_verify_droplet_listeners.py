"""The server check fails when a Relica port is reachable from other machines (#95)."""
import os
import stat
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
SCRIPT = REPO / "scripts" / "verify-droplet.sh"
LISTENERS = REPO / "scripts" / "lib" / "listeners.sh"


def _check_listeners(ss_lines: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["bash", "-c", f'. "{LISTENERS}"; check_listeners'],
        input="\n".join(ss_lines) + "\n",
        capture_output=True,
        text=True,
    )


def _stub(bin_dir: Path, name: str, body: str) -> None:
    path = bin_dir / name
    path.write_text("#!/bin/bash\n" + body)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


def _run_server_check(tmp_path: Path, ss_lines: list[str], open_ports: list[int]) -> subprocess.CompletedProcess:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    listeners = tmp_path / "ss.txt"
    listeners.write_text("\n".join(ss_lines) + "\n")
    _stub(bin_dir, "ssh", f'case "${{@: -1}}" in *"ss -ltnH"*) cat "{listeners}" ;; *) echo ok ;; esac\n')
    answering = " ".join(f"/{p}" for p in open_ports)
    _stub(bin_dir, "timeout", f'for p in {answering}; do case "$*" in *"$p") exit 0 ;; esac; done; exit 1\n')
    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}"}
    return subprocess.run(["bash", str(SCRIPT), "203.0.113.7"], capture_output=True, text=True, env=env)


LOOPBACK_ONLY = [
    "LISTEN 0 511 127.0.0.1:2204 0.0.0.0:*",
    "LISTEN 0 511 127.0.0.1:3000 0.0.0.0:*",
    "LISTEN 0 4096 [::1]:3004 [::]:*",
    "LISTEN 0 4096 [::ffff:127.0.0.1]:3005 *:*",
    "LISTEN 0 4096 127.0.0.53%lo:53 0.0.0.0:*",
    "LISTEN 0 128 0.0.0.0:22 0.0.0.0:*",
    "LISTEN 0 511 [::]:80 [::]:*",
    "LISTEN 0 511 *:443 *:*",
]


def test_a_wildcard_listener_on_a_relica_port_is_a_failure():
    result = _check_listeners(
        [
            "LISTEN 0 511 0.0.0.0:3000 0.0.0.0:*",
            "LISTEN 0 511 *:2204 *:*",
            "LISTEN 0 244 [::]:5432 [::]:*",
            "LISTEN 0 511 10.0.0.5:3004 0.0.0.0:*",
        ]
    )
    assert result.returncode == 1
    fails = [line for line in result.stdout.splitlines() if line.startswith("FAIL")]
    assert len(fails) == 4
    for name in ("Archivist (3000)", "Portal (2204)", "PostgreSQL (5432)", "Shutter (3004)"):
        assert any(name in line for line in fails), name


def test_loopback_listeners_and_22_80_443_pass():
    result = _check_listeners(LOOPBACK_ONLY)
    assert result.returncode == 0
    assert result.stdout == ""


def test_an_unknown_wildcard_listener_warns_but_does_not_fail():
    result = _check_listeners(LOOPBACK_ONLY + ["LISTEN 0 4096 0.0.0.0:9100 0.0.0.0:*"])
    assert result.returncode == 0
    assert result.stdout.splitlines() == [
        "WARN  port 9100 listens on 0.0.0.0:9100: not Relica's, check it is meant to be reachable"
    ]


def test_a_successful_outside_connect_to_a_relica_port_is_a_failure(tmp_path):
    result = _run_server_check(tmp_path, LOOPBACK_ONLY, open_ports=[3000])
    assert result.returncode != 0, result.stdout
    lines = result.stdout.splitlines()
    assert any("Archivist (3000)" in line and "FAIL" in line for line in lines), result.stdout
    assert any("Portal (2204)" in line and "PASS" in line for line in lines), result.stdout
    assert any("Relica ports on loopback only" in line and "PASS" in line for line in lines), result.stdout


def test_the_server_check_fails_on_a_wildcard_relica_listener(tmp_path):
    result = _run_server_check(tmp_path, LOOPBACK_ONLY + ["LISTEN 0 511 0.0.0.0:3006 0.0.0.0:*"], open_ports=[])
    assert result.returncode != 0, result.stdout
    assert "FAIL  NOUS (3006) listens on 0.0.0.0:3006" in result.stdout


def test_the_server_check_passes_a_server_with_only_loopback_services(tmp_path):
    result = _run_server_check(tmp_path, LOOPBACK_ONLY, open_ports=[])
    assert result.returncode == 0, result.stdout
