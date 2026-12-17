import {
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import { DELETE_DENIED_MESSAGE } from "@relica/websocket-contracts";
import { UsersController } from "./users.controller";
import { CreateUserDto } from "./create-user.dto";
import { AccountProvisioningService } from "./account-provisioning.service";
import { UsersService } from "./users.service";
import { UserSettingsService } from "../user-settings/user-settings.service";
import {
  ArchivistSocketClient,
  ApertureSocketClient,
} from "@relica/websocket-clients";

// First unit spec for the provisioning flow (#1019). Focus: the person-mint
// step, its rollback inheritance, and the delete-path collection cascade
// that physically removes the person's facts (grilling Q6).

describe("UsersController", () => {
  let controller: UsersController;
  let usersService: jest.Mocked<Partial<UsersService>>;
  let userSettingsService: jest.Mocked<Partial<UserSettingsService>>;
  let archivistClient: jest.Mocked<Partial<ArchivistSocketClient>>;
  let apertureClient: jest.Mocked<Partial<ApertureSocketClient>>;

  const COLLECTION_UID = "5001";
  // #1061: teardown describes itself as an admin that sees only this collection
  const teardownScope = {
    visibleCollections: [COLLECTION_UID],
    writableCollections: [],
    isAdmin: true,
  };
  const PERSON_UID = "1000007777";
  const ENV_ID = "11111111-2222-3333-4444-555555555555";

  const dto: CreateUserDto = {
    email: "ada@example.com",
    username: "ada",
    password: "pw",
    first_name: "Ada",
    last_name: "Lovelace",
  };

  const createdUser = {
    id: 42,
    username: "ada",
    email: "ada@example.com",
    password_hash: "hash",
    is_admin: false,
  };

  beforeEach(() => {
    usersService = {
      findByUsername: jest.fn().mockResolvedValue(null),
      findByEmail: jest.fn().mockResolvedValue(null),
      findById: jest.fn(),
      create: jest.fn().mockResolvedValue(createdUser),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    userSettingsService = {
      updateUserSettings: jest.fn().mockResolvedValue({} as any),
      getUserSettings: jest.fn(),
    };
    archivistClient = {
      isConnected: jest.fn().mockReturnValue(true),
      createPersonalCollection: jest
        .fn()
        .mockResolvedValue({ uid: COLLECTION_UID }),
      createIndividual: jest
        .fn()
        .mockResolvedValue({ lh_object_uid: PERSON_UID }),
      deleteCollection: jest.fn().mockResolvedValue({ success: true }),
    };
    apertureClient = {
      isConnected: jest.fn().mockReturnValue(true),
      getEnvironment: jest.fn().mockResolvedValue({ id: ENV_ID }),
    };

    // create goes through the one account service (#1382), built here
    // with the same stubs so these tests cover what it does.
    controller = new UsersController(
      usersService as unknown as UsersService,
      userSettingsService as unknown as UserSettingsService,
      archivistClient as unknown as ArchivistSocketClient,
      new AccountProvisioningService(
        usersService as unknown as UsersService,
        userSettingsService as unknown as UserSettingsService,
        archivistClient as unknown as ArchivistSocketClient,
        apertureClient as unknown as ApertureSocketClient,
      ),
    );
  });

  describe("create — person mint step (#1019)", () => {
    it("mints a person individual into the fresh personal collection", async () => {
      await controller.create(dto);

      // The mint describes itself as the new account writing into its own
      // collection, so Archivist's create rule allows it (#1102).
      expect(archivistClient.createIndividual).toHaveBeenCalledWith(
        "990010",
        "person",
        "Ada Lovelace",
        "person; holder of platform account ada",
        COLLECTION_UID,
        {
          visibleCollections: [COLLECTION_UID],
          writableCollections: [COLLECTION_UID],
          isAdmin: false,
        },
      );
    });

    it("stores person_uid in user settings and returns it", async () => {
      const result = await controller.create(dto);

      expect(userSettingsService.updateUserSettings).toHaveBeenCalledWith(42, {
        default_collection_id: COLLECTION_UID,
        active_environment_id: ENV_ID,
        person_uid: PERSON_UID,
        owned_collection_ids: [COLLECTION_UID],
      });
      expect(result.person_uid).toBe(PERSON_UID);
      expect(result).not.toHaveProperty("password_hash");
    });

    it("falls back to username when first/last name are blank", async () => {
      await controller.create({ ...dto, first_name: "", last_name: "" });

      const [, , name] = (archivistClient.createIndividual as jest.Mock).mock
        .calls[0];
      expect(name).toBe("ada");
    });

    it("rolls back collection and user when the mint returns no UID", async () => {
      (archivistClient.createIndividual as jest.Mock).mockResolvedValue({});

      await expect(controller.create(dto)).rejects.toThrow(
        InternalServerErrorException,
      );

      // Rollback cascade: delete_facts removes the person's classification
      // fact along with the collection — no person-specific cleanup exists.
      expect(archivistClient.deleteCollection).toHaveBeenCalledWith(
        COLLECTION_UID,
        teardownScope,
      );
      expect(usersService.delete).toHaveBeenCalledWith(42);
    });

    it("rolls back when the mint call itself rejects", async () => {
      (archivistClient.createIndividual as jest.Mock).mockRejectedValue(
        new Error("archivist down mid-flight"),
      );

      await expect(controller.create(dto)).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(archivistClient.deleteCollection).toHaveBeenCalledWith(
        COLLECTION_UID,
        teardownScope,
      );
      expect(usersService.delete).toHaveBeenCalledWith(42);
    });
  });

  describe("delete — physical teardown via collection cascade (grilling Q6)", () => {
    const req = { user: { userId: 1 } };

    it("deletes the personal collection with delete_facts, removing the person's facts", async () => {
      (usersService.findById as jest.Mock).mockResolvedValue(createdUser);
      (userSettingsService.getUserSettings as jest.Mock).mockResolvedValue({
        default_collection_id: COLLECTION_UID,
        person_uid: PERSON_UID,
      });

      const result = await controller.delete(req, "42");

      // The person entity exists only as facts in the personal collection
      // (MVP write model) — this cascade IS its physical deletion.
      expect(archivistClient.deleteCollection).toHaveBeenCalledWith(
        COLLECTION_UID,
        teardownScope,
      );
      expect(usersService.delete).toHaveBeenCalledWith(42);
      expect(result.deleted_collection_id).toBe(COLLECTION_UID);
    });

    it("deletes every collection the user owns, the default last (#1288)", async () => {
      (usersService.findById as jest.Mock).mockResolvedValue(createdUser);
      (userSettingsService.getUserSettings as jest.Mock).mockResolvedValue({
        default_collection_id: COLLECTION_UID,
        owned_collection_ids: [COLLECTION_UID, "7001", "7002"],
      });

      const result = await controller.delete(req, "42");

      const deleted = (
        archivistClient.deleteCollection as jest.Mock
      ).mock.calls.map(([uid]) => uid);
      expect(deleted).toEqual(["7001", "7002", COLLECTION_UID]);
      expect(result.deleted_collection_ids).toEqual([
        "7001",
        "7002",
        COLLECTION_UID,
      ]);
      expect(usersService.delete).toHaveBeenCalledWith(42);
    });

    it("still deletes a user with no collection (no cascade attempted)", async () => {
      (usersService.findById as jest.Mock).mockResolvedValue(createdUser);
      (userSettingsService.getUserSettings as jest.Mock).mockResolvedValue(
        null,
      );

      await controller.delete(req, "42");

      expect(archivistClient.deleteCollection).not.toHaveBeenCalled();
      expect(usersService.delete).toHaveBeenCalledWith(42);
    });

    it("continues when the collection is already gone (Archivist rejects with not found)", async () => {
      (usersService.findById as jest.Mock).mockResolvedValue(createdUser);
      (userSettingsService.getUserSettings as jest.Mock).mockResolvedValue({
        default_collection_id: COLLECTION_UID,
      });
      (archivistClient.deleteCollection as jest.Mock).mockRejectedValue(
        new Error(`Collection not found for UID ${COLLECTION_UID}`),
      );

      const result = await controller.delete(req, "42");

      expect(usersService.delete).toHaveBeenCalledWith(42);
      expect(result.deleted_collection_id).toBe(COLLECTION_UID);
    });

    it("keeps the user when the collection delete fails otherwise", async () => {
      (usersService.findById as jest.Mock).mockResolvedValue(createdUser);
      (userSettingsService.getUserSettings as jest.Mock).mockResolvedValue({
        default_collection_id: COLLECTION_UID,
      });
      (archivistClient.deleteCollection as jest.Mock).mockRejectedValue(
        new Error("connection reset"),
      );

      await expect(controller.delete(req, "42")).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(usersService.delete).not.toHaveBeenCalled();
    });

    // #1073: a teardown that would orphan others' things is refused.
    it("answers 409 with the reason when Archivist refuses a collection, keeping the user", async () => {
      (usersService.findById as jest.Mock).mockResolvedValue(createdUser);
      (userSettingsService.getUserSettings as jest.Mock).mockResolvedValue({
        default_collection_id: COLLECTION_UID,
        owned_collection_ids: [COLLECTION_UID, "7001"],
      });
      (archivistClient.deleteCollection as jest.Mock)
        .mockResolvedValueOnce({ success: true })
        .mockRejectedValueOnce(new Error(DELETE_DENIED_MESSAGE));

      const refusal = controller.delete(req, "42");

      await expect(refusal).rejects.toThrow(ConflictException);
      await expect(refusal).rejects.toThrow(
        `The user's collection ${COLLECTION_UID} can't be deleted, so the user was not deleted: facts or kinds in other collections depend on it. Move or delete them first. Already deleted: collection 7001.`,
      );
      expect(usersService.delete).not.toHaveBeenCalled();
    });

    it("404s on unknown user", async () => {
      (usersService.findById as jest.Mock).mockResolvedValue(null);

      await expect(controller.delete(req, "99")).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
