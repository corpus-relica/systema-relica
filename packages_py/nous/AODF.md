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
  - NOUSActions.CHAT_CLEAR_HISTORY -> (handler not implemented)
- **REST Endpoints**: `GET /health` only (#988). Everything else is Socket.IO.
- **Dependencies**: **Portal, and nothing else** (ADR-026, #988). LangChain/LangGraph for the agent.
- **Dependents**: Portal (AI interface), Frontend applications (chat/reasoning interface)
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

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: main.py:main() (Python service bootstrap)
- **Key Controllers**: Socket.IO event handlers only
- **Key Services**:
  - NOUSSocketIOServer: src/server/socketio_server.py:NOUSSocketIOServer
  - PortalSessionManager / PortalSession: src/transport/portal_session.py
  - PortalRestClient: src/transport/portal_rest.py
  - Tool registry (13 read-only tools): src/tools/read_tools.py
  - EnvironmentTracker + EnvironmentDiff: src/environment/
  - DefinitionGenerator: src/services/definition_generator.py
  - Health: src/server/health.py
  - **Agent** (#989): src/agent/
    - `agent.py` — the LangGraph loop. `astream(stream_mode="updates")`, NOT
      `ainvoke`: per-step progress is impossible otherwise. Final answer comes
      from `AIMessage.text`, never `.content` (on Anthropic that is a list of
      block dicts). `interrupt_before` is threaded but unused — the seam for
      human-approved writes, which need a checkpointer that is already here.
    - `model.py` — `NOUS_AGENT_MODEL` (default `anthropic:claude-sonnet-5`).
      Temperature is UNSET by default: current Anthropic models reject it with
      HTTP 400. LangSmith is off unless `NOUS_LANGSMITH_TRACING` is set, and
      the off case is written explicitly because traces carry conversation
      content off the machine.
    - `prompt.py` — brief semantic grounding, heavy operational doctrine. The
      UID rule leads and carries its reason.
    - `grounding.py` — corpus-specific values read from the live graph on the
      FIRST CREDENTIALED TURN and cached (ADR-026 leaves nothing to read with
      at boot). Degrades to constants on failure.
    - `context.py` — the always-on ~50-token environment header.
    - `tool_bridge.py` — registry -> LangChain, bound PER TURN because the
      context carries the caller's credential.
    - `progress.py` — steps -> `ChatProgressEventSchema`. `summary` is a
      rendering, never a dump.
- **WebSocket Handlers**: 
  - process-chat-input -> src/server/socketio_server.py:handle_process_chat_input_direct (line 224)
  - generate-response -> src/server/socketio_server.py:handle_generate_response_direct (line 251)
  - ping -> src/server/socketio_server.py:handle_ping_direct (line 214)
  - conjure-definition -> src/server/socketio_server.py:handle_conjure_definition_direct (line 262)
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

### REST API
- **Endpoints**: None (WebSocket-only Socket.IO service)

## ENVIRONMENT & DEPLOYMENT
- **Port**: 3006 (configurable via NOUS_PORT)
- **Environment Variables**:
  - `NOUS_PORT`: Service port (default: 3006)
  - `PORTAL_URL`: the only service NOUS addresses (default: http://localhost:2204)
  - `OPENAI_API_KEY`: used by the definition generator
  - `GROQ_API_KEY` / `ANTHROPIC_API_KEY`: LLM provider keys (agent, #989)
  - `SMOKE_USERNAME` / `SMOKE_PASSWORD`: credentials for the live smoke tests
- **Conda env**: `nous-systema-relica` (note the order — several docs have had
  this backwards)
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