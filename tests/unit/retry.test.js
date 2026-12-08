// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { retryOnce } from "../../scripts/retry.mjs";

describe("retryOnce", () => {
  it("returns the first result without waiting when it works", async () => {
    const attempt = vi.fn().mockResolvedValue("ok");
    expect(await retryOnce(attempt, { delayMs: 10_000 })).toBe("ok");
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("counts fail-then-pass as a pass", async () => {
    const attempt = vi.fn().mockRejectedValueOnce(new Error("HTTP 503")).mockResolvedValue("ok");
    expect(await retryOnce(attempt, { delayMs: 1 })).toBe("ok");
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it("counts fail-twice as a failure with the second error", async () => {
    const attempt = vi.fn().mockRejectedValueOnce(new Error("first")).mockRejectedValueOnce(new Error("second"));
    await expect(retryOnce(attempt, { delayMs: 1 })).rejects.toThrow("second");
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
