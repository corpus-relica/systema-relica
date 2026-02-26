import { Test, TestingModule } from "@nestjs/testing";
import { PointInTimePrimitive } from "../../../../../src/foundation/primitives/instancing/point-in-time.primitive";

describe("PointInTimePrimitive", () => {
  let primitive: PointInTimePrimitive;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PointInTimePrimitive],
    }).compile();

    primitive = module.get<PointInTimePrimitive>(PointInTimePrimitive);
  });

  describe("create", () => {
    it("should create a point-in-time instance", () => {
      const timestamp = "2025-01-14T10:00:00Z";
      const result = primitive.create(timestamp);

      expect(result).toBeDefined();
      expect(result.id).toBeDefined();
      expect(result.timestamp).toBe(timestamp);
      expect(result.type).toBe("point-in-time");
    });

    it("should validate temporal format", () => {
      const invalidTimestamp = "invalid-date";

      expect(() => primitive.create(invalidTimestamp)).toThrow(
        "Invalid timestamp format",
      );
    });

    it("should accept Unix timestamp", () => {
      const unixTimestamp = 1736848800000; // 2025-01-14T10:00:00Z
      const result = primitive.create(unixTimestamp);

      expect(result).toBeDefined();
      expect(result.timestamp).toBe(unixTimestamp);
    });
  });

  describe("validate", () => {
    it("should validate a valid point-in-time", () => {
      const point = {
        id: "pit-123",
        type: "point-in-time",
        timestamp: "2025-01-14T10:00:00Z",
      };

      const result = primitive.validate(point);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("should reject invalid structure", () => {
      const invalidPoint = {
        type: "point-in-time",
        // missing timestamp
      };

      const result = primitive.validate(invalidPoint);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain("Timestamp is required");
    });
  });

  describe("toFact", () => {
    it("should convert point-in-time to fact representation", () => {
      const point = {
        id: "pit-123",
        type: "point-in-time",
        timestamp: "2025-01-14T10:00:00Z",
        name: "Meeting Start",
      };

      const fact = primitive.toFact(point);

      expect(fact).toBeDefined();
      expect(fact.lh_object_uid).toBeDefined();
      expect(fact.rel_type_uid).toBe(5025); // is classified as
      expect(fact.rh_object_uid).toBe(550076); // point in time
      expect(fact.partial_definition).toContain("Meeting Start");
    });
  });
});
