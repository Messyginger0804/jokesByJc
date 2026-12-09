// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { compareVersions, runCheck, runPublish } from "../../scripts/cws-publish-lib.mjs";

const SENTINEL = `sentinel-${"x".repeat(12)}`;
const ENV = { CWS_ACCESS_TOKEN: SENTINEL, CWS_PUBLISHER_ID: "pub1", CWS_ITEM_ID: "item1" };
const ZIP = Buffer.from("zip-bytes");

const reply = (body, status = 200) => () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const fail = (error) => () => {
  throw error;
};
const rev = (state, crxVersion) => ({ state, distributionChannels: [{ crxVersion }] });

// Routes a request to a queue by endpoint; the last entry of a queue repeats.
function setup(routes, overrides = {}) {
  const calls = [];
  const lines = [];
  const queues = Object.fromEntries(Object.entries(routes).map(([key, list]) => [key, [...list]]));
  const fetch = vi.fn(async (url, init) => {
    const key = ["fetchStatus", "upload", "publish"].find((name) => url.endsWith(`:${name}`));
    calls.push({ key, url, init });
    const queue = queues[key];
    const next = queue.length > 1 ? queue.shift() : queue[0];
    return next();
  });
  const sleep = vi.fn(async () => {});
  const log = (line) => lines.push(line);
  const options = { env: ENV, fetch, sleep, log, readZip: async () => ZIP, ...overrides };
  const count = (key) => calls.filter((call) => call.key === key).length;
  return { fetch, sleep, lines, calls, count, options, text: () => lines.join("\n") };
}

const publish = (ctx, version = "4.5") => runPublish({ zipPath: "pkg.zip", expectedVersion: version, ...ctx.options });
const status = (extra = {}) => reply({ ...extra });

describe("compareVersions", () => {
  it("pads missing parts with zeros", () => {
    expect(compareVersions("4.5", "4.5.0")).toBe(0);
    expect(compareVersions("4.5.0.0", "4.5")).toBe(0);
  });
  it("compares numerically, not as text", () => {
    expect(compareVersions("4.10", "4.9")).toBe(1);
    expect(compareVersions("4.5", "4.5.1")).toBe(-1);
    expect(compareVersions("3.9", "4.0")).toBe(-1);
  });
  it.each(["4.x", "", "4..5", "4.5-beta"])("throws on the non-numeric version %j", (bad) => {
    expect(() => compareVersions(bad, "4.5")).toThrow("not dotted numbers");
    expect(() => compareVersions("4.5", bad)).toThrow("not dotted numbers");
  });
});

describe("runCheck", () => {
  it("prints the store state and exits 0", async () => {
    const ctx = setup({
      fetchStatus: [status({ publishedItemRevisionStatus: rev("PUBLISHED", "4.4"), submittedItemRevisionStatus: rev("PENDING_REVIEW", "4.5") })]
    });
    expect(await runCheck(ctx.options)).toBe(0);
    expect(ctx.text()).toContain("PUBLISHED 4.4");
    expect(ctx.text()).toContain("PENDING_REVIEW 4.5");
    expect(ctx.calls[0].init.method).toBe("GET");
    expect(ctx.calls[0].init.headers.Authorization).toBe(`Bearer ${SENTINEL}`);
  });

  it("says so when nothing is published or submitted", async () => {
    const ctx = setup({ fetchStatus: [status()] });
    expect(await runCheck(ctx.options)).toBe(0);
    expect(ctx.text()).toContain("published: none");
    expect(ctx.text()).toContain("submitted: none");
  });

  it("copes with a revision that lists no version", async () => {
    const ctx = setup({ fetchStatus: [status({ submittedItemRevisionStatus: { state: "PENDING_REVIEW" } })] });
    expect(await runCheck(ctx.options)).toBe(0);
    expect(ctx.text()).toContain("PENDING_REVIEW (unknown version)");
  });

  it("exits 1 with the status and body on an HTTP error, without retrying a 403", async () => {
    const ctx = setup({ fetchStatus: [reply("caller not authorized", 403)] });
    expect(await runCheck(ctx.options)).toBe(1);
    expect(ctx.text()).toContain("::error::");
    expect(ctx.text()).toContain("403");
    expect(ctx.text()).toContain("caller not authorized");
    expect(ctx.count("fetchStatus")).toBe(1);
  });

  it("fails when an id or the token is missing", async () => {
    const ctx = setup({ fetchStatus: [status()] }, { env: { CWS_ACCESS_TOKEN: SENTINEL } });
    expect(await runCheck(ctx.options)).toBe(1);
    expect(ctx.text()).toContain("CWS_PUBLISHER_ID");
    expect(ctx.fetch).not.toHaveBeenCalled();
  });
});

describe("runPublish", () => {
  it("uploads and publishes when the upload succeeds at once", async () => {
    const ctx = setup({
      fetchStatus: [status({ publishedItemRevisionStatus: rev("PUBLISHED", "4.4") })],
      upload: [reply({ uploadState: "SUCCEEDED", crxVersion: "4.5" })],
      publish: [reply({ state: "PENDING_REVIEW" })]
    });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.count("upload")).toBe(1);
    expect(ctx.count("publish")).toBe(1);
    const upload = ctx.calls.find((call) => call.key === "upload");
    expect(upload.init.method).toBe("POST");
    expect(upload.init.body).toBe(ZIP);
    expect(upload.init.signal).toBeInstanceOf(AbortSignal);
    const send = ctx.calls.find((call) => call.key === "publish");
    expect(JSON.parse(send.init.body)).toEqual({ publishType: "DEFAULT_PUBLISH" });
    expect(ctx.text()).toContain("PENDING_REVIEW");
  });

  it.each(["PUBLISHED", "PUBLISHED_TO_TESTERS"])("accepts a publish response in state %s", async (state) => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply({ uploadState: "SUCCEEDED" })], publish: [reply({ state })] });
    expect(await publish(ctx)).toBe(0);
  });

  it("warns and succeeds when the publish response is STAGED", async () => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply({ uploadState: "SUCCEEDED" })], publish: [reply({ state: "STAGED" })] });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.text()).toContain("::warning::");
    expect(ctx.text()).toContain("dashboard");
  });

  it.each([{ state: "REJECTED" }, {}])("fails on a 2xx publish response that is not a submission (%j)", async (body) => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply({ uploadState: "SUCCEEDED" })], publish: [reply(body)] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.text()).toContain("::error::");
    expect(ctx.text()).toContain("publish");
  });

  it("calls the documented endpoints with the right headers", async () => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply({ uploadState: "SUCCEEDED" })], publish: [reply({ state: "PENDING_REVIEW" })] });
    expect(await publish(ctx)).toBe(0);
    const base = "https://chromewebstore.googleapis.com";
    const by = (key) => ctx.calls.find((call) => call.key === key);
    expect(by("fetchStatus").url).toBe(`${base}/v2/publishers/pub1/items/item1:fetchStatus`);
    expect(by("upload").url).toBe(`${base}/upload/v2/publishers/pub1/items/item1:upload`);
    expect(by("publish").url).toBe(`${base}/v2/publishers/pub1/items/item1:publish`);
    for (const key of ["fetchStatus", "upload", "publish"]) expect(by(key).init.headers.Authorization).toBe(`Bearer ${SENTINEL}`);
    expect(by("upload").init.headers["Content-Type"]).toBe("application/zip");
    expect(by("publish").init.headers["Content-Type"]).toBe("application/json");
  });

  it("prints publish warnings", async () => {
    const ctx = setup({
      fetchStatus: [status()],
      upload: [reply({ uploadState: "SUCCEEDED" })],
      publish: [reply({ state: "PENDING_REVIEW", warningInfo: "permission change" })]
    });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.text()).toContain("permission change");
  });

  it("polls fetchStatus while the upload is IN_PROGRESS", async () => {
    const ctx = setup({
      fetchStatus: [status(), status({ lastAsyncUploadState: "IN_PROGRESS" }), status({ lastAsyncUploadState: "SUCCEEDED" })],
      upload: [reply({ uploadState: "IN_PROGRESS" })],
      publish: [reply({ state: "PENDING_REVIEW" })]
    });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.count("fetchStatus")).toBe(3);
    expect(ctx.sleep).toHaveBeenCalledWith(5000);
    expect(ctx.count("publish")).toBe(1);
  });

  it("fails when the upload is FAILED, without publishing", async () => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply({ uploadState: "FAILED" })], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.text()).toContain("FAILED");
    expect(ctx.count("publish")).toBe(0);
  });

  it("fails when polling reports FAILED", async () => {
    const ctx = setup({
      fetchStatus: [status(), status({ lastAsyncUploadState: "FAILED" })],
      upload: [reply({ uploadState: "IN_PROGRESS" })],
      publish: [reply({})]
    });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.count("publish")).toBe(0);
  });

  it("gives up after 5 minutes of polling", async () => {
    const ctx = setup({
      fetchStatus: [status(), status({ lastAsyncUploadState: "IN_PROGRESS" })],
      upload: [reply({ uploadState: "IN_PROGRESS" })],
      publish: [reply({})]
    });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.text()).toContain("did not finish");
    expect(ctx.sleep).toHaveBeenCalledTimes(60);
    expect(ctx.count("publish")).toBe(0);
  });

  it("does not publish when the uploaded crxVersion differs", async () => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply({ uploadState: "SUCCEEDED", crxVersion: "4.6" })], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.text()).toContain("4.6");
    expect(ctx.count("publish")).toBe(0);
  });

  it("fails closed on a crxVersion that is not dotted numbers", async () => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply({ uploadState: "SUCCEEDED", crxVersion: "4.x" })], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.text()).toContain("4.x");
    expect(ctx.count("publish")).toBe(0);
  });

  it("cannot be tricked into workflow commands by a multi-line error body", async () => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply("oops\r\n::error::forged\n::set-output name=x::y", 400)], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.lines.filter((line) => /[\r\n]/.test(line))).toEqual([]);
    expect(ctx.lines.filter((line) => line.startsWith("::"))).toHaveLength(1);
  });

  it("accepts an uploaded crxVersion that equals the expected one after padding", async () => {
    const ctx = setup({
      fetchStatus: [status()],
      upload: [reply({ uploadState: "SUCCEEDED", crxVersion: "4.5.0" })],
      publish: [reply({ state: "PENDING_REVIEW" })]
    });
    expect(await publish(ctx, "4.5")).toBe(0);
  });

  it.each(["PENDING_REVIEW", "PUBLISHED", "PUBLISHED_TO_TESTERS"])("skips quietly when %s at the expected version", async (state) => {
    const ctx = setup({ fetchStatus: [status({ submittedItemRevisionStatus: rev(state, "4.5.0") })], upload: [reply({})], publish: [reply({})] });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.text()).toContain("already");
    expect(ctx.count("upload")).toBe(0);
    expect(ctx.count("publish")).toBe(0);
  });

  it("skips when the published revision is already the expected version", async () => {
    const ctx = setup({ fetchStatus: [status({ publishedItemRevisionStatus: rev("PUBLISHED", "4.5") })], upload: [reply({})], publish: [reply({})] });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.count("upload")).toBe(0);
  });

  it("warns and exits 0 when the expected version is STAGED", async () => {
    const ctx = setup({ fetchStatus: [status({ submittedItemRevisionStatus: rev("STAGED", "4.5") })], upload: [reply({})], publish: [reply({})] });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.text()).toContain("::warning::");
    expect(ctx.text()).toContain("dashboard");
    expect(ctx.count("upload")).toBe(0);
  });

  it("fails when the published version is higher", async () => {
    const ctx = setup({ fetchStatus: [status({ publishedItemRevisionStatus: rev("PUBLISHED", "4.6") })], upload: [reply({})], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.text()).toContain("::error::");
    expect(ctx.count("upload")).toBe(0);
  });

  it("fails when the published version equals the expected one in a state that is not live", async () => {
    const ctx = setup({ fetchStatus: [status({ publishedItemRevisionStatus: rev("REJECTED", "4.5") })], upload: [reply({})], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.count("upload")).toBe(0);
  });

  it("fails when a different version is in review", async () => {
    const ctx = setup({
      fetchStatus: [status({ submittedItemRevisionStatus: rev("PENDING_REVIEW", "4.4"), publishedItemRevisionStatus: rev("PUBLISHED", "4.3") })],
      upload: [reply({})],
      publish: [reply({})]
    });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.text()).toContain("in review");
    expect(ctx.count("upload")).toBe(0);
  });

  it("goes ahead when the last submission was rejected or cancelled", async () => {
    const ctx = setup({
      fetchStatus: [status({ submittedItemRevisionStatus: rev("CANCELLED", "4.4"), publishedItemRevisionStatus: rev("PUBLISHED", "4.3") })],
      upload: [reply({ uploadState: "SUCCEEDED" })],
      publish: [reply({ state: "PENDING_REVIEW" })]
    });
    expect(await publish(ctx)).toBe(0);
  });

  it("retries fetchStatus after a 5xx and then succeeds", async () => {
    const ctx = setup({
      fetchStatus: [reply("busy", 503), status()],
      upload: [reply({ uploadState: "SUCCEEDED" })],
      publish: [reply({ state: "PENDING_REVIEW" })]
    });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.count("fetchStatus")).toBe(2);
    expect(ctx.sleep).toHaveBeenCalledTimes(1);
  });

  it("retries fetchStatus after a network error", async () => {
    const ctx = setup({
      fetchStatus: [fail(new TypeError("fetch failed")), status()],
      upload: [reply({ uploadState: "SUCCEEDED" })],
      publish: [reply({ state: "PENDING_REVIEW" })]
    });
    expect(await publish(ctx)).toBe(0);
    expect(ctx.count("fetchStatus")).toBe(2);
  });

  it("gives up when fetchStatus keeps failing with 5xx", async () => {
    const ctx = setup({ fetchStatus: [reply("down", 502)], upload: [reply({})], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.count("fetchStatus")).toBe(3);
    expect(ctx.text()).toContain("502");
    expect(ctx.count("upload")).toBe(0);
  });

  it("gives up when fetchStatus keeps timing out", async () => {
    const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    const ctx = setup({ fetchStatus: [fail(timeout)], upload: [reply({})], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.count("fetchStatus")).toBe(3);
    expect(ctx.text()).toContain("timeout");
  });

  it("does not retry a failed upload", async () => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply("upstream broke", 503)], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.count("upload")).toBe(1);
    expect(ctx.text()).toContain("upstream broke");
    expect(ctx.count("publish")).toBe(0);
  });

  it("reports an upload request that timed out, once", async () => {
    const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    const ctx = setup({ fetchStatus: [status()], upload: [fail(timeout)], publish: [reply({})] });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.count("upload")).toBe(1);
    expect(ctx.text()).toContain("::error::");
  });

  it("surfaces the body of a non-2xx publish and does not retry it", async () => {
    const ctx = setup({
      fetchStatus: [status()],
      upload: [reply({ uploadState: "SUCCEEDED" })],
      publish: [reply({ error: { message: "item is under review" } }, 400)]
    });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.count("publish")).toBe(1);
    expect(ctx.text()).toContain("400");
    expect(ctx.text()).toContain("item is under review");
  });

  it("rejects a malformed expected version before any request", async () => {
    const ctx = setup({ fetchStatus: [status()] });
    expect(await publish(ctx, "v4.5")).toBe(1);
    expect(ctx.fetch).not.toHaveBeenCalled();
  });

  it("fails when the zip cannot be read, before uploading", async () => {
    const ctx = setup({ fetchStatus: [status()], upload: [reply({})] }, { readZip: async () => { throw new Error("ENOENT: no such file"); } });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.text()).toContain("ENOENT");
    expect(ctx.count("upload")).toBe(0);
  });

  it("fails when the token is missing", async () => {
    const ctx = setup({ fetchStatus: [status()] }, { env: { CWS_PUBLISHER_ID: "p", CWS_ITEM_ID: "i" } });
    expect(await publish(ctx)).toBe(1);
    expect(ctx.fetch).not.toHaveBeenCalled();
  });
});

describe("token hygiene", () => {
  it("never appears in output, on success or error paths", async () => {
    const scenarios = [
      setup({ fetchStatus: [status(), status({ lastAsyncUploadState: "SUCCEEDED" })], upload: [reply({ uploadState: "IN_PROGRESS" })], publish: [reply({ state: "PENDING_REVIEW" })] }),
      setup({ fetchStatus: [reply(`denied for ${SENTINEL}`, 403)] }),
      setup({ fetchStatus: [fail(new Error(`boom ${SENTINEL}`))] }),
      setup({ fetchStatus: [status()], upload: [reply({ uploadState: "SUCCEEDED" })], publish: [reply(`bad ${SENTINEL}`, 500)] }),
      setup({ fetchStatus: [status({ publishedItemRevisionStatus: rev("PUBLISHED", "9.9") })] })
    ];
    const [ok, ...failing] = scenarios;
    expect(await publish(ok)).toBe(0);
    expect(await runCheck(failing[0].options)).toBe(1);
    expect(await publish(failing[1])).toBe(1);
    expect(await publish(failing[2])).toBe(1);
    expect(await publish(failing[3])).toBe(1);
    for (const ctx of scenarios) {
      expect(ctx.lines.length).toBeGreaterThan(0);
      expect(ctx.text()).not.toContain(SENTINEL);
    }
    expect(failing[0].text()).toContain("***");
  });
});
