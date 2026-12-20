# SERVICE: NOUS - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: nous
- **Package Path**: packages_py/nous/
- **Namespace**: @relica/nous (Python service)
- **Primary Role**: AI/ML inference and reasoning - provides semantic understanding and intelligent analysis
- **Mental Model**: "The Brain" - Cognitive processing unit for natural language interaction with Gellish semantic models

## INTEGRATION POINTS
- **WebSocket Actions**: 
  - NOUSActions.CHAT_PROCESS_INPUT -> src/server/socketio_server.py:handle_process_chat_input_direct (line 224)
  - NOUSActions.AI_GENERATE_RESPONSE -> src/server/socketio_server.py:handle_generate_response_direct (line 251)
  - NOUSActions.SYSTEM_PING -> src/server/socketio_server.py:handle_ping_direct (line 214)
  - NOUSActions.CONJURE_DEFINITION -> src/server/socketio_server.py:handle_conjure_definition_direct (line 262)
  - NOUSActions.SESSION_SUGGEST -> src/server/socketio_server.py:handle_session_suggest_direct (line 385); answers later with NOUSEvents.SESSION_SUGGESTIONS (#1170)
  - NOUSActions.EMBED (`nous.ai/embed`) -> src/server/socketio_server.py:handle_embed_direct — texts (1–256) → unit-length vectors, answered in the ack with the model id (`openai/text-embedding-3-large@1536`) and the indices it cut (texts over 8,000 characters); a failure is DATA, `{ok: false, code: not_configured | invalid | provider_error}`, never `success: false` (#962). Stateless: no graph read, no credential; Archivist calls it directly. The provider sits behind `src/services/embedder.py` (`build_embedder`), which normalizes every vector whatever the provider
  - NOUSActions.JUDGE (`nous.ai/judge`) -> src/server/socketio_server.py:handle_judge_direct — resolve's judge (#1309): up to 25 mentions, each with up to 8 candidates' evidence cards from Archivist, → one judgement each (`matched` with a UID, `probably-new` or `ambiguous`, with a probability per candidate and for "a new thing"), answered in the ack with the model, cut-off and `calibrated`; a failure is data (`ok: false`, code `not_configured | invalid | provider_error`), and a mention the judge couldn't answer is `ambiguous` with `failed`. Stateless like embed. `src/services/resolver/`: `cards.py` renders the mention and each card as the resolve lab's text (field for field, so the lab's cut-off still means something; the lab is in a private repository), `judge.py` (`build_judge`: Jev through TypeSafe's API, or OpenAI's Decisions API), `verdict.py` (one choice over the candidates and "a new thing"; `probably-new` never when meaning search was unavailable). **The cards can carry text from the asker's private collections, and go to the judge's provider** (TypeSafe or OpenAI), as chat sends graph text to Anthropic (operator, #1309)
  - NOUSActions.PLACE (`nous.ai/place`) -> src/server/socketio_server.py:handle_place_direct — the placer (#1427): up to 10 new concepts (word, definition, the nearest kinds Archivist found) and the caller's 1146 spine as rows → one placement each (`confident | review | unplaced`, up to 5 candidate parents by UID with probability and is-a, `existsAs`, `senseTraps`, confidence, category), answered in the ack with the model, cut-off and `calibrated`; a failure is data. Stateless: the spine is built per call (`run.spine_taxonomy`: the whole spine; nothing is left out since #21, Gellish 2020 having no "to occur" verb tree) and never kept, since it is the caller's view. `src/services/placer/`: `questions.py` (place-eval's, byte for byte: the file to argue with; place-eval is in a private repository), `place.py` (place-eval's pipeline: category → nearest kinds + genus → relate → walk up → beam walk down → run-off → family fit), `taxonomy.py` (from rows), `judge.py` (`PlacementJev`: many questions per request, a deadline and a budget of requests per concept), `run.py` (a thread per concept behind a semaphore; `placement_of`: place-eval's triage at the cut-off, never `confident` without meaning search; a concept that fails is `review` with `failed`). Like the judge's cards, **the spine and definitions can carry text from the asker's private collections and go to TypeSafe**
  - NOUSActions.CHAT_CLEAR_HISTORY -> (handler not implemented)
- **REST Endpoints**: `GET /health` only (#988). Everything else is Socket.IO.
- **Dependencies**: **Portal, and nothing else** (ADR-026, #988). LangChain/LangGraph for the agent; the embeddings provider (OpenAI) for `nous.ai/embed`.
- **Dependents**: Portal (AI interface), Archivist (embeddings, #962; resolve's judge, #1309; the placer, #1427), Frontend applications (chat/reasoning interface)
- **Data Stores**:
  - No direct persistence (stateless reasoning)
  - Reads the graph through Portal, as the requesting user
  - Uses in-memory conversation context

### Reads go through Portal, on the caller's credential (ADR-026, #988)

NOUS no longer opens sockets to Archivist, Aperture, or Clarity2. Those gateways
have **no authentication of any kind**, so reaching them directly would mean NOUS
asserting its own identity and collection scope. Instead every request carries
`auth: {jwt}` — the asking user's own credential, forwarded by Portal (#987) —
and Portal re-resolves `visibleCollections` server-side.

Practical consequences when working here:

- A read with no credential is not an error, it returns **empty**. That is the
  default-deny failure mode, and it is why `PortalSession` refuses to build a
  session on an empty scope and why the smoke tests assert non-empty explicitly.
- Portal starts **after** NOUS, so nothing connects at boot. Sessions are lazy.
- Access tokens live 15 minutes; a session re-authenticates when the incoming
  credential differs from the one it holds.
- Tool calls go over **REST**, not the WS session — Portal's WS surface lacks
  most reads, and its apparent substitutes (`LOAD_*`) mutate the environment.
  Since #995 this is also a **security property, not only a workaround**:
  `PortalSession._call` takes any action string, so a WS tool path would be
  reachable to `user:deleteEntity`. The agent cannot write to the graph because
  its transport cannot *address* those handlers — not because it was given no
  tool. Do not consolidate the environment routes onto the session (ADR-027 §5).

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: main.py:main() (Python service bootstrap)
- **Key Controllers**: Socket.IO event handlers only
- **Key Services**:
  - NOUSSocketIOServer: src/server/socketio_server.py:NOUSSocketIOServer
  - PortalSessionManager / PortalSession: src/transport/portal_session.py
  - PortalRestClient: src/transport/portal_rest.py
  - **Tool registries — there are TWO, and the split is a safety boundary**
    (src/tools/build.py):
    - `build_registry()` — 12 read-only tools (src/tools/read_tools.py). Also
      used by `definition_generator.py`, the ✨ button.
    - `build_agent_registry()` — those 12 plus the 9 environment-management
      tools (src/tools/environment_tools.py) = 21. Used by the agent loop only.
    - Composing the environment tools into `build_registry()` would let
      *generating a definition* move the user's screen as a side effect. Add a
      new tool to the right one (#995).
    - **No graph write in the agent's tools.** Writes to the shared graph are
      #60's, not the environment tools'. `test_environment_tools.py`
      `TestNoGraphWrites` fails on any agent tool whose name has a write verb
      as a whole word (submit, delete, relate, persist, invoke, create …);
      matched per word, since `load_all_related_facts` writes nothing.
    - **The credential rides each call**, never kept on the tool layer: two
      users' turns overlap, and a longer-held credential would let one user's
      scope move another's environment.
    - **No size cap on cone loads, by decision (ADR-027 §4):** the
      `load_subtypes_cone` description (use it SPARINGLY, prefer
      `load_all_related_facts`) is the only thing that keeps a cone from
      filling the context window, and `TestDoctrine` checks it still says so.
  - EnvironmentTracker + EnvironmentDiff + projection: src/environment/
    - **Portal events carry an extra argument.** Portal's gateway runs socket.io
      connection state recovery (`DEFAULT_CONFIG`, websocket-contracts base
      gateway), which appends a replay offset to every broadcast. The JS client
      strips it; python-socketio has no recovery support and passes it on, so
      `PortalSession.on` delivers only the first argument. Before that, every
      environment handler raised TypeError on the socket's own task — silent —
      and the tracker only ever learned of changes through reconcile, without
      their `origin`.
    - The handlers read the keys the emitters actually send: Aperture's
      selection events carry `uid` (not `entityUid`/`factUid`), the gateway's
      rename broadcast is `{data: {entity_uid, new_name}}`. Tests in
      `test_environment.py::TestTheShapesPortalActuallySends` are taken from
      the emitters; keep them that way.
  - DefinitionGenerator: src/services/definition_generator.py
    - Returns only the "that …" clause under the picked supertype, or "" when
      it has no suggestion (#1110). With `newSupertype {name, definition}`
      (#1111), the concept goes under a supertype the form is still defining:
      the hierarchy is read for `supertypeUID`, and the new supertype is added
      above it as a context line (`with_new_supertype`).
  - SessionSuggester: src/services/session_suggester.py (#1170)
    - Proposals for a Clarity2 modelling session's CURRENT STEP: entity values
      (with confidence, reasons, up to three alternatives), "define new" hints
      and plain explanations of the step's terms. **It proposes only**: the
      person accepts a proposal with their own SET_FIELD in Clarity2.
    - Portal sends `nous.session/suggest {requestId, userId, sessionId,
      viewModel, auth}`; the handler returns a receipt at once (Portal waits
      30 s, a run may take 120 s) and emits `nous.session/suggestions
      {requestId, sessionId, suggestions | error}` later. A request without a
      requestId, view model or credential is refused in the receipt.
    - One short LangGraph ReAct run per request on `build_registry()` — reads
      only, no environment tools, so a suggestion cannot write to the graph
      or move the person's screen. Recursion limit 30, timeout 120 s. Its own
      system prompt (`build_suggester_prompt()`, the same bytes every request,
      so it caches); the step travels in the user message (`render_step`).
    - The answer is JSON and is checked, not trusted: a proposed UID must have
      come back from a tool during THIS run or be listed by the step itself
      (candidate, current value, choice, search root; drafts only where the
      field takes drafts), and the graph's name replaces the model's; for a
      "kinds under X" search the proposed kind's lineage must contain X
      (`keep_within_constraints`, kept when the lineage cannot be read);
      field ids, row cells, choices, cardinalities and hint procedures must be
      the step's own; confidence is clamped to 0..1; ids are `<stepId>-<n>`.
      A definition proposal goes through `to_clause` like the ✨ button's.
    - Failures reach the person as `error`, in plain words (`SuggestionError`).
  - DocumentImporter: src/services/importer/ (#1273)
    - Turns a document into a script of graph method calls for Portal's
      script runner (#1264), dry-runs it with Submit's check (#1265) and
      returns it for a person to review. **It never commits**: every call is a
      read or a dry run. Started from the shell only for now:
      `./venv/bin/python scripts/import_document.py DOC --out RESULT.json
      [--collection UID] [--token-command CMD]` (token from
      `NOUS_IMPORT_TOKEN` or the command, re-run every 10 min); import-eval runs it on a reference and scores it
      (#1274; import-eval is in a private repository, not published here).
    - One LangGraph ReAct run (`importer.py`) on `NOUS_IMPORT_MODEL`
      (default `anthropic:claude-opus-5-5`; chat keeps `NOUS_AGENT_MODEL`),
      recursion limit 500, 45 min. The model builds the script step by step
      with the run's tools (`tools.py`): `find_kind` (hits with parents, so
      sense traps show), `find_value`, `resolve` (#1310), `describe_method`,
      `add_steps`/`replace_steps`, `show_script`, `dry_run`. Tool calls run
      one at a time under the run's lock, in order, and are traced.
    - Rules in code: a step's UID (target, or an argument that takes one)
      must have been shown by a tool in THIS run or be on the menu; no kind is
      ever made (no tool for it); existing things come from `resolve`
      (`POST /generalSearch/resolve`, a scene's mentions with their context and
      the document's title as `source`), in everything the user can see (#1310
      superseded the corpus-only rule of 2026-10-08): a `matched` UID is usable,
      an `ambiguous` mention's candidates are usable and the mention is listed
      in the result's `ambiguous` for the reviewer, a `probably-new` one's
      candidates are shown but not usable. Every answer is kept in
      `resolutions`.
      `add_steps` checks method, `let`, `$refs` and the 500-step limit at once.
    - The menu (`menu.py`): the eleven methods the reference import used,
      params read live from `/method/all`, each with its own usage line
      (`USES`; most definitions carry no description) and the involvement
      relations. The prompt (`prompt.py`) is MDR-002 50–56 in plain rules,
      with examples NOT from the Matrix opening (the importer is scored
      against that reference); change it with MDR-002.
    - Whatever stops the agent (finished, step or time limit), the result
      ends with a dry run of the script as it stands. langgraph 1.x answers
      "Sorry, need more steps…" at the step limit instead of raising.
  - Health: src/server/health.py
  - **Agent** (#989): src/agent/
    - `agent.py` — the LangGraph loop. `astream(stream_mode="updates")`, NOT
      `ainvoke`: per-step progress is impossible otherwise. Final answer comes
      from `AIMessage.text`, never `.content` (on Anthropic that is a list of
      block dicts). `interrupt_before` is threaded but unused — the seam for
      human-approved writes, which need a checkpointer that is already here.
      Puts the explicit cache marker on the system prompt, the environment
      header at the front of the user's message (`run(context=...)`), and
      logs one `Turn usage (thread=…)` line per turn: model calls, cache
      read / cache write / uncached input, output. Counts only, no content.
    - `model.py` — `NOUS_AGENT_MODEL` (default `anthropic:claude-sonnet-5`).
      Temperature is UNSET by default: current Anthropic models reject it with
      HTTP 400. LangSmith is off unless `NOUS_LANGSMITH_TRACING` is set, and
      the off case is written explicitly because traces carry conversation
      content off the machine. **Prompt caching** is on for Anthropic models
      only: the request-level automatic marker (via `model_kwargs`), plus the
      explicit system-prompt marker placed in `agent.py`. Five-minute
      lifetime; `NOUS_CACHE_TTL=1h` for one hour (writes cost 2x instead of
      1.25x — worth it only if users often pause 5–60 minutes between
      messages).
    - `prompt.py` — brief semantic grounding, heavy operational doctrine. The
      UID rule leads and carries its reason. **Must come out byte-identical
      on every turn** — it is cached, and a changed system prompt invalidates
      the whole cached conversation behind it. Nothing per-turn goes in it.
    - `results.py` — what the model is shown of a tool result. `compact` cuts
      Portal fact rows (36 columns, ~1.3 KB) to the triple plus any optional
      meaning (definitions, unit, roles, context, intention, remarks), applied
      in `tool_bridge.py` only, so grounding and the definition generator
      still get full rows. `make_shrink_hook` (the graph's `pre_model_hook`)
      shows the model earlier turns' large results as one line naming their
      entities and UIDs, cuts earlier `<environment>` blocks to one line (the
      latest message has the current one), and drops earlier turns' thinking
      blocks — required, because shortening edits the history and Fable 5.1 /
      Opus 5.5 reject a replayed thinking block whose history changed. It also
      puts a cache marker on the previous turn's last message: shortening
      rewrites that turn at each boundary, so without a read point just before
      it every turn would re-write the whole history. It never writes state:
      the checkpoint keeps every result in full. `fit` (#999) is the last
      guard on THIS turn's answers: the bridge holds each to 40,000
      characters (halving the largest list, leaving a `<key>Omitted` count)
      and a `TurnBudget` holds one turn's answers to 240,000 together, after
      which a call gets a short "budget spent" note, never a `TOOL_ERROR`.
    - `src/tools/shaping.py` (#999) — the limits and `page()`: the cone,
      related-fact and environment reads answer a page at a time (100, at
      most 300, cut early by size so the reported range and `nextOffset` are
      true), the cone in `cone_order` (nearest subtypes first, fixed for the
      same rows). Every cone page asks Portal again: no cache, by decision.
    - `tools/environment_tools.py` — `without_environment` replaces the whole
      environment Aperture returns from every load/unload with
      `environmentFactCount`, keeping `facts` (what the change did). Otherwise
      each change put a second full copy of working memory into every later
      call of the turn. Portal's response to other callers is unchanged.
    - `grounding.py` — corpus-specific values read from the live graph on the
      FIRST CREDENTIALED TURN and cached (ADR-026 leaves nothing to read with
      at boot). Degrades to constants on failure.
    - `context.py` — **the current environment contents, every turn**, up to
      `MAX_INLINE_FACTS` (300); above it, the count and a pointer to
      `get_environment_facts`. From the second turn on, a short attributed
      diff ("You loaded 4 facts about …") — rows listed only when the contents
      are not. Always emits `Environment: N facts loaded` and the selection.
      Sent as an `<environment>` block at the front of the user's message, not
      in the system prompt, so it never invalidates the cached prefix. This
      revises #995's "full contents once, literal diffs after": from diffs the
      model has to replay every change since the baseline to know what is
      loaded, which it does unreliably over a long conversation. The 300-fact
      cutoff limits what is *written into every message*, not what can be
      loaded — ADR-027 §4's "no size cap" still holds for loading.
    - `tool_bridge.py` — registry -> LangChain, bound PER TURN because the
      context carries the caller's credential.
    - `progress.py` — steps -> `ChatProgressEventSchema`. `summary` is a
      rendering, never a dump.
    - `search_tracker.py` + `src/services/search_log.py` — the agent's
      searches, logged for search eval sets (#1204, #960's `agent` bucket).
      Off unless `NOUS_SEARCH_LOG` names a file (only dev sets it). One JSON
      line per `search_text` call, written after the turn's answer:
      `{ts, turn, query, kindUID, valuesOf, limit, resultCount, error, picked,
      linkedInAnswer}`. `picked` (`{uid, name, kindName, rank}`) is the first
      LATER call in the same turn whose `uid`/`uids` is one of the hits
      (unloading and the search's own filter UIDs don't count); a hit the
      answer only links goes in `linkedInAnswer`; a pick in a later turn is
      not seen. `turn` is a random id per turn. Never logged: the user, the
      environment, the thread id (it IS the user id), the user's message,
      tokens, hit definitions. Rotates at 5 MB × 5; a failed write or a
      tracker error is a warning, never a failed turn.
- **WebSocket Handlers**: 
  - process-chat-input -> src/server/socketio_server.py:handle_process_chat_input_direct (line 224)
  - generate-response -> src/server/socketio_server.py:handle_generate_response_direct (line 251)
  - ping -> src/server/socketio_server.py:handle_ping_direct (line 214)
  - conjure-definition -> src/server/socketio_server.py:handle_conjure_definition_direct (line 262)
  - nous.session/suggest -> src/server/socketio_server.py:handle_session_suggest_direct (line 385)
- **Database Models**: No direct models (accesses data via service clients)
- **Types/Interfaces**: 
  - NOUSActions, NOUSEvents in websocket-contracts/src/services/nous.ts
  - Python type hints in service classes

## DEVELOPMENT PATTERNS
- **Common Operations**: 
  - Chat Processing: NOUSActions.CHAT_PROCESS_INPUT for natural language interaction
  - AI Response Generation: NOUSActions.AI_GENERATE_RESPONSE for LLM inference
  - Definition Generation: NOUSActions.CONJURE_DEFINITION for semantic concept creation
  - Health Monitoring: NOUSActions.SYSTEM_PING for service availability
- **State Management**: One Portal session, environment tracker and turn
  context per user; conversation history in a process-lifetime `MemorySaver`
  (deliberately NON-durable — history resets on restart). Tools are bound per
  turn, never cached: they carry the asking user's credential.
- **Environment management (#995, ADR-027)**: The environment is the agent's
  **working memory**, not a user-owned view it may politely touch. Nine tools
  (load/unload entity and entities, load_all_related_facts, load_subtypes_cone,
  select entity and fact, clear) hit `POST /environment/*` on Portal. No
  approval for any of them, `clear_environment` included — they change one
  user's working set, not shared knowledge.
  - **Provenance.** Portal hardcodes `origin: "agent"` on these routes and
    `"user"` on the `PortalUserActions` socket handlers Viewfinder uses; a
    caller cannot mislabel itself. An **absent** `origin` means unknown, NOT
    `user` — cascade evictions (a fact deleted from the graph) and reconcile
    repairs carry none, because no actor requested them. The diff says it
    three ways: "You loaded…", "The user loaded…", "…were loaded, by whom is
    not recorded". Anything badging agent activity must key on `=== "agent"`.
  - **`load_entity` loads DEFINITIVE facts only** (1146/1225/1726), so working
    memory fills with classifications, not relationships: the agent can load
    exactly the right entities and still not traverse between them.
    `load_all_related_facts` is the tool that carries lateral structure. This
    limit is unresolved and bears on the premise above.
  - **A big load no longer ends a turn through its reply** (#999): the reply
    repeats at most 50 of the facts it loaded. What the environment holds is
    still uncapped (ADR-027 §4), and the next message's `<environment>`
    header still lists the whole batch, so a very large load can crowd out
    that turn instead. Prompt prose is the guard for that.
- **UIDs are text (#36)**: a UID is digits ("730044", at most
  9007199254740991) or a `#` number written by MDR-003 ("#34E-1" is 3.4,
  "#340E-2" is 3.40); a session draft's id is negative text ("-1", #31).
  `src/uids.py` holds the rules (`is_uid`, `is_draft_id`, `uid_order`,
  `path_uid`, `uid_from_link`), checked against `@relica/types`'
  `uid-edge-cases.ts` by `test_uids.py`, so the two can't drift. NOUS never
  turns a UID into a number: Portal refuses one sent as a JSON number (#32),
  `int("#34E-1")` fails, and an int-keyed dict or set misses every text UID
  with no error.
  - Tool schemas declare every UID parameter with `uid_param`/`uids_param`
    (a string, its description ending in `UID_DESCRIPTION`), and
    `ToolRegistry.invoke` refuses a UID that isn't UID text before anything
    is sent (`ToolArgumentError`, which reaches the model as a `TOOL_ERROR`
    that says to send it in quotes).
  - A UID in a URL path goes through `path_uid` (`/model/%2334E-1`): a bare
    `#` starts the fragment and the request leaves with the UID cut off.
  - Order UIDs with `uid_order` (digits before `#` numbers, then by length,
    then as text), never as text alone ("1000000000" sorts before "730000")
    or as numbers.
  - Entity links are written encoded, `[3.4](entity:%2334E-1)`, as Viewfinder
    reads them (#33); the prompt, `progress.py` and `search_tracker.py` take
    the link's target as anything up to `)` and keep it only when
    `uid_from_link` reads a UID.
  - The importer accepts a `#` number in a step without a search (its UID is
    its value, MDR-003), and refuses a UID written as a number.
  - The placer's `questions.py` is untouched (place-eval's, byte for byte;
    place-eval is in a private repository):
    its taxonomy and the found kinds are simply keyed by text.
- **Error Handling**: Python exception handling with Socket.IO error event emission
- **Testing Approach**: Python unit tests with mocked service clients and LangChain components
- **Debugging Tips**: 
  - Monitor LangChain/LangGraph execution traces in console output
  - Check Socket.IO connection status and event acknowledgments
  - Verify semantic model loading and tool availability in agent initialization
  - Use rich console logging for agent state transitions

## API SURFACE
### WebSocket API (Socket.IO Python)
- **Port**: 3006 (configurable via NOUS_PORT)
- **Actions**: See [websocket-contracts documentation](../websocket-contracts/README.md#nous-actions)
- **Message Patterns**: Asynchronous chat processing with real-time response streaming

### Socket server rules (`src/server/socketio_server.py`)
- **Action names and limits are shared with the TypeScript contracts.** `SESSION_SUGGEST`, `SESSION_SUGGESTIONS`, `EMBED`, `JUDGE` and `PLACE` match `NOUSActions`/`NOUSEvents` in `packages/websocket-contracts/src/services/nous.ts`; `EMBED_MAX_TEXTS_PER_REQUEST`, `PLACE_MAX_SPINE_ROWS` and `PLACE_MAX_FOUND` match the constants of the same name there; `JUDGE_MAX_ITEMS`/`JUDGE_MAX_CANDIDATES` match `RESOLVE_MAX_MENTIONS`/`RESOLVE_MAX_CANDIDATES` (`archivist/resolve.ts`), and `PLACE_MAX_CONCEPTS` matches `SUGGEST_SUPERTYPE_MAX_CONCEPTS` (`archivist/suggest-supertype.ts`). Change both sides together; `tests/unit/test_nous_contract_constants.py` fails when they differ.
- **Each text is cut to a character cap before it is embedded** (`embedder.py` `prepare`, the cut ones listed as `truncated`): OpenAI refuses a single input over 8,191 tokens and fails the whole request, and a token is at least one character for anything NOUS sends, so the cap stands in for a tokenizer. Requests are batched under OpenAI's 2,048 inputs and 300k tokens, and vectors go back rounded to 8 decimals.
- **The largest message NOUS accepts is 16 MB** (`MAX_HTTP_BUFFER_SIZE`): engineio's default is 1,000,000 bytes and a frame over it closes the socket, and 256 texts to embed can pass that (pinned by `test_accepts_messages_over_the_engineio_default`).
- **python-socketio and engineio log at WARNING and above only** (#53): at INFO they log every packet with its whole payload, and an embed reply is megabytes of numbers on one line (one backfill wrote a 1.17 GB log). The server logs to its own child logger `src.server.socketio_server.socketio` set to WARNING, with `engineio_logger=False`; NOUS's own lines are unchanged. Pinned by `tests/unit/test_socketio_logging.py`.
- **`requestId` is echoed, never interpreted** (#987): Portal↔NOUS is one socket shared by every user, so `sid` can't identify the asker; the id Portal mints is the only thing that routes an answer back to the one client that asked instead of broadcasting it.
- **The caller's JWT (`auth.jwt`) is a live user credential: never logged, never kept beyond the request or the run** (#987, #988). NOUS acts on behalf of the asking user, and Portal re-resolves collection scope from it, so without it every downstream read returns empty under default-deny rather than failing. Definition generation (`conjure-definition`) and session suggestions read the graph as that user the same way.
- **A request is logged by its type, the asking user, Portal's `requestId`, the session for a session request, and sizes, never its payload** (#130, `src/request_log.py`: `request_label`): chat text, a definition request's kind and supertype, a session's view model and the token stay out of every line at every level, the definition generator's lines included. The error logs of the chat, generate-response, definition and session-suggest paths (here, in `main.py` and in `definition_generator.py`) carry the exception's class and stack frames (`exception_trace`) but not its message, which can echo the request; the message still reaches Portal in the answer. Embed, judge and place keep their messages and tracebacks: those requests carry no credential and nothing a person typed. Portal's `conjure-definition` sends no user or request id, so its lines read `conjure-definition user=- request=-`. Pinned by `tests/unit/test_nous_logs_no_credentials.py`.
- **The embedder, the judge and the placer factory are built on first use**, and again after a failed build (e.g. the key was missing), so a fixed configuration needs no restart. The placer factory holds the key and model only: every call builds its spine and judges anew.
- **Suggestion runs are answered after their receipt** (#1170) and held in `_suggestion_tasks`, so the event loop doesn't drop a running task it only weakly references. The suggester words its own failures for the person.

### Process rules (`main.py`)
- **`src.config` is imported before anything else**: importing it loads the root `.env` and `.env.local` into the environment, and the agent model, the judges, the embedder and the definition generator read `os.environ` themselves.
- **The agent and the session suggester are built on first use**, so importing `main` needs no API key and the health endpoint and the socket server come up without one. The model and the conversation checkpointer are shared by every user; the tools are bound per turn, because they carry the asking user's credential.
- **Every turn reconciles the user's environment tracker before the environment header is built**: the event stream only speeds things up, and a change missed during a reconnect is picked up here instead of reaching the agent as a stale picture.
- **Where each user's conversation last looked (`turn_contexts`) is kept apart from the tracker**: the tracker holds the environment's whole history, and "since your last message" is a property of the conversation, not of the environment.
- **The health route is registered before socket.io attaches to the app**, or socket.io's catch-all route answers `/health` first.

### REST API
- **Endpoints**: None (WebSocket-only Socket.IO service)

## ENVIRONMENT & DEPLOYMENT
- **Port**: 3006 (configurable via NOUS_PORT)
- **Environment Variables**:
  - `NOUS_PORT`: Service port (default: 3006)
  - `NOUS_PYTHON`: the interpreter pm2 starts NOUS with (`ecosystem.config.js`, default `python3`); a server deploy points it at a venv holding NOUS's packages, which the system `python3` lacks.
  - `NOUS_BIND_HOST`, else `BIND_HOST`: the address NOUS listens on (default `127.0.0.1`, #95; `config.bind_host`). NOUS authenticates no socket caller, so only processes on the same host may reach it. `NOUS_HOST` is not this setting: Portal and Archivist read it as where NOUS is.
  - `PORTAL_URL`: the only service NOUS addresses (default: http://localhost:2204)
  - `OPENAI_API_KEY`: used by the definition generator and embeddings
  - `EMBED_PROVIDER` / `EMBED_MODEL` / `EMBED_DIMENSIONS`: embeddings (#962), default `openai` / `text-embedding-3-large` / `1536` (the #961 choice); a change means re-embedding every stored vector. `EMBED_TIMEOUT_SECONDS` (12, per provider request), `EMBED_MAX_RETRIES` (1), `EMBED_DEADLINE_SECONDS` (25, the whole call, under the caller's 30 s)
  - `GROQ_API_KEY` / `ANTHROPIC_API_KEY`: LLM provider keys (agent, #989)
  - `TYPESAFE_API_KEY`: resolve's judge (#1309), Jev through TypeSafe's own API. `JUDGE_PROVIDER` (`typesafe` default, or `openai`: the Decisions API with `OPENAI_API_KEY`), `JUDGE_MODEL` (`jev-1.13.0`, pinned: the cut-off is tuned per version; `gpt-6-luna` for openai), `JUDGE_CUTOFF` (0.75, chosen on #1310's tune rows), `JUDGE_CALIBRATED` (false by default for every setting: #1310 measured jev-1.13.0 at 0.75 on resolve-eval set 3's hold-out (resolve-eval's sets and harness are in a private repository, not published here), 35 right / 3 duplicates / 1 wrong / 9 ambiguous of 48, on the Gellish 2012 library, and it is not measured on the Gellish 2020 library (#23); #49 re-measures; set it to `true` by hand only for a measured setting), `JUDGE_TIMEOUT_SECONDS` (15, per mention), `JUDGE_DEADLINE_SECONDS` (20, the whole request, under Archivist's 22 s)
  - `TYPESAFE_API_KEY` also serves the placer (#1427): `PLACEMENT_PROVIDER` (`typesafe`), `PLACEMENT_MODEL` (`jev-1.13.0`, pinned), `PLACEMENT_CUTOFF` (0.9, the operator's choice on place-eval set 4's tune split), `PLACEMENT_CALIBRATED` (false by default for every setting: #1427 measured jev-1.13.0 at 0.9 on place-eval set 4's hold-out (place-eval's sets and harness are in a private repository, not published here), 82–85% of 39 acceptable or better over three runs, confident right 10 of 13, on the Gellish 2012 library, and it is not measured on the Gellish 2020 library (#23); #49 re-measures), `PLACEMENT_REQUEST_TIMEOUT_SECONDS` (15, one Jev request), `PLACEMENT_CONCEPT_SECONDS` (18), `PLACEMENT_DEADLINE_SECONDS` (22, the whole call, under Archivist's 24 s), `PLACEMENT_MAX_REQUESTS` (40 per concept; about 10 are needed), `PLACEMENT_CONCURRENCY` (4)
  - `NOUS_IMPORT_MODEL`: the document importer's model (#1273), default `anthropic:claude-opus-5-5`
  - `NOUS_CACHE_TTL`: prompt-cache lifetime for Anthropic models, `5m` (default) or `1h`
  - `NOUS_SEARCH_LOG`: file for the search log (#1204); unset = no log. On
    dev, put it in the root `.env.local`
- **Where settings come from**: the process environment first, then the
  monorepo root's `.env` and `.env.local` (`src/config.py`, the files the Nest
  services read; neither overrides an exported value). `packages_py/nous/.env`
  is stale and never read
  - `SMOKE_USERNAME` / `SMOKE_PASSWORD`: credentials for the live smoke tests
- **Python env**: use the local venv — **`./venv/bin/python -m pytest`**. The
  conda env CLAUDE.md names (`nous-systema-relica`) exists but has no
  `socketio`, no `pytest`, and cannot import `src`; `relica_nous` has the
  runtime deps but no pytest. Only the venv can run the suite (#995).
- **`pytest.ini` is inert**: its header is `[tool:pytest]` (the `setup.cfg` form), so none of its options apply and `asyncio_mode` stays strict. Mark every async test `@pytest.mark.asyncio` (a module-level `pytestmark` only when every test in the file is async). Fixing the header would change how every existing test is collected.
- **Database Requirements**: None (reads the graph through Portal)
- **Service Dependencies**: Portal only
- **Docker Configuration**: Python Socket.IO server with WebSocket client connections to other services

## AI DEVELOPMENT CONTEXT
- **When to Modify**: Adding new AI capabilities, semantic reasoning features, or LangChain integrations
- **Related Files**: 
  - packages/websocket-contracts/src/services/nous.ts (contract definitions)
  - packages/websocket-clients/ (TypeScript service clients)
  - Frontend chat/AI interaction components
  - LangChain agent tools and semantic model integrations
- **Contract Integration**: Well-defined WebSocket contracts with Zod validation schemas
- **Architecture Notes**: 
  - Uses LangChain/LangGraph for agent orchestration and tool integration
  - Specialized prompt engineering for Gellish semantic model navigation
  - Socket.IO Python server for real-time AI interaction
  - Stateless design with per-conversation agent instances
  - Integration with semantic model tools for knowledge graph exploration

## TROUBLESHOOTING
- **Service Won't Start**: Check Python dependencies, Socket.IO port availability, and LLM API credentials
- **WebSocket Connection Issues**: Verify Socket.IO compatibility with TypeScript clients and CORS configuration
- **LangChain/Agent Problems**: Check LLM API connectivity, tool registration, and agent state machine initialization
- **Performance Issues**: Monitor LLM inference times, semantic model query latencies, and agent tool execution
- **Memory Issues**: Check agent instance lifecycle and conversation context management

## SPECIALIZED AI FEATURES
- **Semantic Model Navigation**: Specialized tools for Gellish ontology exploration and understanding
- **LangGraph Agent**: React-style agent with semantic model tools for intelligent knowledge graph interaction
- **Definition Generation**: AI-powered creation of semantic concept definitions within ontological hierarchy
- **Context-Aware Reasoning**: Environment-aware AI responses using shared semantic workspace context
- **Natural Language Interface**: Bridge between user natural language and formal semantic model structures

---
*This documentation is optimized for AI development assistance. For API details, see [WebSocket Contracts](../websocket-contracts/WEBSOCKET_API_DOCS.md)*