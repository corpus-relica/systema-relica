import { Test, TestingModule } from "@nestjs/testing";
import { PeriodInTimePrimitive } from "../../../../../src/foundation/primitives/instancing/period-in-time.primitive";

describe("PeriodInTimePrimitive", () => {
  let primitive: PeriodInTimePrimitive;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PeriodInTimePrimitive],
    }).compile();

    primitive = module.get<PeriodInTimePrimitive>(PeriodInTimePrimitive);
  });

  describe("create", () => {
    it("should create a period-in-time instance", () => {
      const start = "2025-01-14T10:00:00Z";
      const end = "2025-01-14T11:00:00Z";
      const result = primitive.create(start, end);

      expect(result).toBeDefined();
      expect(result.id).toBeDefined();
      expect(result.start).toBe(start);
      expect(result.end).toBe(end);
      expect(result.type).toBe("period-in-time");
    });

    it("should validate start is before end", () => {
      const start = "2025-01-14T11:00:00Z";
      const end = "2025-01-14T10:00:00Z";

      expect(() => primitive.create(start, end)).toThrow(
        "Start time must be before end time",
      );
    });

    it("should calculate duration", () => {
      const start = "2025-01-14T10:00:00Z";
      const end = "2025-01-14T11:30:00Z";
      const result = primitive.create(start, end);

      expect(result.duration).toBe(5400000); // 90 minutes in milliseconds
    });
  });

  describe("validate", () => {
    it("should validate a valid period-in-time", () => {
      const period = {
        id: "period-123",
        type: "period-in-time",
        start: "2025-01-14T10:00:00Z",
        end: "2025-01-14T11:00:00Z",
      };

      const result = primitive.validate(period);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("should reject invalid period structure", () => {
      const invalidPeriod = {
        type: "period-in-time",
        start: "2025-01-14T10:00:00Z",
        // missing end
      };

      const result = primitive.validate(invalidPeriod);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain("End time is required");
    });

    it("should reject invalid temporal ordering", () => {
      const invalidPeriod = {
        type: "period-in-time",
        start: "2025-01-14T11:00:00Z",
        end: "2025-01-14T10:00:00Z",
      };

      const result = primitive.validate(invalidPeriod);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain("Start time must be before end time");
    });
  });

  describe("toFact", () => {
    it("should convert period-in-time to fact representation", () => {
      const period = {
        id: "period-123",
        type: "period-in-time",
        start: "2025-01-14T10:00:00Z",
        end: "2025-01-14T11:00:00Z",
        name: "Meeting Duration",
      };

      const fact = primitive.toFact(period);

      expect(fact).toBeDefined();
      expect(fact.lh_object_uid).toBeDefined();
      expect(fact.rel_type_uid).toBe(5025); // is classified as
      expect(fact.rh_object_uid).toBe(550077); // period in time
      expect(fact.partial_definition).toContain("Meeting Duration");
    });
  });

  describe("contains", () => {
    it("should check if period contains a point in time", () => {
      const period = {
        start: "2025-01-14T10:00:00Z",
        end: "2025-01-14T11:00:00Z",
      };

      expect(primitive.contains(period, "2025-01-14T10:30:00Z")).toBe(true);
      expect(primitive.contains(period, "2025-01-14T09:30:00Z")).toBe(false);
      expect(primitive.contains(period, "2025-01-14T11:30:00Z")).toBe(false);
    });
  });

  describe("overlaps", () => {
    it("should check if two periods overlap", () => {
      const period1 = {
        start: "2025-01-14T10:00:00Z",
        end: "2025-01-14T11:00:00Z",
      };

      const period2 = {
        start: "2025-01-14T10:30:00Z",
        end: "2025-01-14T11:30:00Z",
      };

      const period3 = {
        start: "2025-01-14T11:30:00Z",
        end: "2025-01-14T12:30:00Z",
      };

      expect(primitive.overlaps(period1, period2)).toBe(true);
      expect(primitive.overlaps(period1, period3)).toBe(false);
    });
  });
});
