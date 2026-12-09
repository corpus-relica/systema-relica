import { describe, it, expect, jest } from "@jest/globals";
import { ArchivistKGDelegate } from "../session/archivist-kg-delegate";
import { SemanticQueryService } from "../session/semantic-query.service";
import { kg, SCOPE } from "./session-fixtures";

describe("suggestions and the graph they read (#990, #1169)", () => {
  it('never queries with an empty scope, and never passes one on as "no filter"', async () => {
    const executeQuery = jest.fn(async () => ({ vars: [], facts: [] }));
    const delegate = new ArchivistKGDelegate({ executeQuery } as any);
    await expect(
      delegate.executeGEL(["1 > 1146 > ?1"], 1, { visibleCollections: [] }),
    ).resolves.toEqual([]);
    expect(executeQuery).not.toHaveBeenCalled();
    await delegate.executeGEL(["1 > 1146 > ?1"], 1, SCOPE);
    expect(executeQuery).toHaveBeenCalledWith(
      "1 > 1146 > ?1",
      SCOPE.visibleCollections,
    );
  });

  it("suggests the aspects the supertype and the kinds above it tell subtypes apart by", async () => {
    const executeGEL = jest.fn(
      async (patterns: string[], _match?: number, _scope?: unknown) =>
        patterns[0].startsWith("500 ")
          ? [kg("550003", "colour")]
          : patterns[0].startsWith("400 ")
            ? [kg("550003", "colour"), kg("550010", "drive")]
            : [],
    );
    const service = new SemanticQueryService(
      { executeGEL },
      { getAncestors: jest.fn(async () => ["400", "730044"]) },
    );
    const options = await service.suggest(
      "discriminating-aspects-of-supertypes",
      { supertypes: [kg("500", "bicycle")] },
      SCOPE,
    );
    expect(options.map((o) => [o.name, o.rationale])).toEqual([
      ["colour", "bicycle tells its subtypes apart by it"],
      ["drive", "a kind above the supertype tells its subtypes apart by it"],
    ]);
    expect(executeGEL.mock.calls[0][0]).toEqual(["500 > =5652 > ?1"]);
    for (const call of executeGEL.mock.calls)
      expect((call as unknown[])[2]).toBe(SCOPE);
  });

  it("suggests nothing before a supertype is picked", async () => {
    const executeGEL = jest.fn(async () => []);
    const service = new SemanticQueryService(
      { executeGEL },
      { getAncestors: jest.fn(async () => []) },
    );
    await expect(
      service.suggest("roles-of-supertypes", { supertypes: [] }, SCOPE),
    ).resolves.toEqual([]);
    expect(executeGEL).not.toHaveBeenCalled();
  });
});
