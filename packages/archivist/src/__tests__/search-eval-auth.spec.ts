/**
 * #23: the search eval's account. On dev it is benson (user 36, collection
 * 1000006985); a fresh install names its own through the environment.
 */
import { evalAccount } from "../../search-eval/adapters/auth";

const KEYS = ["SEARCH_EVAL_USER_ID", "SEARCH_EVAL_COLLECTION"] as const;

function bensonWith(
  env: Partial<Record<(typeof KEYS)[number], string>>,
): ReturnType<typeof evalAccount> {
  const saved = KEYS.map((k) => [k, process.env[k]] as const);
  try {
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, env);
    return evalAccount();
  } finally {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

describe("search eval account", () => {
  it("the eval account defaults to dev's benson", () => {
    const benson = bensonWith({});
    expect(benson.userId).toBe(36);
    expect(benson.defaultCollectionId).toBe("1000006985");
    expect(benson.username).toBe("benson");
  });

  it("the eval account comes from the environment when it is set", () => {
    const benson = bensonWith({
      SEARCH_EVAL_USER_ID: "3",
      SEARCH_EVAL_COLLECTION: "1000000012",
    });
    expect(benson.userId).toBe(3);
    expect(benson.defaultCollectionId).toBe("1000000012");
  });

  it("refuses a user id or a collection that isn't one", () => {
    expect(() => bensonWith({ SEARCH_EVAL_USER_ID: "benson" })).toThrow(
      /SEARCH_EVAL_USER_ID/,
    );
    expect(() => bensonWith({ SEARCH_EVAL_COLLECTION: "0" })).toThrow(
      /SEARCH_EVAL_COLLECTION/,
    );
  });
});
