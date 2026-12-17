import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { UserSettingsService } from "./user-settings.service";
import { UserSettingsController } from "./user-settings.controller";
import { CollectionOwnersController } from "./collection-owners.controller";
import { IS_PUBLIC_KEY } from "../auth/auth.decorator";
import { InternalServiceGuard } from "../auth/internal-service.guard";

// Owned collections (#1288): the record, the one-owner rule, and the
// default-collection guard that closes "make anyone's collection your default".

function fakeRepository(rows: any[]) {
  return {
    findOne: jest.fn(
      async ({ where: { user_id } }) =>
        rows.find((r) => r.user_id === user_id) ?? null,
    ),
    save: jest.fn(async (row) => row),
    create: jest.fn((row) => row),
    query: jest.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes("SELECT user_id")) {
        const [uid, userId] = params;
        return rows
          .filter(
            (r) =>
              r.user_id !== userId &&
              (r.owned_collection_ids ?? []).includes(uid),
          )
          .map((r) => ({ user_id: r.user_id }));
      }
      return [[], 0];
    }),
  };
}

describe("owned collections (#1288)", () => {
  let rows: any[];
  let service: UserSettingsService;

  beforeEach(() => {
    rows = [
      {
        user_id: 36,
        default_collection_id: "100",
        owned_collection_ids: ["100"],
      },
      {
        user_id: 26,
        default_collection_id: "200",
        owned_collection_ids: ["200", "201"],
      },
    ];
    service = new UserSettingsService(fakeRepository(rows) as any);
  });

  it("records a new owned collection once", async () => {
    expect(await service.addOwnedCollection(36, "300")).toEqual(["100", "300"]);
    expect(await service.addOwnedCollection(36, "300")).toEqual(["100", "300"]);
    expect(await service.ownsCollection(36, "300")).toBe(true);
  });

  it("refuses a collection someone else owns", async () => {
    await expect(service.addOwnedCollection(36, "201")).rejects.toThrow(
      ConflictException,
    );
  });

  it("forgets a collection after it is deleted", async () => {
    expect(await service.removeOwnedCollection(26, "201")).toEqual(["200"]);
  });

  describe("the default collection", () => {
    let controller: UserSettingsController;
    const req = { user: { userId: 36 } };

    beforeEach(() => {
      controller = new UserSettingsController(service);
    });

    it("can be set to a collection you own", async () => {
      await service.addOwnedCollection(36, "300");
      const result = await controller.updateUserSettings(req, {
        default_collection_id: "300",
      });
      expect(result.settings.default_collection_id).toBe("300");
    });

    it("refuses a default collection given as a number, a # number or anything else that isn't a collection UID (#29)", async () => {
      await service.addOwnedCollection(36, "300");
      for (const bad of [300, "#300", "0300", "three hundred", ""]) {
        await expect(
          controller.updateUserSettings(req, {
            default_collection_id: bad as any,
          }),
        ).rejects.toThrow(BadRequestException);
      }
      expect(rows[0].default_collection_id).toBe("100");
    });

    it("can't be set to someone else's collection", async () => {
      await expect(
        controller.updateUserSettings(req, { default_collection_id: "200" }),
      ).rejects.toThrow(ForbiddenException);
      expect(rows[0].default_collection_id).toBe("100");
    });

    it("is reported with the owned collections, which the PUT never takes", async () => {
      await controller.updateUserSettings(req, {
        owned_collection_ids: ["200"],
      } as any);
      const got = await controller.getUserSettings(req);
      expect(got.owned_collection_ids).toEqual(["100"]);
    });
  });

  describe("the internal ownership routes (#29: a collection UID is text)", () => {
    let owners: CollectionOwnersController;

    beforeEach(() => {
      owners = new CollectionOwnersController(service);
    });

    it("record and forget a collection given as text", async () => {
      expect(await owners.add({ user_id: 36, collection_uid: "300" })).toEqual({
        user_id: 36,
        owned_collection_ids: ["100", "300"],
      });
      expect(await owners.remove("36", "300")).toEqual({
        user_id: 36,
        owned_collection_ids: ["100"],
      });
      expect(await owners.owned("26")).toEqual({
        user_id: 26,
        owned_collection_ids: ["200", "201"],
      });
    });

    it("refuse a collection UID sent as a number, and write nothing", async () => {
      await expect(
        owners.add({ user_id: 36, collection_uid: 300 as any }),
      ).rejects.toThrow(BadRequestException);
      await expect(owners.remove("36", "#5")).rejects.toThrow(
        BadRequestException,
      );
      expect(rows[0].owned_collection_ids).toEqual(["100"]);
    });
  });

  it("keeps the ownership routes internal: no login token, loopback only", () => {
    // Shutter's global AuthGuard wants a login token on every route; Portal
    // calls these with none, so the class is public to it and guarded by
    // the loopback check instead (as mint-scoped-token is).
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, CollectionOwnersController)).toBe(
      true,
    );
    expect(
      Reflect.getMetadata("__guards__", CollectionOwnersController),
    ).toContain(InternalServiceGuard);
  });
});
