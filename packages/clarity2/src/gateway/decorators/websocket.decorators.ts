import { createParamDecorator, ExecutionContext, applyDecorators, SetMetadata, UseInterceptors } from '@nestjs/common';
import { Socket } from 'socket.io';
import { Type } from '@nestjs/common';

/**
 * Custom WebSocket Decorators for Clarity2
 */

/**
 * Extract and validate message from WebSocket context
 * @example
 * ```typescript
 * @SubscribeMessage('model:get')
 * async getModel(@ValidatedMessage() message: ModelGetMessage) {
 *   // message is validated and typed
 * }
 * ```
 */
export const ValidatedMessage = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const client = ctx.switchToWs().getClient<Socket>();
    const payload = ctx.switchToWs().getData();
    
    // Basic validation
    if (!payload) {
      throw new Error('No message payload received');
    }
    
    if (!payload.id) {
      console.warn('Message missing ID field');
    }
    
    return payload;
  },
);

/**
 * Extract client socket from WebSocket context
 * @example
 * ```typescript
 * @SubscribeMessage('model:get')
 * async getModel(@ClientSocket() client: Socket) {
 *   // client socket instance
 * }
 * ```
 */
export const ClientSocket = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    return ctx.switchToWs().getClient<Socket>();
  },
);

/**
 * Metadata key for logging
 */
export const LOG_EXECUTION_KEY = 'log_execution';

/**
 * Decorator to enable execution logging for a handler
 * @param enabled Whether to enable logging (default: true)
 * @example
 * ```typescript
 * @LogExecution()
 * @SubscribeMessage('model:get')
 * async getModel(client: Socket, message: any) {
 *   // Method execution will be logged
 * }
 * ```
 */
export function LogExecution(enabled = true) {
  return SetMetadata(LOG_EXECUTION_KEY, enabled);
}

/**
 * Metadata key for authentication requirement
 */
export const REQUIRE_AUTH_KEY = 'require_auth';

/**
 * Decorator to require authentication for a handler (stub for future use)
 * @param roles Optional roles required for access
 * @example
 * ```typescript
 * @RequireAuth(['admin', 'user'])
 * @SubscribeMessage('model:create')
 * async createModel(client: Socket, message: any) {
 *   // Only authenticated users with specified roles can access
 * }
 * ```
 */
export function RequireAuth(roles?: string[]) {
  return SetMetadata(REQUIRE_AUTH_KEY, { required: true, roles });
}

/**
 * Decorator to validate message against a schema
 * @param schema Validation schema (future: Zod or class-validator)
 * @example
 * ```typescript
 * @ValidateMessage(ModelGetSchema)
 * @SubscribeMessage('model:get')
 * async getModel(client: Socket, message: any) {
 *   // Message is validated against schema before handler execution
 * }
 * ```
 */
export function ValidateMessage(schema?: any) {
  return SetMetadata('validate_message', schema);
}

/**
 * Combined decorator for common WebSocket handler patterns
 * @param options Configuration options
 * @example
 * ```typescript
 * @WebSocketHandler({ 
 *   log: true, 
 *   validate: ModelGetSchema,
 *   requireAuth: true 
 * })
 * @SubscribeMessage('model:get')
 * async getModel(client: Socket, message: any) {
 *   // Handler with logging, validation, and auth
 * }
 * ```
 */
export function WebSocketHandler(options?: {
  log?: boolean;
  validate?: any;
  requireAuth?: boolean | string[];
}) {
  const decorators = [];
  
  if (options?.log) {
    decorators.push(LogExecution(true));
  }
  
  if (options?.validate) {
    decorators.push(ValidateMessage(options.validate));
  }
  
  if (options?.requireAuth) {
    const roles = Array.isArray(options.requireAuth) ? options.requireAuth : undefined;
    decorators.push(RequireAuth(roles));
  }
  
  return applyDecorators(...decorators);
}

/**
 * Decorator to add performance monitoring to a handler
 * @example
 * ```typescript
 * @MonitorPerformance()
 * @SubscribeMessage('model:get')
 * async getModel(client: Socket, message: any) {
 *   // Performance metrics will be collected
 * }
 * ```
 */
export function MonitorPerformance() {
  return SetMetadata('monitor_performance', true);
}

/**
 * Decorator to enable caching for read operations
 * @param ttl Time to live in seconds
 * @example
 * ```typescript
 * @CacheResult(60) // Cache for 60 seconds
 * @SubscribeMessage('model:get')
 * async getModel(client: Socket, message: any) {
 *   // Result will be cached
 * }
 * ```
 */
export function CacheResult(ttl?: number) {
  return SetMetadata('cache_result', { enabled: true, ttl: ttl || 60 });
}

/**
 * Decorator to enable retry logic for handlers
 * @param attempts Maximum number of retry attempts
 * @param delay Delay between attempts in milliseconds
 * @example
 * ```typescript
 * @RetryOnError(3, 1000) // Retry 3 times with 1 second delay
 * @SubscribeMessage('model:create')
 * async createModel(client: Socket, message: any) {
 *   // Will retry on failure
 * }
 * ```
 */
export function RetryOnError(attempts = 3, delay = 1000) {
  return SetMetadata('retry_on_error', { attempts, delay });
}