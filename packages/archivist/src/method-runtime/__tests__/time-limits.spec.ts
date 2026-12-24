import { DRY_RUN_TIMEOUT_MS } from "@relica/websocket-clients/dist/clients/ArchivistSocketClient";
import {
  INVOKE_TIME_LIMIT_MS,
  SCRIPT_COMMIT_TIME_LIMIT_MS,
  SCRIPT_TIME_BUDGET_MS,
} from "../method-runtime.service";

describe("the time limits of method runs", () => {
  it("a script's steps, and then its commit, end before Portal stops waiting", () => {
    expect(SCRIPT_TIME_BUDGET_MS).toBeLessThan(SCRIPT_COMMIT_TIME_LIMIT_MS);
    expect(SCRIPT_COMMIT_TIME_LIMIT_MS).toBeLessThan(DRY_RUN_TIMEOUT_MS);
  });

  it("an invoke has time for Submit's check after the steps' budget", () => {
    expect(INVOKE_TIME_LIMIT_MS).toBeGreaterThan(SCRIPT_TIME_BUDGET_MS);
  });
});
