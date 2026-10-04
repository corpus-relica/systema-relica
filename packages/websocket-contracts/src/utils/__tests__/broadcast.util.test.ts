import { createBroadcast } from "../broadcast.util";

describe("Broadcast Utility", () => {
  let mockServer: any;

  beforeEach(() => {
    mockServer = {
      emit: jest.fn(),
    };
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("createBroadcast", () => {
    it("should emit event with data to server", () => {
      const event = "test-event";
      const data = { message: "Hello, world!", value: 42 };

      createBroadcast(mockServer, event, data);

      expect(mockServer.emit).toHaveBeenCalledTimes(1);
      expect(mockServer.emit).toHaveBeenCalledWith(event, {
        type: event,
        data,
        timestamp: expect.any(Number),
        source: "backend",
      });
    });

    it("should handle events without data", () => {
      const event = "simple-event";

      createBroadcast(mockServer, event, undefined);

      expect(mockServer.emit).toHaveBeenCalledTimes(1);
      expect(mockServer.emit).toHaveBeenCalledWith(event, {
        type: event,
        data: undefined,
        timestamp: expect.any(Number),
        source: "backend",
      });
    });

    it("should handle complex data structures", () => {
      const event = "complex-event";
      const data = {
        nested: {
          array: [1, 2, 3],
          object: { key: "value" },
        },
        timestamp: Date.now(),
        nullValue: null,
        undefinedValue: undefined,
      };

      createBroadcast(mockServer, event, data);

      expect(mockServer.emit).toHaveBeenCalledWith(event, {
        type: event,
        data,
        timestamp: expect.any(Number),
        source: "backend",
      });
    });

    it("should handle multiple broadcasts", () => {
      createBroadcast(mockServer, "event1", { data: 1 });
      createBroadcast(mockServer, "event2", { data: 2 });
      createBroadcast(mockServer, "event3", { data: 3 });

      expect(mockServer.emit).toHaveBeenCalledTimes(3);
      expect(mockServer.emit).toHaveBeenNthCalledWith(1, "event1", {
        type: "event1",
        data: { data: 1 },
        timestamp: expect.any(Number),
        source: "backend",
      });
      expect(mockServer.emit).toHaveBeenNthCalledWith(2, "event2", {
        type: "event2",
        data: { data: 2 },
        timestamp: expect.any(Number),
        source: "backend",
      });
      expect(mockServer.emit).toHaveBeenNthCalledWith(3, "event3", {
        type: "event3",
        data: { data: 3 },
        timestamp: expect.any(Number),
        source: "backend",
      });
    });

    it("should handle special characters in event names", () => {
      const specialEventNames = [
        "event.with.dots",
        "event-with-dashes",
        "event_with_underscores",
        "event:with:colons",
        "event/with/slashes",
      ];

      specialEventNames.forEach((eventName) => {
        createBroadcast(mockServer, eventName, { test: true });
      });

      expect(mockServer.emit).toHaveBeenCalledTimes(specialEventNames.length);
      specialEventNames.forEach((eventName, index) => {
        expect(mockServer.emit).toHaveBeenNthCalledWith(index + 1, eventName, {
          type: eventName,
          data: { test: true },
          timestamp: expect.any(Number),
          source: "backend",
        });
      });
    });

    it("should not modify the original data object", () => {
      const originalData = { value: "original", nested: { count: 1 } };
      const dataCopy = JSON.parse(JSON.stringify(originalData));

      createBroadcast(mockServer, "test-event", originalData);

      expect(originalData).toEqual(dataCopy);
    });

    it("should handle server being null or undefined gracefully", () => {
      // This should not throw
      expect(() => createBroadcast(null as any, "event", {})).not.toThrow();
      expect(() =>
        createBroadcast(undefined as any, "event", {}),
      ).not.toThrow();
    });
  });
});
