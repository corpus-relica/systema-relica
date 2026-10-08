"""Dry-running a method script through Portal (#1264, #1265).

`POST /method/dry-run-script` answers a step that failed as DATA (`ok: false`,
`failedStep`, status 201), not as an error; only a script refused before it
ran (400 malformed, 422 e.g. a reference to a later step) and a denial (403)
are errors. Here a refusal is data too, so the importer can show it to the
model and let it fix the script; a denial is still raised.
"""

from typing import Any, Dict, List, Optional

from ...transport.errors import PortalRequestError
from ...transport.portal_rest import PortalRestClient

# The script budget is 90 s (Archivist); Portal's own dry-run calls wait 120 s.
DRY_RUN_TIMEOUT = 120.0

# How many of Submit's errors a summary lists in full.
SUMMARY_ERRORS = 12


async def dry_run_script(
    rest: PortalRestClient,
    jwt: str,
    steps: List[Dict[str, Any]],
    collection_uid: Optional[int] = None,
) -> Dict[str, Any]:
    """The runner's answer (`data`), or `{ok: False, refused: message}` when
    Portal refused the script before running it."""
    body: Dict[str, Any] = {"steps": steps}
    if collection_uid is not None:
        body["collectionUid"] = collection_uid
    try:
        answer = await rest.post(
            "/method/dry-run-script", jwt, json=body, timeout=DRY_RUN_TIMEOUT
        )
    except PortalRequestError as exc:
        if exc.status in (400, 422):
            detail = exc.detail if isinstance(exc.detail, dict) else {}
            return {"ok": False, "refused": str(detail.get("message") or exc)}
        raise
    return answer.get("data", answer) if isinstance(answer, dict) else answer


def step_of_fact(answer: Dict[str, Any]) -> Dict[int, int]:
    """Which step wrote each fact UID."""
    owner: Dict[int, int] = {}
    for step in answer.get("steps") or []:
        for fact in step.get("wouldCreate") or []:
            uid = fact.get("fact_uid")
            if uid is not None:
                owner[int(uid)] = step["index"]
    return owner


def summarize(answer: Dict[str, Any]) -> Dict[str, Any]:
    """What the model needs from a dry run: whether it ran, which step failed
    and why, and Submit's errors tied to the steps that wrote the facts."""
    if "refused" in answer:
        return {"ok": False, "refused": answer["refused"]}

    summary: Dict[str, Any] = {
        "ok": bool(answer.get("ok")),
        "stepsRun": len(answer.get("steps") or []),
        "facts": len(answer.get("wouldCreate") or []),
    }
    failed = answer.get("failedStep")
    if failed:
        summary["failedStep"] = {
            k: failed.get(k) for k in ("index", "let", "method", "message") if failed.get(k) is not None
        }

    validation = answer.get("validation")
    if validation is not None:
        errors = validation.get("validationErrors") or []
        owner = step_of_fact(answer)
        listed = []
        for error in errors[:SUMMARY_ERRORS]:
            item = {
                "step": owner.get(int(error["fact_uid"])) if error.get("fact_uid") is not None else None,
                "fact": " ".join(
                    str(error.get(k) or "?")
                    for k in ("lh_object_name", "rel_type_name", "rh_object_name")
                ),
                "message": error.get("message"),
            }
            listed.append({k: v for k, v in item.items() if v is not None})
        summary["submitCheck"] = {
            "valid": bool(validation.get("valid")),
            "errors": listed,
        }
        if len(errors) > SUMMARY_ERRORS:
            summary["submitCheck"]["moreErrors"] = len(errors) - SUMMARY_ERRORS
        if validation.get("message"):
            summary["submitCheck"]["message"] = validation["message"]
    return summary
