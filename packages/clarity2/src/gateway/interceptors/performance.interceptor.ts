import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Reflector } from '@nestjs/core';

/**
 * Performance Monitoring Interceptor
 * 
 * Tracks execution time and memory usage for WebSocket handlers
 */
@Injectable()
export class PerformanceInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Performance');
  private readonly slowThreshold = 1000; // 1 second

  constructor(private reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const monitorEnabled = this.reflector.get<boolean>(
      'monitor_performance',
      context.getHandler(),
    );

    if (!monitorEnabled) {
      return next.handle();
    }

    const handler = context.getHandler().name;
    const className = context.getClass().name;
    const startTime = Date.now();
    const startMemory = process.memoryUsage();

    return next.handle().pipe(
      tap(() => {
        const duration = Date.now() - startTime;
        const endMemory = process.memoryUsage();
        const memoryDelta = {
          heapUsed: endMemory.heapUsed - startMemory.heapUsed,
          external: endMemory.external - startMemory.external,
        };

        // Log performance metrics
        const metrics = {
          handler: `${className}.${handler}`,
          duration,
          memory: memoryDelta,
        };

        if (duration > this.slowThreshold) {
          this.logger.warn(
            `Slow operation detected: ${className}.${handler} took ${duration}ms`,
          );
        }

        // In production, these metrics could be sent to monitoring service
        if (process.env.NODE_ENV === 'development') {
          this.logger.debug(`Performance: ${JSON.stringify(metrics)}`);
        }
      }),
    );
  }
}