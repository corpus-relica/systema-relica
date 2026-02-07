# SERVICE: [SERVICE-NAME] - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: [service-name] 
- **Package Path**: packages/[service-name]/
- **Namespace**: @relica/[service-name]
- **Primary Role**: [clear one-line description]
- **Mental Model**: [how to think about this service in system - e.g., "The Librarian", "The Gatekeeper"]

## INTEGRATION POINTS
- **WebSocket Actions**: 
  - [Action]: [file:line where implemented]
  - [Action]: [file:line where implemented]
- **REST Endpoints**: [if applicable, with file references]
- **Dependencies**: [services this depends on]
- **Dependents**: [services that depend on this]
- **Data Stores**: [PostgreSQL/Neo4j/Redis usage with connection details]

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: src/main.ts:bootstrap()
- **Key Controllers**: 
  - [ControllerName]: src/[module]/[controller].ts:[line]
- **Key Services**: 
  - [ServiceName]: src/[module]/[service].ts:[line]
- **WebSocket Handlers**: 
  - [Action] -> src/[module]/[handler].ts:[line]
- **Database Models**: [if applicable, with file references]
- **Types/Interfaces**: 
  - [KeyType]: src/types/[type].ts:[line]

## DEVELOPMENT PATTERNS
- **Common Operations**: 
  - [Operation]: [code example with file reference]
- **State Management**: [how state is handled - stateless/stateful, persistence patterns]
- **Error Handling**: [patterns used - try/catch, error responses, logging]
- **Testing Approach**: [how to test this service - unit tests, integration tests]
- **Debugging Tips**: 
  - [Common Issue]: [Solution with code/config reference]

## API SURFACE
### WebSocket API
- **Port**: [port number]
- **Actions**: See [websocket-contracts documentation](../websocket-contracts/README.md#[service]-actions)
- **Message Patterns**: [reference to websocket-contracts specific patterns]

### REST API (if applicable)
- **Endpoints**: [list with HTTP methods and paths]
- **Authentication**: [requirements and patterns]

## ENVIRONMENT & DEPLOYMENT
- **Port**: [port number]
- **Environment Variables**: 
  - `[VAR_NAME]`: [description and default value]
- **Database Requirements**: [connections needed]
- **Service Dependencies**: [must be running for this to work]
- **Docker Configuration**: [specific docker/compose notes]

## AI DEVELOPMENT CONTEXT
- **When to Modify**: [scenarios requiring changes to this service]
- **Related Files**: [files outside service that often need updates together]
- **Contract Integration**: [how this integrates with websocket-contracts]
- **Architecture Notes**: [important architectural decisions and patterns]
- **Common Tasks**: 
  - [Task]: [approach and files to modify]

## TROUBLESHOOTING
- **Service Won't Start**: [common causes and solutions]
- **Database Connection Issues**: [troubleshooting steps]
- **WebSocket Problems**: [debugging websocket connections]
- **Performance Issues**: [monitoring and optimization tips]

---
*This documentation is optimized for AI development assistance. For API details, see [WebSocket Contracts](../websocket-contracts/WEBSOCKET_API_DOCS.md)*