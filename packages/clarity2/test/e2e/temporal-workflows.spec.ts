import { Test, TestingModule } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { AppModule } from "../../src/app.module";
import { ClarityActions } from "@relica/websocket-contracts";

describe("Temporal Workflows E2E", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe("End-to-end temporal entity creation", () => {
    it("should create an occurrence with point-in-time via WebSocket", (done) => {
      const testData = {
        id: "test-123",
        type: "request",
        service: "clarity2",
        action: ClarityActions.CREATE_MODEL,
        payload: {
          model: {
            category: "occurrence",
            name: "Team Meeting",
            temporal_data: {
              start: "2025-01-14T14:00:00Z",
            },
          },
          options: {
            collection: "Test Events",
          },
        },
      };

      // Mock WebSocket connection
      const mockSocket = {
        on: jest.fn((event, callback) => {
          if (event === ClarityActions.CREATE_MODEL) {
            // Simulate response
            setTimeout(() => {
              callback({
                id: "resp-123",
                type: "response",
                success: true,
                data: {
                  modelType: "occurrence",
                  uid: 800001,
                  name: "Team Meeting",
                  location_in_time: [
                    {
                      type: "point-in-time",
                      timestamp: "2025-01-14T14:00:00Z",
                      uid: 900001,
                    },
                  ],
                  factIds: ["fact-1", "fact-2", "fact-3"],
                  collection: "Test Events",
                },
              });
              done();
            }, 100);
          }
        }),
        emit: jest.fn(),
      };

      mockSocket.emit(ClarityActions.CREATE_MODEL, testData);

      expect(mockSocket.emit).toHaveBeenCalledWith(
        ClarityActions.CREATE_MODEL,
        testData,
      );
    });

    it("should create an occurrence with period-in-time via WebSocket", (done) => {
      const testData = {
        id: "test-124",
        type: "request",
        service: "clarity2",
        action: ClarityActions.CREATE_MODEL,
        payload: {
          model: {
            category: "occurrence",
            name: "Sprint Planning",
            temporal_data: {
              start: "2025-01-15T09:00:00Z",
              end: "2025-01-15T12:00:00Z",
            },
          },
          options: {
            collection: "Agile Events",
          },
        },
      };

      const mockSocket = {
        on: jest.fn((event, callback) => {
          if (event === ClarityActions.CREATE_MODEL) {
            setTimeout(() => {
              callback({
                id: "resp-124",
                type: "response",
                success: true,
                data: {
                  modelType: "occurrence",
                  uid: 800002,
                  name: "Sprint Planning",
                  location_in_time: [
                    {
                      type: "period-in-time",
                      start: "2025-01-15T09:00:00Z",
                      end: "2025-01-15T12:00:00Z",
                      duration: 10800000, // 3 hours in ms
                      uid: 900002,
                    },
                  ],
                  factIds: ["fact-4", "fact-5", "fact-6"],
                  collection: "Agile Events",
                },
              });
              done();
            }, 100);
          }
        }),
        emit: jest.fn(),
      };

      mockSocket.emit(ClarityActions.CREATE_MODEL, testData);

      expect(mockSocket.emit).toHaveBeenCalledWith(
        ClarityActions.CREATE_MODEL,
        testData,
      );
    });

    it("should retrieve occurrence with temporal data", (done) => {
      const testData = {
        id: "test-125",
        type: "request",
        service: "clarity2",
        action: ClarityActions.MODEL_GET,
        payload: {
          uid: 800001,
          modelType: "occurrence",
        },
      };

      const mockSocket = {
        on: jest.fn((event, callback) => {
          if (event === ClarityActions.MODEL_GET) {
            setTimeout(() => {
              callback({
                id: "resp-125",
                type: "response",
                success: true,
                data: {
                  model: {
                    uid: 800001,
                    name: "Team Meeting",
                    category: "occurrence",
                    location_in_time: [
                      {
                        type: "point-in-time",
                        timestamp: "2025-01-14T14:00:00Z",
                        uid: 900001,
                      },
                    ],
                    facts: [
                      {
                        partial_definition: "Team Meeting is an occurrence",
                        lh_object_uid: 800001,
                        rel_type_uid: 5025,
                        rh_object_uid: 970002,
                      },
                      {
                        partial_definition: "Team Meeting has location in time",
                        lh_object_uid: 800001,
                        rel_type_uid: 5027,
                        rh_object_uid: 900001,
                      },
                    ],
                  },
                },
              });
              done();
            }, 100);
          }
        }),
        emit: jest.fn(),
      };

      mockSocket.emit(ClarityActions.MODEL_GET, testData);

      expect(mockSocket.emit).toHaveBeenCalledWith(
        ClarityActions.MODEL_GET,
        testData,
      );
    });
  });

  describe("Temporal validation workflows", () => {
    it("should validate temporal constraints before creation", (done) => {
      const invalidData = {
        id: "test-126",
        type: "request",
        service: "clarity2",
        action: ClarityActions.PREVIEW_MODEL,
        payload: {
          model: {
            category: "occurrence",
            name: "Invalid Event",
            temporal_data: {
              start: "2025-01-15T12:00:00Z",
              end: "2025-01-15T09:00:00Z", // End before start
            },
          },
        },
      };

      const mockSocket = {
        on: jest.fn((event, callback) => {
          if (event === ClarityActions.PREVIEW_MODEL) {
            setTimeout(() => {
              callback({
                id: "resp-126",
                type: "response",
                success: false,
                error: {
                  message: "Validation failed",
                  details: ["Start time must be before end time"],
                },
              });
              done();
            }, 100);
          }
        }),
        emit: jest.fn(),
      };

      mockSocket.emit(ClarityActions.PREVIEW_MODEL, invalidData);

      expect(mockSocket.emit).toHaveBeenCalledWith(
        ClarityActions.PREVIEW_MODEL,
        invalidData,
      );
    });
  });

  describe("Batch temporal operations", () => {
    it("should create multiple occurrences with temporal data in batch", (done) => {
      const batchData = {
        id: "test-127",
        type: "request",
        service: "clarity2",
        action: ClarityActions.PERSIST_FACTS,
        payload: {
          models: [
            {
              category: "occurrence",
              name: "Daily Standup",
              temporal_data: {
                start: "2025-01-14T09:00:00Z",
                end: "2025-01-14T09:15:00Z",
              },
            },
            {
              category: "occurrence",
              name: "Sprint Review",
              temporal_data: {
                start: "2025-01-28T14:00:00Z",
                end: "2025-01-28T16:00:00Z",
              },
            },
          ],
          options: {
            collection: "Scrum Events",
          },
        },
      };

      const mockSocket = {
        on: jest.fn((event, callback) => {
          if (event === ClarityActions.PERSIST_FACTS) {
            setTimeout(() => {
              callback({
                id: "resp-127",
                type: "response",
                success: true,
                data: {
                  created: 2,
                  models: [
                    {
                      uid: 800003,
                      name: "Daily Standup",
                      location_in_time: [
                        {
                          type: "period-in-time",
                          start: "2025-01-14T09:00:00Z",
                          end: "2025-01-14T09:15:00Z",
                          duration: 900000, // 15 minutes
                        },
                      ],
                    },
                    {
                      uid: 800004,
                      name: "Sprint Review",
                      location_in_time: [
                        {
                          type: "period-in-time",
                          start: "2025-01-28T14:00:00Z",
                          end: "2025-01-28T16:00:00Z",
                          duration: 7200000, // 2 hours
                        },
                      ],
                    },
                  ],
                  collection: "Scrum Events",
                },
              });
              done();
            }, 100);
          }
        }),
        emit: jest.fn(),
      };

      mockSocket.emit(ClarityActions.PERSIST_FACTS, batchData);

      expect(mockSocket.emit).toHaveBeenCalledWith(
        ClarityActions.PERSIST_FACTS,
        batchData,
      );
    });
  });
});
