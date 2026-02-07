import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

/**
 * Error Transform Interceptor
 * 
 * Transforms errors into consistent response format for WebSocket messages
 */
@Injectable()
export class ErrorTransformInterceptor implements NestInterceptor {
  private readonly logger = new Logger('ErrorTransform');

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const wsContext = context.switchToWs();
    const data = wsContext.getData();
    const requestId = data?.id || 'unknown';

    return next.handle().pipe(
      catchError((error) => {
        // Log the original error
        this.logger.error(
          `Error processing request [${requestId}]: ${error.message}`,
          error.stack,
        );

        // Transform error to consistent format
        const errorResponse = {
          id: requestId,
          type: 'response',
          success: false,
          error: {
            message: this.sanitizeErrorMessage(error.message),
            code: error.code || 'INTERNAL_ERROR',
            details: this.getErrorDetails(error),
            timestamp: new Date().toISOString(),
          },
        };

        // In development, include stack trace
        if (process.env.NODE_ENV === 'development') {
          errorResponse.error['stack'] = error.stack;
        }

        // Return the error response instead of throwing
        return throwError(() => errorResponse);
      }),
    );
  }

  /**
   * Sanitize error message for client consumption
   */
  private sanitizeErrorMessage(message: string): string {
    // Remove sensitive information from error messages
    if (message.includes('database')) {
      return 'A database error occurred';
    }
    if (message.includes('connection')) {
      return 'A connection error occurred';
    }
    return message;
  }

  /**
   * Extract error details based on error type
   */
  private getErrorDetails(error: any): any {
    if (error.validationErrors) {
      return {
        type: 'validation',
        errors: error.validationErrors,
      };
    }
    
    if (error.code === 'ECONNREFUSED') {
      return {
        type: 'connection',
        service: error.service || 'unknown',
      };
    }

    if (error.response?.status) {
      return {
        type: 'http',
        status: error.response.status,
      };
    }

    return null;
  }
}