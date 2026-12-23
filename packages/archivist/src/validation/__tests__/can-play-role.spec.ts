import { Uid } from "@relica/types";
import { ValidationService } from "../validation.service";

const DRIVER_ROLE = "4001";
const PERSON = "990010";
const CAR = "670024";
const TRINITY = "1000000001";

function makeService(storedKind: Uid) {
  const reads = {
    getEntityType: jest.fn(async () => "individual"),
    _getClassificationFactInternal: jest.fn(async () => [
      { rh_object_uid: storedKind },
    ]),
    _getPossibleRolePlayersInternal: jest.fn(async () => [
      { lh_object_uid: PERSON, lh_object_name: "person" },
    ]),
    _getSpecializationHierarchyInternal: jest.fn(async () => ({ facts: [] })),
  };
  return { service: new ValidationService(reads as any, reads as any), reads };
}

describe("canPlayRoleP", () => {
  it("a new thing can play any role", async () => {
    const { service, reads } = makeService(CAR);

    for (const newThing of ["1", "99"]) {
      expect(await service.canPlayRoleP(newThing, DRIVER_ROLE)).toBe(true);
    }
    for (const read of Object.values(reads)) {
      expect(read).not.toHaveBeenCalled();
    }
    expect(await service.canPlayRoleP(TRINITY, DRIVER_ROLE)).toBe(false);
  });

  it("a thing is judged by the kind it is given, not its own", async () => {
    for (const [stored, given, plays] of [
      [CAR, PERSON, true],
      [PERSON, CAR, false],
    ] as const) {
      const { service, reads } = makeService(stored);
      const asKind = new Map<Uid, Uid>([[TRINITY, given]]);

      expect(await service.canPlayRoleP(TRINITY, DRIVER_ROLE, asKind)).toBe(
        plays,
      );
      expect(reads._getClassificationFactInternal).not.toHaveBeenCalled();
      expect(await service.canPlayRoleP(TRINITY, DRIVER_ROLE)).toBe(!plays);
    }
  });
});
