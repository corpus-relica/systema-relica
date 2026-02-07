import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import { z } from 'zod';

/**
 * Decorator factory to validate WebSocket message payloads
 */
export function ValidateMessage<T>(schema: z.ZodSchema<T>) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      // Find the message argument (usually the second argument after client)
      const messageArg = args.find(
        (arg) => arg && typeof arg === 'object' && 'payload' in arg
      );

      if (!messageArg) {
        throw new WsException('No message found to validate');
      }

      try {
        // Validate the payload
        const validatedPayload = schema.parse(messageArg.payload);
        
        // Replace the payload with the validated version
        messageArg.payload = validatedPayload;
        
        // Call the original method
        return originalMethod.apply(this, args);
      } catch (error) {
        if (error instanceof z.ZodError) {
          throw new WsException({
            error: 'Validation failed',
            details: error.errors.map((e) => ({
              path: e.path.join('.'),
              message: e.message,
            })),
          });
        }
        throw error;
      }
    };

    return descriptor;
  };
}

/**
 * Custom parameter decorator to extract validated payload
 */
export const ValidatedPayload = createParamDecorator(
  (schema: z.ZodSchema | undefined, ctx: ExecutionContext) => {
    const client = ctx.switchToWs().getClient();
    const data = ctx.switchToWs().getData();

    if (!data || !data.payload) {
      throw new WsException('No payload found in message');
    }

    // If schema is provided, validate the payload
    if (schema) {
      try {
        return schema.parse(data.payload);
      } catch (error) {
        if (error instanceof z.ZodError) {
          throw new WsException({
            error: 'Validation failed',
            details: error.errors.map((e) => ({
              path: e.path.join('.'),
              message: e.message,
            })),
          });
        }
        throw error;
      }
    }

    return data.payload;
  }
);

/**
 * Decorator to log WebSocket method calls
 */
export function LogWebSocketCall() {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (this: any, ...args: any[]) {
      const logger = this.logger || console;
      const client = args[0]; // Socket client is usually first argument
      const message = args[1]; // Message is usually second argument
      
      const requestId = message?.id || 'unknown';
      const startTime = Date.now();

      logger.debug(
        `[${requestId}] → ${propertyKey} called by ${client?.id || 'unknown'}`
      );

      try {
        const result = await originalMethod.apply(this, args);
        const duration = Date.now() - startTime;
        
        logger.debug(
          `[${requestId}] ← ${propertyKey} completed in ${duration}ms`
        );
        
        return result;
      } catch (error) {
        const duration = Date.now() - startTime;
        
        logger.error(
          `[${requestId}] ✗ ${propertyKey} failed after ${duration}ms`,
          error instanceof Error ? error.stack : String(error)
        );
        
        throw error;
      }
    };

    return descriptor;
  };
}