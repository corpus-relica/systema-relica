/**
 * Standard error codes for WebSocket communication
 */
export enum ErrorCode {
  // Client errors (4xx equivalent)
  BAD_REQUEST = 'BAD_REQUEST',
  UNAUTHORIZED = 'UNAUTHORIZED',
  FORBIDDEN = 'FORBIDDEN',
  NOT_FOUND = 'NOT_FOUND',
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  TIMEOUT = 'TIMEOUT',
  
  // Server errors (5xx equivalent)
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',
  DATABASE_ERROR = 'DATABASE_ERROR',
  EXTERNAL_SERVICE_ERROR = 'EXTERNAL_SERVICE_ERROR',
  
  // WebSocket specific
  CONNECTION_ERROR = 'CONNECTION_ERROR',
  MESSAGE_TOO_LARGE = 'MESSAGE_TOO_LARGE',
  INVALID_MESSAGE_FORMAT = 'INVALID_MESSAGE_FORMAT',
  RATE_LIMIT_EXCEEDED = 'RATE_LIMIT_EXCEEDED',
}

/**
 * Error metadata for categorization
 */
export interface ErrorMetadata {
  code: ErrorCode;
  retryable: boolean;
  statusCode?: number;
  details?: any;
}

/**
 * Standard WebSocket error class
 */
export class WebSocketError extends Error {
  public readonly code: ErrorCode;
  public readonly retryable: boolean;
  public readonly statusCode?: number;
  public readonly details?: any;

  constructor(
    message: string,
    metadata: Partial<ErrorMetadata> = {}
  ) {
    super(message);
    this.name = 'WebSocketError';
    this.code = metadata.code || ErrorCode.INTERNAL_ERROR;
    this.retryable = metadata.retryable ?? false;
    this.statusCode = metadata.statusCode;
    this.details = metadata.details;
  }

  toJSON() {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      retryable: this.retryable,
      statusCode: this.statusCode,
      details: this.details,
    };
  }
}

/**
 * Factory functions for common errors
 */
export class WebSocketErrors {
  static badRequest(message: string, details?: any): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.BAD_REQUEST,
      retryable: false,
      statusCode: 400,
      details,
    });
  }

  static unauthorized(message = 'Unauthorized'): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.UNAUTHORIZED,
      retryable: false,
      statusCode: 401,
    });
  }

  static forbidden(message = 'Forbidden'): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.FORBIDDEN,
      retryable: false,
      statusCode: 403,
    });
  }

  static notFound(message: string): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.NOT_FOUND,
      retryable: false,
      statusCode: 404,
    });
  }

  static validation(message: string, details?: any): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.VALIDATION_ERROR,
      retryable: false,
      statusCode: 422,
      details,
    });
  }

  static timeout(message = 'Request timeout'): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.TIMEOUT,
      retryable: true,
      statusCode: 408,
    });
  }

  static internal(message = 'Internal server error', details?: any): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.INTERNAL_ERROR,
      retryable: true,
      statusCode: 500,
      details,
    });
  }

  static serviceUnavailable(message = 'Service unavailable'): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.SERVICE_UNAVAILABLE,
      retryable: true,
      statusCode: 503,
    });
  }

  static database(message: string, details?: any): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.DATABASE_ERROR,
      retryable: true,
      statusCode: 500,
      details,
    });
  }

  static external(service: string, message?: string): WebSocketError {
    return new WebSocketError(
      message || `External service error: ${service}`,
      {
        code: ErrorCode.EXTERNAL_SERVICE_ERROR,
        retryable: true,
        statusCode: 502,
        details: { service },
      }
    );
  }

  static connection(message = 'Connection error'): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.CONNECTION_ERROR,
      retryable: true,
    });
  }

  static messageTooLarge(maxSize?: number): WebSocketError {
    return new WebSocketError(
      maxSize
        ? `Message too large. Maximum size: ${maxSize} bytes`
        : 'Message too large',
      {
        code: ErrorCode.MESSAGE_TOO_LARGE,
        retryable: false,
        statusCode: 413,
        details: { maxSize },
      }
    );
  }

  static invalidFormat(message = 'Invalid message format', details?: any): WebSocketError {
    return new WebSocketError(message, {
      code: ErrorCode.INVALID_MESSAGE_FORMAT,
      retryable: false,
      statusCode: 400,
      details,
    });
  }

  static rateLimit(retryAfter?: number): WebSocketError {
    return new WebSocketError('Rate limit exceeded', {
      code: ErrorCode.RATE_LIMIT_EXCEEDED,
      retryable: true,
      statusCode: 429,
      details: { retryAfter },
    });
  }
}

/**
 * Error handler that converts various error types to WebSocketError
 */
export function normalizeError(error: unknown): WebSocketError {
  if (error instanceof WebSocketError) {
    return error;
  }

  if (error instanceof Error) {
    // Check for specific error patterns
    if (error.message.includes('validation')) {
      return WebSocketErrors.validation(error.message);
    }
    if (error.message.includes('not found')) {
      return WebSocketErrors.notFound(error.message);
    }
    if (error.message.includes('timeout')) {
      return WebSocketErrors.timeout(error.message);
    }

    // Default to internal error
    return WebSocketErrors.internal(error.message);
  }

  // Handle non-Error objects
  const message = typeof error === 'string' ? error : 'Unknown error';
  return WebSocketErrors.internal(message, { originalError: error });
}