import { GraphServicePg } from "../graph.service.pg";

const pool = { query: jest.fn(), connect: jest.fn(), end: jest.fn() };
jest.mock("pg", () => ({ Pool: jest.fn(() => pool) }));

describe("GraphServicePg runs the text it is given", () => {
  let graph: GraphServicePg;

  beforeEach(() => {
    pool.query.mockReset().mockResolvedValue({ rows: [{ uid: "1" }] });
    graph = new GraphServicePg(undefined as any);
  });

  it("execQuery sends the name of a query to Postgres as it is", async () => {
    await graph.execQuery("supertypes", ["1"]);

    expect(pool.query.mock.calls).toEqual([["supertypes", ["1"]]]);
  });

  it("execWriteQuery sends the name of a query to Postgres as it is", async () => {
    await graph.execWriteQuery("createFact", ["1"]);

    expect(pool.query.mock.calls).toEqual([["createFact", ["1"]]]);
  });

  it("passes the parameters on as the list it was given, and none as an empty list", async () => {
    const params = [["1", "2"], null, "", 0, false];

    expect(await graph.execQuery("SELECT $1", params)).toEqual([{ uid: "1" }]);
    await graph.execWriteQuery("SELECT $1", params);
    await graph.execQuery("SELECT 1");
    await graph.execWriteQuery("SELECT 1");

    expect(pool.query.mock.calls).toEqual([
      ["SELECT $1", params],
      ["SELECT $1", params],
      ["SELECT 1", []],
      ["SELECT 1", []],
    ]);
  });
});
