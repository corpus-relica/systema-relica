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
- **REST Endpoints**: WebSocket-only service (Socket.IO Python server)
- **Dependencies**: Archivist (semantic data), Aperture (environment context), LangChain/LangGraph (AI framework)
- **Dependents**: Portal (AI interface), Frontend applications (chat/reasoning interface)
- **Data Stores**: 
  - No direct persistence (stateless reasoning)
  - Access semantic data via Archivist WebSocket client
  - Uses in-memory conversation context

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: src/main.py:main() (Python service bootstrap)
- **Key Controllers**: Socket.IO event handlers only
- **Key Services**: 
  - NOUSSocketIOServer: src/server/socketio_server.py:NOUSSocketIOServer (line 17)
  - NOUSAgent: src/agent/nous_agent.py:NOUSAgent (line 225)
  - SemanticModel: src/models/semantic_model.py
  - Agent Tools: src/agent/tools.py:create_agent_tools (line 246)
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
- **State Management**: Stateless per-request with conversation context in NOUSAgent instances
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
  - `GROQ_API_KEY`: LLM provider API key
  - LangChain configuration for model selection
  - Service discovery configuration for Archivist/Aperture clients
- **Database Requirements**: None (accesses data via service WebSocket clients)
- **Service Dependencies**: Archivist (semantic data), Aperture (environment context)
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