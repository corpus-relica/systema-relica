import {
  ConflictException,
  InternalServerErrorException,
} from "@nestjs/common";
import {
  FIRST_ADMIN_TAKEN_MESSAGE,
  FirstAdminController,
} from "./first-admin.controller";
import { AccountProvisioningService } from "./account-provisioning.service";
import { UsersService } from "./users.service";
import { UserSettingsService } from "../user-settings/user-settings.service";
import {
  ArchivistSocketClient,
  ApertureSocketClient,
} from "@relica/websocket-clients";

// Setup's first admin (#1382): made through the same account service as
// any other account, and only while no account exists.

describe("FirstAdminController", () => {
  let controller: FirstAdminController;
  let usersService: jest.Mocked<Partial<UsersService>>;
  let userSettingsService: jest.Mocked<Partial<UserSettingsService>>;
  let archivistClient: jest.Mocked<Partial<ArchivistSocketClient>>;

  const COLLECTION_UID = 5001;
  const PERSON_UID = 1000007777;
  const ENV_ID = "11111111-2222-3333-4444-555555555555";

  const dto = { email: "root@example.com", username: "root", password: "pw" };

  beforeEach(() => {
    usersService = {
      count: jest.fn().mockResolvedValue(0),
      findByUsername: jest.fn().mockResolvedValue(null),
      findByEmail: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({
        id: 1,
        username: "root",
        email: "root@example.com",
        password_hash: "hash",
        is_admin: true,
      }),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    userSettingsService = {
      updateUserSettings: jest.fn().mockResolvedValue({} as any),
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
    const apertureClient = {
      isConnected: jest.fn().mockReturnValue(true),
      getEnvironment: jest.fn().mockResolvedValue({ id: ENV_ID }),
    };

    controller = new FirstAdminController(
      usersService as unknown as UsersService,
      new AccountProvisioningService(
        usersService as unknown as UsersService,
        userSettingsService as unknown as UserSettingsService,
        archivistClient as unknown as ArchivistSocketClient,
        apertureClient as unknown as ApertureSocketClient,
      ),
    );
  });

  it("makes an admin account with a person and an owned default", async () => {
    const result = await controller.create(dto);

    expect(usersService.create).toHaveBeenCalledWith({
      ...dto,
      first_name: "",
      last_name: "",
      is_admin: true,
    });
    // No first or last name in setup: the person is named after the username.
    expect(archivistClient.createIndividual).toHaveBeenCalledWith(
      990010,
      "person",
      "root",
      "person; holder of platform account root",
      COLLECTION_UID,
      {
        visibleCollections: [COLLECTION_UID],
        writableCollections: [COLLECTION_UID],
        isAdmin: false,
      },
    );
    expect(userSettingsService.updateUserSettings).toHaveBeenCalledWith(1, {
      default_collection_id: COLLECTION_UID,
      active_environment_id: ENV_ID,
      person_uid: PERSON_UID,
      owned_collection_ids: [COLLECTION_UID],
    });
    expect(result.person_uid).toBe(PERSON_UID);
    expect(result).not.toHaveProperty("password_hash");
  });

  it("refuses once any account exists, and makes nothing", async () => {
    (usersService.count as jest.Mock).mockResolvedValue(1);

    await expect(controller.create(dto)).rejects.toThrow(
      new ConflictException(FIRST_ADMIN_TAKEN_MESSAGE),
    );
    expect(usersService.create).not.toHaveBeenCalled();
    expect(archivistClient.createPersonalCollection).not.toHaveBeenCalled();
  });

  it("leaves nothing behind when a step fails, so setup can try again", async () => {
    (archivistClient.createIndividual as jest.Mock).mockRejectedValue(
      new Error("archivist down mid-flight"),
    );

    await expect(controller.create(dto)).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(archivistClient.deleteCollection).toHaveBeenCalledWith(
      COLLECTION_UID,
      {
        visibleCollections: [COLLECTION_UID],
        writableCollections: [],
        isAdmin: true,
      },
      true,
    );
    expect(usersService.delete).toHaveBeenCalledWith(1);
  });
});
