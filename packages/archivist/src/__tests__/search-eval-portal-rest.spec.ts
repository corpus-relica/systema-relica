import { AdapterError, Fetch } from "../../search-eval/adapters/adapter";
import { bensonToken } from "../../search-eval/adapters/auth";
import {
  portalRestAdapter,
  rowsToHits,
} from "../../search-eval/adapters/portal-rest";
import { Uid } from "@relica/types";

/** #960: the portal-rest adapter and benson's sign-in (search-eval/adapters). */
const answer = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 300, status, json: async () => body });

const row = (
  lh: Uid,
  lhName: string,
  rel: Uid,
  rh: Uid = "1",
  rhName = "x",
) => ({
  lh_object_uid: lh,
  lh_object_name: lhName,
  rel_type_uid: rel,
  rh_object_uid: rh,
  rh_object_name: rhName,
});

describe("search eval portal-rest adapter", () => {
  it("turns fact rows into one hit per entity, in order", () => {
    const hits = rowsToHits([
      row("670189", "automobile", "1146", "670024", "car"),
      row("670024", "car", "1146", "670122", "vehicle"),
      row("670189", "automobile", "1981", "670189", "automobile"),
      row("670024", "motorcar", "1981", "670024", "car"),
    ]);
    expect(hits).toEqual([
      {
        uid: "670189",
        name: "automobile",
        matchedName: "automobile",
        matchedVia: "1146",
        rank: 1,
      },
      {
        uid: "670024",
        name: "car",
        matchedName: "car",
        matchedVia: "1146",
        rank: 2,
      },
    ]);
  });

  it("names a synonym hit by the entity's own name", () => {
    const [hit] = rowsToHits([
      row("790262", "locality", "1981", "790262", "place"),
    ]);
    expect(hit).toMatchObject({ name: "place", matchedName: "locality" });
  });

  it("names an abbreviation or symbol hit by its own name (#959)", () => {
    const [abbreviation, symbol] = rowsToHits([
      row("192077", "RSW", "1982", "192077", "raw sea water"),
      {
        ...row("570200", "megaohm", "5523", "570200", "Mohm"),
        rel_type_name: "is symbolised by",
      },
    ]);
    expect(abbreviation).toMatchObject({
      name: "raw sea water",
      matchedName: "RSW",
    });
    expect(symbol).toMatchObject({ name: "megaohm", matchedName: "Mohm" });
  });

  it("sends the query, the window and the filter, signed in", async () => {
    const calls: { url: string; auth?: string }[] = [];
    const fetchFn: Fetch = (url, init) => {
      calls.push({ url, auth: init?.headers?.authorization });
      return answer(200, { facts: [], totalCount: 0 });
    };
    const adapter = portalRestAdapter(fetchFn, "T0KEN", "http://portal");
    await adapter.search({
      query: "heat exch",
      filter: { type: "constraint", uid: "730044", withoutValues: true },
      limit: 100,
    });
    await adapter.search({ query: "green", valuesOf: "550003", limit: 100 });
    const first = new URL(calls[0].url);
    expect(first.pathname).toBe("/generalSearch/text");
    expect(first.searchParams.get("searchTerm")).toBe("heat exch");
    expect(first.searchParams.get("pageSize")).toBe("100");
    expect(JSON.parse(first.searchParams.get("filter"))).toEqual({
      type: "constraint",
      uid: "730044",
      withoutValues: true,
    });
    expect(calls[0].auth).toBe("Bearer T0KEN");
    expect(
      JSON.parse(new URL(calls[1].url).searchParams.get("filter")),
    ).toEqual({ type: "constraint", uid: "550003" });
  });

  it("treats Portal's HTTP 200 success:false as an error, not an empty answer", async () => {
    const adapter = portalRestAdapter(
      () => answer(200, { success: false, error: "Archivist down" }),
      "t",
    );
    await expect(adapter.search({ query: "car", limit: 10 })).rejects.toThrow(
      new AdapterError("Portal: Archivist down"),
    );
  });

  it("treats a non-200 or a missing facts list as an error", async () => {
    await expect(
      portalRestAdapter(() => answer(401, {}), "t").search({
        query: "car",
        limit: 10,
      }),
    ).rejects.toThrow(/HTTP 401/);
    await expect(
      portalRestAdapter(() => answer(200, {}), "t").search({
        query: "car",
        limit: 10,
      }),
    ).rejects.toThrow(/without a facts list/);
  });

  it("keeps the token out of error messages", async () => {
    const adapter = portalRestAdapter(
      () => Promise.reject(new Error("ECONNREFUSED")),
      "SECRET-TOKEN",
    );
    const error = await adapter
      .search({ query: "car", limit: 10 })
      .catch((e) => e);
    expect(error).toBeInstanceOf(AdapterError);
    expect(String(error.message)).not.toContain("SECRET-TOKEN");
  });
});

describe("search eval benson's sign-in", () => {
  const saved = process.env.SEARCH_EVAL_TOKEN;
  afterEach(() => {
    if (saved === undefined) delete process.env.SEARCH_EVAL_TOKEN;
    else process.env.SEARCH_EVAL_TOKEN = saved;
  });

  it("mints a non-admin token for benson on Shutter", async () => {
    delete process.env.SEARCH_EVAL_TOKEN;
    let sent: Record<string, unknown>;
    const token = await bensonToken((url, init) => {
      expect(url).toBe("http://shutter/auth/mint-scoped-token");
      sent = JSON.parse(init.body);
      return answer(200, { access_token: "minted" });
    }, "http://shutter");
    expect(token).toBe("minted");
    expect(sent).toMatchObject({
      userId: 36,
      admin: false,
      defaultCollectionId: "1000006985",
    });
  });

  it("uses SEARCH_EVAL_TOKEN when set", async () => {
    process.env.SEARCH_EVAL_TOKEN = "given";
    expect(await bensonToken(() => Promise.reject(new Error("no")))).toBe(
      "given",
    );
  });

  it("reports a refused mint without guessing", async () => {
    delete process.env.SEARCH_EVAL_TOKEN;
    await expect(
      bensonToken(() => answer(403, {}), "http://s"),
    ).rejects.toThrow(/HTTP 403/);
  });
});
