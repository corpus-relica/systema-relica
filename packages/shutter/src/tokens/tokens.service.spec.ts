import * as bcrypt from "bcrypt";
import { TokensService } from "./tokens.service";

describe("TokensService.validateToken", () => {
  it("returns the token holder's username, stamped as the author of their facts (#1102)", async () => {
    const raw = "srt_abc";
    const tokenHash = await bcrypt.hash(raw, 4);
    const repository = {
      find: jest
        .fn()
        .mockResolvedValue([
          { id: 3, userId: 7, tokenHash, user: { username: "hugo" } },
        ]),
    };
    const service = new TokensService(repository as any);

    await expect(service.validateToken(raw)).resolves.toEqual({
      valid: true,
      userId: 7,
      tokenId: 3,
      username: "hugo",
    });
  });
});
