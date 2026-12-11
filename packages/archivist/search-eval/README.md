# Search eval set (#960)

A frozen list of test searches, each paired with the entity it should find, plus a runner that scores a search endpoint against it. It is stage A of the search arc (#952; spec: `systema-relica-ctx/search-vector-ingestion-arc-spec.md`). It measures today's `search:general`, then the trigram `search:hybrid` (#959), then embeddings (#954) and the graph re-rank (#955).

**On demand only.** It never runs in CI or in `yarn test`. It talks to the running dev services (Shutter, Portal) and reads the dev DB, but writes nothing, except `search:eval:fixtures`, which adds benson's private test entities once. Never run it at the same time as `test:e2e` or `content:check`. To run it against another install, see "Another install" below.

## Running

```bash
# Check the set against the current dev data: every expected entity exists,
# has its recorded name, and is visible to benson.
yarn workspace @relica/archivist search:eval:verify

# Score an endpoint (adapter) against the set.
yarn workspace @relica/archivist search:eval --adapter portal-rest
yarn workspace @relica/archivist search:eval --adapter portal-rest --compare <kept report.json>
```

Flags:

- `--set <n>`: the set to use (default: the newest).
- `--adapter <name>`: the endpoint to score.
- `--split tune|holdout|all`: which part of the set (default `tune`, see below).
- `--bucket <name>`: only these cases.
- `--compare <report>`: fail on a regression against an earlier report.
- `--allow-skips`: don't fail when a case's refs don't resolve.
- `--unfrozen`: score a set that has no manifest yet (while authoring it).
- `--sets <dir>`: another sets folder (tests, experiments).
- `--out <dir>`: where the report goes (default `search-eval/reports/`).

The runner signs in as **benson**, the test account (on dev: user 36, collection 1000006985), with a token minted on Shutter's loopback route, or from `SEARCH_EVAL_TOKEN`. It never prints or writes the token. Portal works out benson's collections from the token itself, so the scores reflect what an ordinary user sees.

Exit codes:

- `0` ok;
- `1` a regression against `--compare`;
- `2` a case returned something benson must not see;
- `3` the endpoint failed. Portal answers some errors with HTTP 200 and `success:false`; those count as errors, never as an empty result;
- `4` cases skipped because their refs didn't resolve (without `--allow-skips`), or problems found by `--verify`;
- `5` the set is invalid, unfrozen (without `--unfrozen`), or doesn't match its manifest.

### Another install

Every address the runner uses comes from the environment, so it can score a fresh install (a throwaway database and services on other ports) without touching dev:

- `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`: the database `--verify` and the Relica-ref lookups read;
- `PORTAL_URL`, `SHUTTER_URL`: the services searched and the token minted on;
- `SEARCH_EVAL_USER_ID`, `SEARCH_EVAL_COLLECTION`: the test account and its default collection (dev's benson, 36 and 1000006985, when unset). Make an account named benson on the install and give its numbers here; a value that isn't a user id or a UID is refused.

Then run `search:eval:fixtures` once (benson's private test things go in that collection). Set 2's scope controls also need another account's private things; #23's context directory has the script that makes them.

## Reports

- **Local runs** write to `search-eval/reports/`, which is gitignored.
- **Kept reports** (each baseline, before/after for a PR) go in the issue's context directory, never in the code repo. The summary below is the only result kept here.
- **What a report records:** the set hash, the commit, the date, every case's rank, and drift warnings.

### Set 2 on Gellish 2020 (#23)

Set 2's tune split (106 cases, 103 scored; the 3 scope controls are checked for leaks only) on a fresh install from the `text-uids` seeds. The hold-out was not run.

Embeddings on the 2020 install: 66,636 things embedded, 0 missing (a full backfill, none failed; model `openai/text-embedding-3-large` at 1536 dimensions, 7.5 minutes).

| Adapter | hit@1 | hit@5 | hit@10 | MRR | Known misses |
|---|---|---|---|---|---|
| portal-rest | 42% | 52% | 56% | 0.47 | 24 |
| portal-hybrid | 79% | 85% | 86% | 0.82 | 13 |
| portal-hybrid-vectors | 81% | 88% | 94% | 0.85 | 0 |

No case leaked, and none returned an error. Meaning search finds 5 of 8 definition-only cases and 2 of 5 paraphrases in its top 10. For shape only, set 1's tune split on dev's Gellish 2012 library scored 55%, 87% and 95% hit@10 with the same three adapters (MRR 0.43, 0.84, 0.90): the two sets ask different questions of different libraries, so the numbers don't compare case by case. The reports are in `systema-relica-public-ctx/23-re-measure-search-resolve-and-placement-on-the-2020-library/search-eval-reports/`.

## The set

`sets/<n>/` holds one JSON file per bucket and a `MANIFEST.json` with their hashes.

- **A set is frozen:** `src/__tests__/search-eval-frozen.spec.ts` fails if a file no longer matches its hash, and the runner refuses such a set.
- **To freeze a set,** `search:eval:verify --freeze [--set <n>] [--supersedes <n>] [--note <text>]`: it verifies against dev, refuses a set that's already frozen, and writes `MANIFEST.json`.
- **To change cases,** make `sets/<n+1>/` and freeze it with `--supersedes <n>`. Never edit a frozen set, and never tag it in git: `vX.Y.Z` tags belong to CI.
- **Hold-out:** 30% of each bucket is marked `split: "holdout"` (`holdoutIds`: the bucket's ids ranked by hash). Nobody looks at those scores while tuning. They give the honest numbers for the stage F benchmarks. Scope controls run in every split.

How a case names its expected entities:

- **Library entities** (Gellish, UID below 1,000,000,000) by `uid`, with the `name` recorded to catch drift.
- **Relica entities** (minted, UIDs change on a reseed) by `name` plus the `kind` they are classified, specialised or qualified (a value) under, resolved at run time; `pin` records the dev UID at freeze time, and a mismatch is reported as drift.

## Adding an endpoint

An adapter implements `search(query, filter, limit) → Hit[]`, with `Hit = {uid, name, matchedName, matchedVia, rank}`, ranked best first and one hit per entity. There are three:
- **`portal-rest`** (stage `substring`) scores `GET /generalSearch/text` (`search:general`). It has no values filter, so `valuesOf` is sent as the kind's `constraint` cone.
- **`portal-hybrid`** (stage `trigram`, #959) scores `GET /generalSearch/hybrid` (`search:hybrid`) with names only (`vectors=false`, so it stays comparable with reports from before #965). It sends `valuesOf` natively.
- **`portal-hybrid-vectors`** (stage `embeddings`, #965) scores the same endpoint with meaning matches. It needs NOUS running with an OpenAI key, and fails the run (exit 3) on an answer whose `retrieval.vectors` is `unavailable`, so names only is never scored as an embeddings run. About 2% of query embeds take longer than search waits (0.8 s); a re-run passes, as the late vector is kept. Right after the services start, the first query embeds can be slow enough that three in a row time out, and Archivist then searches by name only for 30 s, so every case of that run fails as unavailable: run it again.

Each adapter declares its **stage**: `substring` (today), `trigram` (#959), `embeddings` (#954) or `rerank` (#955). A case that can't pass before some stage says `expectedToFail: {reason, until: <stage>}`, e.g. a typo until `trigram` or a paraphrase until `embeddings`. The runner reports it as a known miss for an adapter at an earlier stage, never as a failure. A frozen set names stages, never adapters, so it stays right as adapters are added.
