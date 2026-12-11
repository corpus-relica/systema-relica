"""The importer's dry run (#1273): a failed step and a refused script are
data the model can act on; a denial is an error."""

import json

import httpx
import pytest

from src.services.importer.dry_run import dry_run_script, summarize
from src.transport.errors import PortalAuthError
from src.transport.portal_rest import PortalRestClient



def portal(handler) -> PortalRestClient:
    rest = PortalRestClient(base_url="http://portal.test")
    rest._client = httpx.AsyncClient(base_url="http://portal.test", transport=httpx.MockTransport(handler))
    return rest


STEPS = [{"let": "c", "target": "990007", "method": "create", "args": {"name": "Cypher", "kindUid": "990007"}}]


@pytest.mark.asyncio
async def test_it_posts_the_steps_and_answers_the_data():
    seen = {}

    def handler(request):
        seen["body"] = json.loads(request.content)
        seen["timeout"] = request.extensions["timeout"]["read"]
        return httpx.Response(201, json={"success": True, "data": {"ok": True, "steps": [], "wouldCreate": []}})

    answer = await dry_run_script(portal(handler), "jwt", STEPS, collection_uid="1000006985")
    assert answer["ok"] is True
    assert seen["body"] == {"steps": STEPS, "collectionUid": "1000006985"}
    assert seen["timeout"] == 120.0


@pytest.mark.asyncio
async def test_a_failed_step_is_data():
    data = {"ok": False, "steps": [], "wouldCreate": [],
            "failedStep": {"index": 0, "let": "c", "target": "990007", "method": "create", "message": "nope"}}

    answer = await dry_run_script(portal(lambda r: httpx.Response(201, json={"success": True, "data": data})), "jwt", STEPS)
    assert answer["failedStep"]["message"] == "nope"


@pytest.mark.parametrize("status", [400, 422])
@pytest.mark.asyncio
async def test_a_refused_script_is_data(status):
    def handler(request):
        return httpx.Response(status, json={"statusCode": status, "message": "steps.1.target: $x is not defined before this step"})

    answer = await dry_run_script(portal(handler), "jwt", STEPS)
    assert answer == {"ok": False, "refused": "steps.1.target: $x is not defined before this step"}


@pytest.mark.asyncio
async def test_a_denial_is_an_error():
    with pytest.raises(PortalAuthError):
        await dry_run_script(portal(lambda r: httpx.Response(403, json={"message": "denied"})), "jwt", STEPS)


def test_the_summary_ties_submit_errors_to_their_steps():
    answer = {
        "ok": True,
        "steps": [
            {"index": 0, "wouldCreate": [{"fact_uid": "11"}]},
            {"index": 1, "wouldCreate": [{"fact_uid": "12"}, {"fact_uid": "13"}]},
        ],
        "wouldCreate": [{"fact_uid": "11"}, {"fact_uid": "12"}, {"fact_uid": "13"}],
        "validation": {"valid": False, "checked": 3, "validationErrors": [
            {"index": 2, "fact_uid": "13", "lh_object_name": "rises", "rel_type_name": "is located in",
             "rh_object_name": "room 303", "message": "can't play role1"},
        ]},
    }
    assert summarize(answer) == {
        "ok": True, "stepsRun": 2, "facts": 3,
        "submitCheck": {"valid": False, "errors": [
            {"step": 1, "fact": "rises is located in room 303", "message": "can't play role1"}]},
    }


def test_the_summary_of_a_failed_step_and_a_refusal():
    failed = summarize({"ok": False, "steps": [], "wouldCreate": [],
                        "failedStep": {"index": 4, "target": "1", "method": "say", "message": "no speaker"}})
    assert failed["failedStep"] == {"index": 4, "method": "say", "message": "no speaker"}
    assert summarize({"ok": False, "refused": "bad"}) == {"ok": False, "refused": "bad"}
