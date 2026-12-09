// @vitest-environment node
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const CLI = new URL("../../scripts/publish-cws.mjs", import.meta.url).pathname;
// A clean env, so nothing from the host reaches the script and no request is ever made.
const run = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { env, encoding: "utf8", timeout: 10_000 });

describe("publish-cws CLI", () => {
  it("prints usage and exits 2 with no arguments", () => {
    const result = run([]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Usage");
  });

  it("exits 2 for publish without a zip and version", () => {
    expect(run(["publish"]).status).toBe(2);
  });

  it("exits 1 with a clear error when an environment variable is missing", () => {
    const result = run(["check"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Missing environment: CWS_ACCESS_TOKEN, CWS_PUBLISHER_ID, CWS_ITEM_ID");
  });
});
