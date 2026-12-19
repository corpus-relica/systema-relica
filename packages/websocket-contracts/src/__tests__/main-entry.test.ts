import { readFileSync } from "fs";
import { join } from "path";

it("the main entry loads no gateway code, which needs Node's socket server", () => {
  const index = readFileSync(join(__dirname, "..", "index.ts"), "utf8");
  expect(index).not.toMatch(/["']\.\/(gateway|server)["'/]/);
});
