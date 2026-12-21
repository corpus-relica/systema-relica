"""The deploy workflows give the deploy host and user only to the steps that use them, so the release build never sees them, and the release build checks Viewfinder's bundle for leaked environment (#125)."""
import os
import re
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[4]
WORKFLOWS = (
    REPO / ".github" / "workflows" / "deploy-stage.yml",
    REPO / ".github" / "workflows" / "deploy-prod.yml",
)
DEPLOY_SETTINGS = ("DEPLOY_HOST", "DEPLOY_USER")
BUILD_STEP = "Build release artifact"
BUILD_RELEASE = REPO / "scripts" / "ci" / "build-release.sh"
BUNDLE_CHECK = REPO / "scripts" / "ci" / "check-viewfinder-bundle.sh"


def _name(path: Path) -> str:
    return str(path.relative_to(REPO))


def _deploy_jobs():
    for path in WORKFLOWS:
        workflow = yaml.safe_load(path.read_text())
        for job_name, job in workflow["jobs"].items():
            steps = job.get("steps", [])
            if any(step.get("name") == BUILD_STEP for step in steps):
                yield path, workflow, job_name, job, steps


def test_deploy_host_and_user_are_not_set_for_the_build_step():
    seen = []
    exposed = []
    for path, workflow, job_name, job, steps in _deploy_jobs():
        seen.append(_name(path))
        build = next(step for step in steps if step.get("name") == BUILD_STEP)
        for where, env in (
            ("workflow", workflow.get("env") or {}),
            (f"job {job_name}", job.get("env") or {}),
            (f"step {BUILD_STEP!r}", build.get("env") or {}),
        ):
            for key in env:
                if key.startswith("DEPLOY_"):
                    exposed.append(f"{_name(path)}: {where} sets {key}")
    assert sorted(seen) == sorted(_name(path) for path in WORKFLOWS)
    assert exposed == [], f"the build step can see: {exposed}"


def test_every_step_that_uses_deploy_host_or_user_sets_it():
    users = 0
    missing = []
    for path, _workflow, job_name, _job, steps in _deploy_jobs():
        for step in steps:
            script = step.get("run") or ""
            env = step.get("env") or {}
            for setting in DEPLOY_SETTINGS:
                if re.search(rf"\b{setting}\b", script):
                    users += 1
                    if setting not in env:
                        missing.append(f"{_name(path)}: {job_name} / {step.get('name')} uses {setting}")
    assert users >= 2 * len(WORKFLOWS), "no step uses DEPLOY_HOST or DEPLOY_USER"
    assert missing == [], f"steps that use a deploy setting without setting it: {missing}"


def test_the_release_build_checks_the_viewfinder_bundle():
    assert BUNDLE_CHECK.exists(), f"{_name(BUNDLE_CHECK)} is missing"
    assert os.access(BUNDLE_CHECK, os.X_OK), f"{_name(BUNDLE_CHECK)} isn't executable"
    lines = BUILD_RELEASE.read_text().splitlines()
    build = next(
        (i for i, line in enumerate(lines) if line.strip() == "yarn workspace @relica/viewfinder build"),
        None,
    )
    check = next(
        (i for i, line in enumerate(lines) if line.strip() == "./scripts/ci/check-viewfinder-bundle.sh"),
        None,
    )
    assert build is not None, "build-release.sh no longer builds Viewfinder"
    assert check is not None, "build-release.sh doesn't run the bundle check"
    assert check > build, "build-release.sh runs the bundle check before building Viewfinder"
