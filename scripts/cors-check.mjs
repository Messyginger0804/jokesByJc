// CORS check for the live joke sources, used by scripts/check-apis.mjs. Node's fetch ignores
// CORS, so a plain request cannot tell if the popup (an extension page) would be blocked.
// This sends an extension Origin and reads the Access-Control-Allow-Origin header instead.

// Any well-formed extension id works: servers that allow extensions reflect the Origin or send "*".
export const EXTENSION_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

/** Returns what is wrong with a response's CORS header for this origin, or null when it is fine. */
export function corsProblem(headers, origin = EXTENSION_ORIGIN) {
  const allowed = headers.get("access-control-allow-origin");
  if (allowed === "*" || allowed === origin) return null;
  return allowed === null
    ? "no Access-Control-Allow-Origin header"
    : `Access-Control-Allow-Origin is "${allowed}", not "*" or ${origin}`;
}

/**
 * Requests the source as an extension would and throws if the response is an HTTP error or
 * would be blocked by CORS.
 * @param {{ name: string, url: string, headers?: Record<string, string> }} api
 * @param {{ origin?: string, timeoutMs?: number }} [options]
 */
export async function checkCors(api, { origin = EXTENSION_ORIGIN, timeoutMs = 5000 } = {}) {
  const response = await fetch(api.url, {
    headers: { ...api.headers, Origin: origin },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`${api.name} returned HTTP ${response.status}`);
  const problem = corsProblem(response.headers, origin);
  if (problem) throw new Error(`${api.name} CORS: ${problem}`);
}
