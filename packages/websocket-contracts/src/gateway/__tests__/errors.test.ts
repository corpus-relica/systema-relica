import { 
  ErrorCode, 
  WebSocketError, 
  WebSocketErrors, 
  normalizeError 
} from '../errors';
import { WsException } from '@nestjs/websockets';

describe('WebSocket Error System', () => {
  describe('ErrorCode', () => {
    it('should have all client error codes (4xx)', () => {
      expect(ErrorCode.BAD_REQUEST).toBe('BAD_REQUEST');
      expect(ErrorCode.UNAUTHORIZED).toBe('UNAUTHORIZED');
      expect(ErrorCode.FORBIDDEN).toBe('FORBIDDEN');
      expect(ErrorCode.NOT_FOUND).toBe('NOT_FOUND');
      expect(ErrorCode.VALIDATION_ERROR).toBe('VALIDATION_ERROR');
      expect(ErrorCode.TIMEOUT).toBe('TIMEOUT');
      expect(ErrorCode.RATE_LIMIT_EXCEEDED).toBe('RATE_LIMIT_EXCEEDED');
    });

    it('should have all server error codes (5xx)', () => {
      expect(ErrorCode.INTERNAL_ERROR).toBe('INTERNAL_ERROR');
      expect(ErrorCode.SERVICE_UNAVAILABLE).toBe('SERVICE_UNAVAILABLE');
      expect(ErrorCode.DATABASE_ERROR).toBe('DATABASE_ERROR');
      expect(ErrorCode.EXTERNAL_SERVICE_ERROR).toBe('EXTERNAL_SERVICE_ERROR');
    });

    it('should have WebSocket specific error codes', () => {
      expect(ErrorCode.CONNECTION_ERROR).toBe('CONNECTION_ERROR');
      expect(ErrorCode.MESSAGE_TOO_LARGE).toBe('MESSAGE_TOO_LARGE');
      expect(ErrorCode.INVALID_MESSAGE_FORMAT).toBe('INVALID_MESSAGE_FORMAT');
    });
  });

  describe('WebSocketError', () => {
    it('should create error with minimal metadata', () => {
      const error = new WebSocketError('Test error');
      
      expect(error.message).toBe('Test error');
      expect(error.code).toBe(ErrorCode.INTERNAL_ERROR); // Default
      expect(error.retryable).toBe(false); // Default
      expect(error.statusCode).toBeUndefined();
      expect(error.details).toBeUndefined();
    });

    it('should create error with specific code', () => {
      const error = new WebSocketError('Test error', {
        code: ErrorCode.BAD_REQUEST
      });
      
      expect(error.message).toBe('Test error');
      expect(error.code).toBe(ErrorCode.BAD_REQUEST);
      expect(error.retryable).toBe(false);
    });

    it('should create error with all fields', () => {
      const details = { field: 'email', reason: 'invalid format' };
      const error = new WebSocketError('Validation failed', {
        code: ErrorCode.VALIDATION_ERROR,
        retryable: true,
        statusCode: 422,
        details
      });
      
      expect(error.message).toBe('Validation failed');
      expect(error.code).toBe(ErrorCode.VALIDATION_ERROR);
      expect(error.retryable).toBe(true);
      expect(error.statusCode).toBe(422);
      expect(error.details).toEqual(details);
    });

    it('should serialize to JSON correctly', () => {
      const error = new WebSocketError('Server error', {
        code: ErrorCode.INTERNAL_ERROR,
        retryable: true,
        statusCode: 500,
        details: { requestId: '123' }
      });
      
      const json = error.toJSON();
      
      expect(json).toEqual({
        name: 'WebSocketError',
        message: 'Server error',
        code: 'INTERNAL_ERROR',
        retryable: true,
        statusCode: 500,
        details: { requestId: '123' },
      });
    });

    it('should extend Error class', () => {
      const error = new WebSocketError('Test');
      
      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(WebSocketError);
      expect(error.name).toBe('WebSocketError');
    });

    it('should have correct stack trace', () => {
      const error = new WebSocketError('Stack test');
      
      expect(error.stack).toBeDefined();
      expect(error.stack).toContain('WebSocketError: Stack test');
    });
  });

  describe('WebSocketErrors Factory', () => {
    describe('Client Errors (4xx)', () => {
      it('should create bad request error', () => {
        const error = WebSocketErrors.badRequest('Invalid input');
        
        expect(error.message).toBe('Invalid input');
        expect(error.code).toBe(ErrorCode.BAD_REQUEST);
        expect(error.statusCode).toBe(400);
        expect(error.retryable).toBe(false);
      });

      it('should create bad request error with details', () => {
        const details = { field: 'age', value: -5 };
        const error = WebSocketErrors.badRequest('Invalid age', details);
        
        expect(error.details).toEqual(details);
      });

      it('should create unauthorized error', () => {
        const error = WebSocketErrors.unauthorized('Invalid token');
        
        expect(error.message).toBe('Invalid token');
        expect(error.code).toBe(ErrorCode.UNAUTHORIZED);
        expect(error.statusCode).toBe(401);
        expect(error.retryable).toBe(false);
      });

      it('should create forbidden error', () => {
        const error = WebSocketErrors.forbidden('Access denied');
        
        expect(error.message).toBe('Access denied');
        expect(error.code).toBe(ErrorCode.FORBIDDEN);
        expect(error.statusCode).toBe(403);
      });

      it('should create not found error', () => {
        const error = WebSocketErrors.notFound('User not found');
        
        expect(error.message).toBe('User not found');
        expect(error.code).toBe(ErrorCode.NOT_FOUND);
        expect(error.statusCode).toBe(404);
      });



      it('should create validation error', () => {
        const details = { errors: [{ field: 'email', message: 'Invalid email' }] };
        const error = WebSocketErrors.validation('Validation failed', details);
        
        expect(error.message).toBe('Validation failed');
        expect(error.code).toBe(ErrorCode.VALIDATION_ERROR);
        expect(error.statusCode).toBe(422);
        expect(error.details).toEqual(details);
      });

      it('should create rate limit error', () => {
        const error = WebSocketErrors.rateLimit(60);
        
        expect(error.message).toBe('Rate limit exceeded');
        expect(error.code).toBe(ErrorCode.RATE_LIMIT_EXCEEDED);
        expect(error.statusCode).toBe(429);
        expect(error.retryable).toBe(true);
        expect(error.details).toEqual({ retryAfter: 60 });
      });
    });

    describe('Server Errors (5xx)', () => {
      it('should create internal error', () => {
        const error = WebSocketErrors.internal('Database connection failed');
        
        expect(error.message).toBe('Database connection failed');
        expect(error.code).toBe(ErrorCode.INTERNAL_ERROR);
        expect(error.statusCode).toBe(500);
        expect(error.retryable).toBe(true);
      });


      it('should create service unavailable error', () => {
        const error = WebSocketErrors.serviceUnavailable('Service is down');
        
        expect(error.message).toBe('Service is down');
        expect(error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
        expect(error.statusCode).toBe(503);
        expect(error.retryable).toBe(true);
      });

      it('should create timeout error', () => {
        const error = WebSocketErrors.timeout('Request timed out');
        
        expect(error.message).toBe('Request timed out');
        expect(error.code).toBe(ErrorCode.TIMEOUT);
        expect(error.statusCode).toBe(408);
        expect(error.retryable).toBe(true);
      });
    });

    describe('WebSocket Specific Errors', () => {
      it('should create connection error', () => {
        const error = WebSocketErrors.connection('Failed to establish connection');
        
        expect(error.message).toBe('Failed to establish connection');
        expect(error.code).toBe(ErrorCode.CONNECTION_ERROR);
        expect(error.statusCode).toBeUndefined();
        expect(error.retryable).toBe(true);
      });

      it('should create message too large error', () => {
        const error = WebSocketErrors.messageTooLarge(1024);
        
        expect(error.message).toBe('Message too large. Maximum size: 1024 bytes');
        expect(error.code).toBe(ErrorCode.MESSAGE_TOO_LARGE);
        expect(error.statusCode).toBe(413);
        expect(error.details).toEqual({ maxSize: 1024 });
      });

      it('should create invalid message format error', () => {
        const error = WebSocketErrors.invalidFormat('Expected JSON');
        
        expect(error.message).toBe('Expected JSON');
        expect(error.code).toBe(ErrorCode.INVALID_MESSAGE_FORMAT);
        expect(error.statusCode).toBe(400);
      });
    });
  });

  describe('normalizeError', () => {
    it('should return WebSocketError as-is', () => {
      const wsError = new WebSocketError('Test', { code: ErrorCode.BAD_REQUEST });
      const normalized = normalizeError(wsError);
      
      expect(normalized).toBe(wsError);
    });

    it('should convert Error with validation message', () => {
      const error = new Error('Field validation failed');
      const normalized = normalizeError(error);
      
      expect(normalized).toBeInstanceOf(WebSocketError);
      expect(normalized.message).toBe('Field validation failed');
      expect(normalized.code).toBe(ErrorCode.VALIDATION_ERROR);
    });

    it('should convert Error with not found message', () => {
      const error = new Error('User not found');
      const normalized = normalizeError(error);
      
      expect(normalized).toBeInstanceOf(WebSocketError);
      expect(normalized.message).toBe('User not found');
      expect(normalized.code).toBe(ErrorCode.NOT_FOUND);
    });

    it('should convert Error with timeout message', () => {
      const error = new Error('Request timeout');
      const normalized = normalizeError(error);
      
      expect(normalized).toBeInstanceOf(WebSocketError);
      expect(normalized.message).toBe('Request timeout');
      expect(normalized.code).toBe(ErrorCode.TIMEOUT);
    });

    it('should convert generic Error to internal error', () => {
      const error = new Error('Something went wrong');
      const normalized = normalizeError(error);
      
      expect(normalized).toBeInstanceOf(WebSocketError);
      expect(normalized.message).toBe('Something went wrong');
      expect(normalized.code).toBe(ErrorCode.INTERNAL_ERROR);
      expect(normalized.retryable).toBe(true);
    });

    it('should handle string errors', () => {
      const normalized = normalizeError('String error');
      
      expect(normalized).toBeInstanceOf(WebSocketError);
      expect(normalized.message).toBe('String error');
      expect(normalized.code).toBe(ErrorCode.INTERNAL_ERROR);
    });

    it('should handle null/undefined errors', () => {
      const normalizedNull = normalizeError(null);
      const normalizedUndefined = normalizeError(undefined);
      
      expect(normalizedNull.message).toBe('Unknown error');
      expect(normalizedUndefined.message).toBe('Unknown error');
      expect(normalizedNull.code).toBe(ErrorCode.INTERNAL_ERROR);
      expect(normalizedUndefined.code).toBe(ErrorCode.INTERNAL_ERROR);
    });

    it('should handle objects as errors', () => {
      const objError = { error: 'Something went wrong', type: 'validation' };
      const normalized = normalizeError(objError);
      
      expect(normalized.message).toBe('Unknown error');
      expect(normalized.code).toBe(ErrorCode.INTERNAL_ERROR);
      expect(normalized.details).toEqual({ originalError: objError });
    });
  });
});