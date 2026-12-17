"""The import command's token handling and summary (#1273)."""

import importlib.util
import os

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location(
    "import_document", os.path.join(HERE, "..", "..", "scripts", "import_document.py"))
cli = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cli)


@pytest.mark.asyncio
async def test_the_token_command_is_run_again_once_the_token_is_old(monkeypatch, tmp_path):
    monkeypatch.delenv("NOUS_IMPORT_TOKEN", raising=False)
    counter = tmp_path / "n"
    command = f"echo x >> {counter}; wc -l < {counter}"
    token = cli.token_source(command)
    assert await token() == "1"
    assert await token() == "1"  # still fresh
    monkeypatch.setattr(cli, "TOKEN_LIFETIME", -1)
    assert await token() == "2"


@pytest.mark.asyncio
async def test_the_env_token_is_used_as_is(monkeypatch):
    monkeypatch.setenv("NOUS_IMPORT_TOKEN", "abc")
    assert await cli.token_source(None)() == "abc"


def test_no_token_is_refused(monkeypatch):
    monkeypatch.delenv("NOUS_IMPORT_TOKEN", raising=False)
    with pytest.raises(SystemExit):
        cli.token_source(None)


def test_the_summary():
    result = {
        "stopped": "finished", "seconds": 300, "toolCalls": 80, "dryRuns": 6, "steps": [{}] * 110,
        "dryRun": {"ok": False, "facts": 200, "failedStep": {"index": 40, "method": "say", "message": "no speaker"},
                   "submitCheck": {"valid": False, "errors": [{}, {}], "moreErrors": 3}},
        "possibleMatches": {"Trinity": []}, "ambiguous": {"the One": []}, "model": "m",
        "usage": {"m": {"input_tokens": 10, "output_tokens": 2}}, "notes": "Left out the fire.",
    }
    lines = cli.summary_lines(result)
    assert lines[2] == "dry run: FAILED, 200 facts, Submit's check NOT valid (5 errors)"
    assert lines[3] == "  failed step 40 (say): no speaker"
    assert "possible matches for the reviewer: Trinity" in lines
    assert "handed back by resolve, for the reviewer: the One" in lines
    assert lines[-1] == "Left out the fire."
