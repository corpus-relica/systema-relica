"""NOUS's time limits fit inside the waits of the callers that ask it (TypeScript, websocket-clients)."""
import re
from pathlib import Path

from src import config

CLIENTS = Path(__file__).resolve().parents[4] / "packages/websocket-clients/src/clients"


def _ms(file: str, name: str) -> float:
    text = (CLIENTS / file).read_text()
    match = re.search(rf"export const {name}\s*=\s*([\d_]+)", text)
    assert match, f"{name} not found in {file}"
    return int(match.group(1).replace("_", "")) / 1000


def test_the_judge_and_placer_time_limits_nest():
    request = _ms("BaseWebSocketClient.ts", "REQUEST_TIMEOUT_MS")
    judge_wait = _ms("NOUSSocketClient.ts", "JUDGE_TIMEOUT_MS")
    place_wait = _ms("NOUSSocketClient.ts", "PLACE_TIMEOUT_MS")
    assert config.JUDGE_TIMEOUT_SECONDS <= config.JUDGE_DEADLINE_SECONDS < judge_wait < request
    assert (
        config.PLACEMENT_REQUEST_TIMEOUT_SECONDS
        < config.PLACEMENT_CONCEPT_SECONDS
        < config.PLACEMENT_DEADLINE_SECONDS + 1
        < place_wait
        < request
    )
