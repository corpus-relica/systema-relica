/**
 * @fileoverview Server-side WebSocket Contracts - Gateway infrastructure and server utilities
 * 
 * This entry point provides server-side gateway infrastructure that should NOT be imported
 * by client-side code. It includes:
 * - BaseGateway abstract class
 * - WebSocket decorators (validation, logging)
 * - Server-side error handling
 * - Broadcasting utilities for server use
 * 
 * @example
 * ```typescript
 * // Server-side usage only
 * import { BaseGateway, ValidatedMessage } from '@relica/websocket-contracts/server';
 * 
 * @WebSocketGateway(BaseGateway.createGatewayConfig())
 * export class MyGateway extends BaseGateway {
 *   @ValidatedMessage()
 *   handleMessage(message: any) {
 *     // Server logic here
 *   }
 * }
 * ```
 */

// Gateway infrastructure (server-side only)
export * from './gateway';

// Server-side utilities
export * from './utils';