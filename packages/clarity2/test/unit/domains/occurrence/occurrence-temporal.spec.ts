import { Test, TestingModule } from "@nestjs/testing";
import { OccurrenceWriter } from "../../../../src/domains/occurrence/definition/occurrence.writer";
import { ArchivistService } from "../../../../src/foundation/core/archivist/archivist.service";
import { PointInTimeWriter } from "../../../../src/foundation/primitives/instancing/point-in-time/point-in-time.writer";
import { PeriodInTimeWriter } from "../../../../src/foundation/primitives/instancing/period-in-time/period-in-time.writer";

describe("Occurrence with Temporal Primitives", () => {
  let occurrenceWriter: OccurrenceWriter;
  let archivistService: jest.Mocked<ArchivistService>;
  let pointInTimePrimitive: jest.Mocked<PointInTimeWriter>;
  let periodInTimePrimitive: jest.Mocked<PeriodInTimeWriter>;

  beforeEach(async () => {
    const mockArchivistService = {
      createFact: jest.fn(),
      createFactBatch: jest.fn(),
    };

    const mockPointInTime = {
      create: jest.fn(),
      validate: jest.fn(),
      toFact: jest.fn(),
    };

    const mockPeriodInTime = {
      create: jest.fn(),
      validate: jest.fn(),
      toFact: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OccurrenceWriterService,
        {
          provide: ArchivistService,
          useValue: mockArchivistService,
        },
        {
          provide: PointInTimePrimitive,
          useValue: mockPointInTime,
        },
        {
          provide: PeriodInTimePrimitive,
          useValue: mockPeriodInTime,
        },
      ],
    }).compile();

    occurrenceWriter = module.get<OccurrenceWriterService>(
      OccurrenceWriterService,
    );
    archivistService = module.get(ArchivistService);
    pointInTimePrimitive = module.get(PointInTimePrimitive);
    periodInTimePrimitive = module.get(PeriodInTimePrimitive);
  });

  describe("create occurrence with temporal references", () => {
    it("should create occurrence with point-in-time start", async () => {
      const occurrenceData = {
        name: "Project Kickoff Meeting",
        temporal_data: {
          start: "2025-01-14T10:00:00Z",
        },
      };

      const mockPointInTime = {
        id: "pit-123",
        type: "point-in-time",
        timestamp: "2025-01-14T10:00:00Z",
      };

      const mockPointFact = {
        lh_object_uid: 900001,
        rel_type_uid: 5025,
        rh_object_uid: 550076,
        partial_definition: "Point in time at 2025-01-14T10:00:00Z",
      };

      pointInTimePrimitive.create.mockReturnValue(mockPointInTime);
      pointInTimePrimitive.toFact.mockReturnValue(mockPointFact);

      const mockOccurrenceFact = {
        lh_object_uid: 800001,
        rel_type_uid: 5025,
        rh_object_uid: 970002, // occurrence
        partial_definition: "Project Kickoff Meeting is an occurrence",
      };

      const mockTemporalRelationFact = {
        lh_object_uid: 800001,
        rel_type_uid: 5027, // has location in time
        rh_object_uid: 900001,
        partial_definition: "Project Kickoff Meeting has location in time",
      };

      archivistService.createFactBatch.mockResolvedValue([
        mockOccurrenceFact,
        mockPointFact,
        mockTemporalRelationFact,
      ]);

      const result = await occurrenceWriter.create(occurrenceData);

      expect(pointInTimePrimitive.create).toHaveBeenCalledWith(
        "2025-01-14T10:00:00Z",
      );
      expect(pointInTimePrimitive.toFact).toHaveBeenCalledWith(mockPointInTime);
      expect(archivistService.createFactBatch).toHaveBeenCalled();

      expect(result).toBeDefined();
      expect(result.uid).toBe(800001);
      expect(result.name).toBe("Project Kickoff Meeting");
      expect(result.location_in_time).toHaveLength(1);
      expect(result.location_in_time[0].type).toBe("point-in-time");
    });

    it("should create occurrence with period-in-time duration", async () => {
      const occurrenceData = {
        name: "Sprint 1",
        temporal_data: {
          start: "2025-01-14T00:00:00Z",
          end: "2025-01-28T00:00:00Z",
        },
      };

      const mockPeriodInTime = {
        id: "period-123",
        type: "period-in-time",
        start: "2025-01-14T00:00:00Z",
        end: "2025-01-28T00:00:00Z",
        duration: 1209600000, // 14 days in ms
      };

      const mockPeriodFact = {
        lh_object_uid: 900002,
        rel_type_uid: 5025,
        rh_object_uid: 550077, // period in time
        partial_definition: "Period from 2025-01-14 to 2025-01-28",
      };

      periodInTimePrimitive.create.mockReturnValue(mockPeriodInTime);
      periodInTimePrimitive.toFact.mockReturnValue(mockPeriodFact);

      const mockOccurrenceFact = {
        lh_object_uid: 800002,
        rel_type_uid: 5025,
        rh_object_uid: 970002,
        partial_definition: "Sprint 1 is an occurrence",
      };

      const mockTemporalRelationFact = {
        lh_object_uid: 800002,
        rel_type_uid: 5027,
        rh_object_uid: 900002,
        partial_definition: "Sprint 1 has location in time",
      };

      archivistService.createFactBatch.mockResolvedValue([
        mockOccurrenceFact,
        mockPeriodFact,
        mockTemporalRelationFact,
      ]);

      const result = await occurrenceWriter.create(occurrenceData);

      expect(periodInTimePrimitive.create).toHaveBeenCalledWith(
        "2025-01-14T00:00:00Z",
        "2025-01-28T00:00:00Z",
      );
      expect(periodInTimePrimitive.toFact).toHaveBeenCalledWith(
        mockPeriodInTime,
      );
      expect(archivistService.createFactBatch).toHaveBeenCalled();

      expect(result).toBeDefined();
      expect(result.uid).toBe(800002);
      expect(result.name).toBe("Sprint 1");
      expect(result.location_in_time).toHaveLength(1);
      expect(result.location_in_time[0].type).toBe("period-in-time");
      expect(result.location_in_time[0].duration).toBe(1209600000);
    });

    it("should create occurrence with multiple temporal references", async () => {
      const occurrenceData = {
        name: "Conference",
        temporal_data: {
          registration_opens: "2025-01-01T00:00:00Z",
          event_start: "2025-02-15T09:00:00Z",
          event_end: "2025-02-17T17:00:00Z",
        },
      };

      const mockRegistrationPoint = {
        id: "pit-reg",
        type: "point-in-time",
        timestamp: "2025-01-01T00:00:00Z",
      };

      const mockEventPeriod = {
        id: "period-event",
        type: "period-in-time",
        start: "2025-02-15T09:00:00Z",
        end: "2025-02-17T17:00:00Z",
      };

      pointInTimePrimitive.create.mockReturnValue(mockRegistrationPoint);
      periodInTimePrimitive.create.mockReturnValue(mockEventPeriod);

      const result = await occurrenceWriter.create(occurrenceData);

      expect(pointInTimePrimitive.create).toHaveBeenCalledWith(
        "2025-01-01T00:00:00Z",
      );
      expect(periodInTimePrimitive.create).toHaveBeenCalledWith(
        "2025-02-15T09:00:00Z",
        "2025-02-17T17:00:00Z",
      );

      // Verify both temporal primitives were created and linked
      expect(result.location_in_time).toHaveLength(2);
    });
  });

  describe("validate temporal data", () => {
    it("should validate temporal data before creating occurrence", async () => {
      const invalidOccurrenceData = {
        name: "Invalid Event",
        temporal_data: {
          start: "2025-01-14T11:00:00Z",
          end: "2025-01-14T10:00:00Z", // End before start
        },
      };

      periodInTimePrimitive.create.mockImplementation(() => {
        throw new Error("Start time must be before end time");
      });

      await expect(
        occurrenceWriter.create(invalidOccurrenceData),
      ).rejects.toThrow("Start time must be before end time");
    });

    it("should handle missing temporal data gracefully", async () => {
      const occurrenceData = {
        name: "Timeless Event",
        // No temporal_data
      };

      const mockOccurrenceFact = {
        lh_object_uid: 800003,
        rel_type_uid: 5025,
        rh_object_uid: 970002,
        partial_definition: "Timeless Event is an occurrence",
      };

      archivistService.createFact.mockResolvedValue(mockOccurrenceFact);

      const result = await occurrenceWriter.create(occurrenceData);

      expect(result).toBeDefined();
      expect(result.uid).toBe(800003);
      expect(result.location_in_time).toBeUndefined();
      expect(pointInTimePrimitive.create).not.toHaveBeenCalled();
      expect(periodInTimePrimitive.create).not.toHaveBeenCalled();
    });
  });
});
