import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';
import { Reflector } from '@nestjs/core';
import { LOG_EXECUTION_KEY } from '../decorators/websocket.decorators';

/**
 * Logging Interceptor for WebSocket Gateway
 * 
 * Logs request/response for WebSocket messages when enabled via decorator
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('WebSocketGateway');

  constructor(private reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    // Check if logging is enabled for this handler
    const logEnabled = this.reflector.get<boolean>(
      LOG_EXECUTION_KEY,
      context.getHandler(),
    );

    if (!logEnabled) {
      return next.handle();
    }

    const wsContext = context.switchToWs();
    const client = wsContext.getClient();
    const data = wsContext.getData();
    const handler = context.getHandler().name;
    const className = context.getClass().name;
    
    const now = Date.now();
    const requestId = data?.id || 'unknown';
    
    // Log incoming request
    this.logger.log(
      `→ [${requestId}] ${className}.${handler} - Client: ${client.id}`,
    );
    
    if (process.env.NODE_ENV === 'development') {
      this.logger.debug(`Request payload: ${JSON.stringify(data)}`);
    }

    return next.handle().pipe(
      tap((response) => {
        const duration = Date.now() - now;
        
        // Log successful response
        this.logger.log(
          `← [${requestId}] ${className}.${handler} - Duration: ${duration}ms - Success: ${response?.success !== false}`,
        );
        
        if (process.env.NODE_ENV === 'development' && response) {
          this.logger.debug(`Response: ${JSON.stringify(response).substring(0, 200)}...`);
        }
      }),
      catchError((error) => {
        const duration = Date.now() - now;
        
        // Log error response
        this.logger.error(
          `✗ [${requestId}] ${className}.${handler} - Duration: ${duration}ms - Error: ${error.message}`,
          error.stack,
        );
        
        throw error;
      }),
    );
  }
}