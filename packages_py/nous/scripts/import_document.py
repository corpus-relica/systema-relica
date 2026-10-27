"""Import a document as a script of graph method calls (#1273), from the shell.

    ./venv/bin/python scripts/import_document.py DOC.txt --out RESULT.json \
        [--title "…"] [--collection UID] [--token-command "…"] [--model …]

Reads DOC.txt, runs the importer (NOUS_IMPORT_MODEL, default Opus) against
Portal (PORTAL_URL) as the token's holder, and writes the result: the script
(`steps`, the scorer's candidate format), its last dry run, the possible
matches, the model's notes, usage and the trace. Nothing is written to the
graph: every call is a read or a dry run.

The token: NOUS_IMPORT_TOKEN, or the output of --token-command, which is run
again every 10 minutes (access tokens live 15, a run may take longer). The
token is never printed or saved.

--collection is the corpus collection: the dry run writes into it. Use a
collection you own (#1288, docs/dev/owned-collections.md), so the import can
be committed there and dropped when done; without it the dry run writes into
your default. Existing things are found with `resolve` (#1310) in everything
the token's holder can see.
"""

import argparse
import asyncio
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from src.config import IMPORT_MODEL  # noqa: E402
from src.services.importer.importer import DocumentImporter  # noqa: E402
from src.transport.portal_rest import PortalRestClient  # noqa: E402

TOKEN_LIFETIME = 10 * 60


def token_source(command):
    """An async token source: the env token, or the command's output, fresh
    every TOKEN_LIFETIME seconds."""
    fixed = os.environ.get("NOUS_IMPORT_TOKEN")
    if not command and not fixed:
        sys.exit("Give a token: NOUS_IMPORT_TOKEN or --token-command.")
    held = {"token": None, "at": 0.0}

    async def token():
        if not command:
            return fixed
        if held["token"] is None or time.monotonic() - held["at"] > TOKEN_LIFETIME:
            out = subprocess.run(command, shell=True, capture_output=True, text=True)
            if out.returncode != 0 or not out.stdout.strip():
                raise RuntimeError(f"--token-command failed (exit {out.returncode})")
            held["token"], held["at"] = out.stdout.strip(), time.monotonic()
        return held["token"]

    return token


def summary_lines(result):
    dry = result.get("dryRun") or {}
    check = dry.get("submitCheck") or {}
    usage = result.get("usage") or {}
    tokens = {k: sum(u.get(k, 0) for u in usage.values()) for k in ("input_tokens", "output_tokens")}
    lines = [
        f"stopped: {result['stopped']} after {result['seconds']} s, {result['toolCalls']} tool calls, {result['dryRuns']} dry runs",
        f"script: {len(result['steps'])} steps",
    ]
    if "refused" in dry:
        lines.append(f"dry run: refused: {dry['refused']}")
    elif dry:
        lines.append(f"dry run: {'ok' if dry.get('ok') else 'FAILED'}, {dry.get('facts', 0)} facts, "
                     f"Submit's check {'valid' if check.get('valid') else 'NOT valid'} "
                     f"({len(check.get('errors') or []) + check.get('moreErrors', 0)} errors)")
        if dry.get("failedStep"):
            f = dry["failedStep"]
            lines.append(f"  failed step {f.get('index')} ({f.get('method')}): {f.get('message')}")
    if result.get("possibleMatches"):
        lines.append(f"possible matches for the reviewer: {', '.join(result['possibleMatches'])}")
    if result.get("ambiguous"):
        lines.append(f"handed back by resolve, for the reviewer: {', '.join(result['ambiguous'])}")
    lines.append(f"tokens: {tokens['input_tokens']} in, {tokens['output_tokens']} out ({result['model']})")
    if result.get("notes"):
        lines += ["notes:", result["notes"]]
    return lines


async def main(args):
    with open(args.document) as f:
        text = f.read()
    rest = PortalRestClient()
    try:
        importer = DocumentImporter(
            rest, token_source(args.token_command), args.collection,
            model_name=args.model, timeout_seconds=args.timeout,
        )
        result = await importer.run(text, title=args.title)
    finally:
        await rest.aclose()
    with open(args.out, "w") as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
    print("\n".join(summary_lines(result)))
    print(f"written: {args.out}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("document")
    parser.add_argument("--out", required=True)
    parser.add_argument("--title")
    parser.add_argument("--collection", type=int, help="the corpus collection (existing things are reused only from it)")
    parser.add_argument("--token-command", help="prints a token; run again every 10 minutes")
    parser.add_argument("--model", default=IMPORT_MODEL)
    parser.add_argument("--timeout", type=float, default=45 * 60, help="seconds (default 2700)")
    asyncio.run(main(parser.parse_args()))
