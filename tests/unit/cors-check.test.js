// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { EXTENSION_ORIGIN, checkCors, corsProblem } from "../../scripts/cors-check.mjs";

const headers = (value) => new Headers(value === undefined ? {} : { "access-control-allow-origin": value });

describe("corsProblem", () => {
  it("accepts a wildcard and an echoed extension origin", () => {
    expect(corsProblem(headers("*"))).toBeNull();
    expect(corsProblem(headers(EXTENSION_ORIGIN))).toBeNull();
  });

  it("rejects a missing header and a different origin", () => {
    expect(corsProblem(headers(undefined))).toBe("no Access-Control-Allow-Origin header");
    expect(corsProblem(headers("https://example.com"))).toContain('"https://example.com"');
  });

  it("looks for the origin it is given", () => {
    expect(corsProblem(headers("chrome-extension://other"), "chrome-extension://other")).toBeNull();
  });

  it("uses an extension-style origin: scheme plus 32 letters from a to p", () => {
    expect(EXTENSION_ORIGIN).toMatch(/^chrome-extension:\/\/[a-p]{32}$/);
  });
});

describe("checkCors against a local stub server", () => {
  let server;
  let seenOrigin;

  async function serve(respond) {
    server = createServer((request, response) => {
      seenOrigin = request.headers.origin;
      respond(response);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    return { name: "Stub", url: `http://127.0.0.1:${server.address().port}/`, headers: {} };
  }

  afterEach(() => new Promise((resolve) => server.close(resolve)));

  it("passes when the server echoes the extension origin, and sends that origin", async () => {
    const api = await serve((res) => res.writeHead(200, { "Access-Control-Allow-Origin": EXTENSION_ORIGIN }).end("{}"));
    await expect(checkCors(api)).resolves.toBeUndefined();
    expect(seenOrigin).toBe(EXTENSION_ORIGIN);
  });

  it("passes when the server answers with a wildcard", async () => {
    const api = await serve((res) => res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end("{}"));
    await expect(checkCors(api)).resolves.toBeUndefined();
  });

  it("fails when the Access-Control-Allow-Origin header is missing", async () => {
    const api = await serve((res) => res.writeHead(200).end("{}"));
    await expect(checkCors(api)).rejects.toThrow("Stub CORS: no Access-Control-Allow-Origin header");
  });

  it("fails when the header names another origin", async () => {
    const api = await serve((res) => res.writeHead(200, { "Access-Control-Allow-Origin": "https://example.com" }).end("{}"));
    await expect(checkCors(api)).rejects.toThrow("Stub CORS: Access-Control-Allow-Origin is");
  });

  it("fails on an HTTP error even with a good header", async () => {
    const api = await serve((res) => res.writeHead(503, { "Access-Control-Allow-Origin": "*" }).end("{}"));
    await expect(checkCors(api)).rejects.toThrow("Stub returned HTTP 503");
  });
});
