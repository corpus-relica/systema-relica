import * as bcrypt from "bcrypt";
import { PASSWORD_HASH_ROUNDS, UsersService } from "./users.service";

function serviceWithSavedUsers() {
  const repository = {
    create: jest.fn().mockImplementation((entity) => entity),
    save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
  };
  const service = new UsersService(
    repository as unknown as ConstructorParameters<typeof UsersService>[0],
  );
  return { repository, service };
}

describe("UsersService", () => {
  it("dummy hash has the same bcrypt cost as a created account and matches no password", async () => {
    const { service } = serviceWithSavedUsers();

    const account = await service.create({
      email: "alice@example.com",
      username: "alice",
      password: "correct horse",
      first_name: "Alice",
      last_name: "Example",
    });
    const dummyHash = await service.dummyHash;

    expect(bcrypt.getRounds(dummyHash)).toBe(PASSWORD_HASH_ROUNDS);
    expect(bcrypt.getRounds(dummyHash)).toBe(
      bcrypt.getRounds(account.password_hash),
    );
    expect(dummyHash).not.toBe(account.password_hash);
    for (const guess of ["", "password", "correct horse", dummyHash]) {
      expect(await service.verifyPassword(guess, dummyHash)).toBe(false);
    }
  });

  it("gives each Shutter process its own dummy hash", async () => {
    const first = await serviceWithSavedUsers().service.dummyHash;
    const second = await serviceWithSavedUsers().service.dummyHash;

    expect(first).not.toBe(second);
  });
});
