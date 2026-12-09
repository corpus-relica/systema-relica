import { limited, memoised, type ResolveReads } from "../reads";
import { Uid } from "@relica/types";

// #1310: a resolve batch's reads, at most a few at once.
describe("limited reads", () => {
  it("runs at most `limit` reads at once and all of them in the end", async () => {
    let running = 0;
    let most = 0;
    const factsOf = async (uid: Uid) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return [{ fact_uid: uid } as never];
    };
    const reads = limited({ factsOf } as unknown as ResolveReads, 3);
    const got = await Promise.all(
      Array.from({ length: 20 }, (_, i) => reads.factsOf(String(i))),
    );
    expect(most).toBe(3);
    expect(got.map((r) => (r[0] as { fact_uid: Uid }).fact_uid)).toEqual(
      Array.from({ length: 20 }, (_, i) => String(i)),
    );
  });

  it("frees the slot when a read fails", async () => {
    const factsOf = async (uid: Uid) => {
      if (uid === "0") throw new Error("no");
      return [];
    };
    const reads = limited({ factsOf } as unknown as ResolveReads, 1);
    await expect(reads.factsOf("0")).rejects.toThrow("no");
    await expect(reads.factsOf("1")).resolves.toEqual([]);
  });

  it("takes no slot for a read the memo already holds", async () => {
    let calls = 0;
    const factsOf = async () => {
      calls++;
      return [];
    };
    const reads = memoised(limited({ factsOf } as unknown as ResolveReads, 1));
    await Promise.all([
      reads.factsOf("7"),
      reads.factsOf("7"),
      reads.factsOf("7"),
    ]);
    expect(calls).toBe(1);
  });
});
