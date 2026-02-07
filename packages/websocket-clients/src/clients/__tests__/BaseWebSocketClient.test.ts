import { ConfigService } from '@nestjs/config';
import { BaseWebSocketClient } from '../BaseWebSocketClient';

// Mock socket.io-client
jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    connect: jest.fn(),
    disconnect: jest.fn(),
    emit: jest.fn(),
    on: jest.fn(),
    connected: false,
    active: false,
  })),
}));

// Test implementation of BaseWebSocketClient
class TestWebSocketClient extends BaseWebSocketClient {
  constructor(configService: ConfigService) {
    super(configService, 'test', 3000);
  }
}

describe('BaseWebSocketClient', () => {
  let client: TestWebSocketClient;
  let mockConfigService: jest.Mocked<ConfigService>;

  beforeEach(() => {
    mockConfigService = {
      get: jest.fn((key: string, defaultValue?: any) => {
        switch (key) {
          case 'TEST_HOST':
            return 'localhost';
          case 'TEST_PORT':
            return 3000;
          default:
            return defaultValue;
        }
      }),
    } as any;

    client = new TestWebSocketClient(mockConfigService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    client.disconnect();
  });

  describe('constructor', () => {
    it('should initialize with correct service name and port', () => {
      expect(client['serviceName']).toBe('test');
      expect(client['defaultPort']).toBe(3000);
    });
  });

  describe('connection utilities', () => {
    it('should report disconnected status when socket is null', () => {
      expect(client.isConnected()).toBe(false);
    });

    it('should generate unique message IDs', () => {
      const id1 = client['generateMessageId']();
      const id2 = client['generateMessageId']();
      
      expect(id1).not.toBe(id2);
      expect(id1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    });
  });

  describe('event handling', () => {
    it('should register and remove event handlers', () => {
      const handler = jest.fn();
      
      client.on('test-event', handler);
      expect(client['eventHandlers'].get('test-event')).toContain(handler);
      
      client.off('test-event', handler);
      expect(client['eventHandlers'].get('test-event')).not.toContain(handler);
    });
  });

  describe('lifecycle methods', () => {
    it('should handle disconnect on module destroy', async () => {
      jest.spyOn(client, 'disconnect').mockImplementation();
      
      await client.onModuleDestroy();
      
      expect(client.disconnect).toHaveBeenCalled();
    });
  });
});