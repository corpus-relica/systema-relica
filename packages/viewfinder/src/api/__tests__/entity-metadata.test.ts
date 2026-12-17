/* eslint-env jest */
import { createEntityMetadataResolver } from "../entity-metadata";

it("uses the authenticated transport once, with bounded validated input and no scope/fact side effects", async () => {
  const entities = [{ uid: "1", nature: "individual", category: "state" }];
  const post = jest.fn().mockResolvedValue({ data: { entities } });
  const resolve = createEntityMetadataResolver({ post });
  expect(await resolve(["1", "1"])).toEqual(entities);
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith(
    "/retrieveEntities/metadata",
    { uids: ["1", "1"] },
    { timeout: 10000 },
  );
  await expect(resolve(Array(501).fill("1"))).rejects.toThrow();
  await expect(resolve(["-1"])).rejects.toThrow();
  // A number is never a UID (#33): refused, not converted.
  await expect(resolve([1 as never])).rejects.toThrow();
  expect(post).toHaveBeenCalledTimes(1);
});

it("rejects failures and malformed output, but accepts omission and valid anything", async () => {
  const post = jest
    .fn()
    .mockRejectedValueOnce(new Error("502"))
    .mockResolvedValueOnce({
      data: {
        entities: [{ uid: "1", nature: "kind", category: "physical object" }],
      },
    })
    .mockResolvedValueOnce({ data: { entities: [] } })
    .mockResolvedValueOnce({
      data: { entities: [{ uid: "1", nature: "kind", category: "anything" }] },
    });
  const resolve = createEntityMetadataResolver({ post });
  await expect(resolve(["1"])).rejects.toThrow("502");
  await expect(resolve(["1"])).rejects.toThrow();
  expect(await resolve(["1"])).toEqual([]);
  expect(await resolve(["1"])).toEqual([
    { uid: "1", nature: "kind", category: "anything" },
  ]);
  expect(post).toHaveBeenCalledTimes(4);
});

it("keeps each entity's depth from Portal's answer (#1401)", async () => {
  const entities = [
    { uid: "1", nature: "kind", category: "physical-object", depth: 6 },
    { uid: "2", nature: "kind", category: "anything" },
  ];
  const post = jest.fn().mockResolvedValue({ data: { entities } });
  expect(await createEntityMetadataResolver({ post })(["1", "2"])).toEqual(
    entities,
  );
});
