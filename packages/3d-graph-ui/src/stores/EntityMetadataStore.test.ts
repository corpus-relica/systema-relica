import type { Uid } from "@relica/types";
import { autorun } from "mobx";
import EntityMetadataStore from "./EntityMetadataStore";
import type { EntityMetadata } from "../types";

const data = (
  uid: Uid,
  category: EntityMetadata["category"] = "physical-object",
): EntityMetadata => ({ uid, nature: "individual", category });
const deferred = () => {
  let resolve!: (value: EntityMetadata[]) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<EntityMetadata[]>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

it("coalesces endpoints, chunks at 500 and caps concurrent batches at two", async () => {
  const requests = [deferred(), deferred(), deferred()];
  const resolve = jest.fn(
    (_: Uid[]) => requests[resolve.mock.calls.length - 1].promise,
  );
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1", "1", "2"]);
  store.syncDisplayed(Array.from({ length: 1201 }, (_, i) => String(i + 1)));
  await flush();
  expect(resolve.mock.calls.map(([uids]) => uids.length)).toEqual([500, 500]);
  store.syncDisplayed(Array.from({ length: 1201 }, (_, i) => String(i + 1)));
  await flush();
  expect(resolve).toHaveBeenCalledTimes(2);
  requests[0].resolve(resolve.mock.calls[0][0].map((uid) => data(uid)));
  await flush();
  expect(resolve.mock.calls.map(([uids]) => uids.length)).toEqual([
    500, 500, 201,
  ]);
  requests[1].resolve([]);
  requests[2].resolve([]);
  await flush();
  store.stop();
});

it("drops undisplayed queued UIDs and reuses successful metadata after re-entry", async () => {
  const resolve = jest.fn(async (uids: Uid[]) => uids.map((uid) => data(uid)));
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1", "2"]);
  store.syncDisplayed(["2"]);
  await flush();
  expect(resolve).toHaveBeenCalledWith(["2"]);
  store.syncDisplayed([]);
  store.syncDisplayed(["2"]);
  await flush();
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(store.get("2")).toEqual(data("2"));
});

it("shares in-flight work across remove/re-add and can cache a removed endpoint", async () => {
  const request = deferred();
  const resolve = jest.fn(() => request.promise);
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1", "2"]);
  await flush();
  store.syncDisplayed([]);
  store.syncDisplayed(["1"]);
  await flush();
  request.resolve([data("1"), data("2")]);
  await flush();
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(store.get("1")).toEqual(data("1"));
  expect(store.get("2")).toEqual(data("2"));
});

it.each(["throw", "reject", "omitted", "malformed"] as const)(
  "%s settles without a retry loop or fabricated anything",
  async (failure) => {
    const resolve = jest.fn(() => {
      if (failure === "throw") throw new Error("offline");
      if (failure === "reject") return Promise.reject(new Error("offline"));
      return Promise.resolve(
        failure === "omitted" ? [] : [data("1", "invalid" as never)],
      );
    });
    const store = new EntityMetadataStore();
    store.setResolver(resolve);
    store.start();
    store.syncDisplayed(["1"]);
    await flush();
    for (let i = 0; i < 5; i++) {
      store.syncDisplayed(["1"]);
      await flush();
    }
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(store.get("1")).toBeUndefined();
    expect(store.getStatus("1")).toBe(
      failure === "omitted" ? "omitted" : "failed",
    );
    store.syncDisplayed([]);
    store.syncDisplayed(["1"]);
    await flush();
    expect(resolve).toHaveBeenCalledTimes(2);
  },
);

it("refresh retains known data on failure and invalidates older pending responses", async () => {
  const old = deferred();
  const newer = deferred();
  const resolve = jest
    .fn()
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(newer.promise);
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1"]);
  await flush();
  store.replace([data("1", "state")]);
  store.refresh(["1"]);
  old.resolve([data("1")]);
  await flush();
  expect(store.get("1")?.category).toBe("state");
  newer.reject(new Error("offline"));
  await flush();
  expect(store.get("1")?.category).toBe("state");
  expect(store.getStatus("1")).toBe("failed");
});

it("replacement wins over an older response and notifies observable consumers", async () => {
  const request = deferred();
  const store = new EntityMetadataStore();
  store.setResolver(() => request.promise);
  store.start();
  const seen: unknown[] = [];
  const stop = autorun(() => seen.push(store.get("1")?.category));
  store.syncDisplayed(["1"]);
  await flush();
  store.replace([data("1", "anything")]);
  request.resolve([data("1")]);
  await flush();
  expect(seen).toEqual([undefined, undefined, undefined, "anything"]);
  expect(store.get("1")?.category).toBe("anything");
  stop();
});

it("pins displayed entries and bounds inactive entries including terminal states", async () => {
  const resolve = jest.fn(async (uids: Uid[]) => uids.map((uid) => data(uid)));
  const store = new EntityMetadataStore(2);
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1", "2", "3", "4"]);
  await flush();
  expect(store.size).toBe(4);
  store.syncDisplayed(["4"]);
  expect(store.size).toBe(3);
  expect(store.get("1")).toBeUndefined();
  store.syncDisplayed(["2", "4"]);
  store.syncDisplayed(["4"]);
  store.replace([data("5")]);
  expect(store.get("3")).toBeUndefined();
  expect(store.get("2")).toBeDefined();
  expect(store.size).toBe(3);
  store.refresh(["2"]);
  expect(store.get("2")).toBeUndefined();
});

it("an evicted in-flight UID cannot overwrite its re-added entry", async () => {
  const first = deferred();
  const second = deferred();
  const resolve = jest
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const store = new EntityMetadataStore(0);
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1"]);
  await flush();
  store.syncDisplayed([]);
  store.syncDisplayed(["1"]);
  first.resolve([data("1")]);
  await flush();
  expect(store.get("1")).toBeUndefined();
  second.resolve([data("1", "state")]);
  await flush();
  expect(store.get("1")?.category).toBe("state");
});

it("stop clears cache and retires old responses; restart accepts new work", async () => {
  const old = deferred();
  const newer = deferred();
  const resolve = jest
    .fn()
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(newer.promise);
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1"]);
  await flush();
  store.stop();
  expect(store.size).toBe(0);
  store.start();
  store.syncDisplayed(["1"]);
  old.resolve([data("1")]);
  await flush();
  expect(store.get("1")).toBeUndefined();
  newer.resolve([data("1", "state")]);
  await flush();
  expect(store.get("1")?.category).toBe("state");
});

it("effect replay before dispatch does not duplicate requests; replacing callbacks preserves data", async () => {
  const resolve = jest.fn(async (uids: Uid[]) => uids.map((uid) => data(uid)));
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1"]);
  store.stop();
  store.start();
  store.syncDisplayed(["1"]);
  await flush();
  const replacement = jest.fn(resolve);
  store.setResolver(replacement);
  store.syncDisplayed(["1"]);
  await flush();
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(replacement).not.toHaveBeenCalled();
});

it("keeps known data on re-entry after a failed refresh", async () => {
  const resolve = jest.fn(async () => {
    throw new Error("offline");
  });
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.replace([data("1", "state")]);
  store.syncDisplayed(["1"]);
  store.refresh(["1"]);
  await flush();
  store.syncDisplayed([]);
  store.syncDisplayed(["1"]);
  await flush();
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(store.get("1")?.category).toBe("state");
});

it("does not dispatch a retired batch between scheduling and invocation", async () => {
  const resolve = jest.fn(async () => []);
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1"]);
  await Promise.resolve();
  store.stop();
  await flush();
  expect(resolve).not.toHaveBeenCalled();
  expect(store.size).toBe(0);
});

it("keeps each entity's depth through a batch, a refresh and a replacement (#1401)", async () => {
  const deep = (uid: Uid, depth?: number): EntityMetadata => ({
    uid,
    nature: "kind",
    category: "physical-object",
    ...(depth !== undefined && { depth }),
  });
  const resolve = jest
    .fn()
    .mockResolvedValueOnce([deep("1", 6), deep("2")])
    .mockResolvedValueOnce([deep("1", 7)]);
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["1", "2"]);
  await flush();
  expect(store.get("1")).toEqual(deep("1", 6));
  expect(store.get("2")).not.toHaveProperty("depth");
  store.refresh(["1"]);
  await flush();
  expect(store.get("1")?.depth).toBe(7);
  store.replace([deep("2", 3)]);
  expect(store.get("2")?.depth).toBe(3);
  store.stop();
});

it("resolves and keeps a # number's metadata under its text UID (#33)", async () => {
  const resolve = jest.fn(async (uids: Uid[]) =>
    uids.map((uid) => ({
      uid,
      nature: "qualification" as const,
      category: "aspect" as const,
    })),
  );
  const store = new EntityMetadataStore();
  store.setResolver(resolve);
  store.start();
  store.syncDisplayed(["#34E-1", "34"]);
  await flush();
  expect(resolve).toHaveBeenCalledWith(["#34E-1", "34"]);
  expect(store.get("#34E-1")).toEqual({
    uid: "#34E-1",
    nature: "qualification",
    category: "aspect",
  });
  expect(store.getStatus("#34E-1")).toBe("ready");
});
