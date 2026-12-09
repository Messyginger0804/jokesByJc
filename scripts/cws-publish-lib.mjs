// Logic behind scripts/publish-cws.mjs: upload a release zip to the Chrome Web Store (API v2)
// and submit it for review. Everything with side effects (fetch, sleep, log, env, reading the
// zip) is passed in, so the unit tests run offline and without timers.
//
// Retry policy: only the read-only fetchStatus call is retried (5xx and network errors).
// Upload and publish are never retried here; a re-run of the job is safe because the
// preflight sees what is already submitted.

const API = "https://chromewebstore.googleapis.com";
const READ_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 120_000;
const STATUS_ATTEMPTS = 3;
const STATUS_RETRY_MS = 2000;
const POLL_INTERVAL_MS = 5000;
const POLL_LIMIT = 60; // 60 polls x 5 s = 5 minutes
const DONE_STATES = ["PENDING_REVIEW", "PUBLISHED", "PUBLISHED_TO_TESTERS"];

function parseVersion(version) {
  const parts = String(version).split(".");
  if (!parts.every((part) => /^\d+$/.test(part))) throw new Error(`Version "${version}" is not dotted numbers`);
  return parts.map(Number);
}

/** Compares dotted numeric versions, padding with zeros: 4.5 equals 4.5.0. Returns -1, 0 or 1. */
export function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] ?? 0;
    const y = right[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function createContext({ env, fetch, sleep, log }) {
  const missing = ["CWS_ACCESS_TOKEN", "CWS_PUBLISHER_ID", "CWS_ITEM_ID"].filter((name) => !env[name]);
  if (missing.length) throw new Error(`Missing environment: ${missing.join(", ")}`);
  const token = env.CWS_ACCESS_TOKEN;
  const item = `publishers/${env.CWS_PUBLISHER_ID}/items/${env.CWS_ITEM_ID}`;
  return {
    token,
    sleep,
    // Last line of defence: whatever is logged, the token is masked.
    // Also one line only, so a server-supplied body cannot forge a workflow command.
    log: (message) => log(String(message).split(token).join("***").replace(/[\r\n]+/g, " ")),
    statusUrl: `${API}/v2/${item}:fetchStatus`,
    uploadUrl: `${API}/upload/v2/${item}:upload`,
    publishUrl: `${API}/v2/${item}:publish`,
    call: (url, { method, headers = {}, body, timeoutMs }) =>
      fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body, signal: AbortSignal.timeout(timeoutMs) })
  };
}

async function httpError(label, res) {
  const body = (await res.text()).slice(0, 500);
  return new Error(`${label} failed: HTTP ${res.status} ${body}`);
}

async function fetchStatus(ctx) {
  let last;
  for (let attempt = 1; attempt <= STATUS_ATTEMPTS; attempt++) {
    let res;
    try {
      res = await ctx.call(ctx.statusUrl, { method: "GET", timeoutMs: READ_TIMEOUT_MS });
    } catch (error) {
      last = new Error(`fetchStatus request failed: ${error.message}`);
    }
    if (res) {
      if (res.ok) return res.json();
      last = await httpError("fetchStatus", res);
      if (res.status < 500) throw last;
    }
    if (attempt < STATUS_ATTEMPTS) await ctx.sleep(STATUS_RETRY_MS * attempt);
  }
  throw last;
}

const versionOf = (revision) => revision?.distributionChannels?.[0]?.crxVersion;
const describe = (revision) => (revision ? `${revision.state} ${versionOf(revision) ?? "(unknown version)"}` : "none");

/** Read-only preflight: proves the token, the IDs and the service-account link work. */
export async function runCheck({ env, fetch, sleep, log }) {
  let ctx;
  try {
    ctx = createContext({ env, fetch, sleep, log });
    const status = await fetchStatus(ctx);
    ctx.log(`published: ${describe(status.publishedItemRevisionStatus)}`);
    ctx.log(`submitted: ${describe(status.submittedItemRevisionStatus)}`);
    return 0;
  } catch (error) {
    (ctx?.log ?? log)(`::error::${error.message}`);
    return 1;
  }
}

async function waitForUpload(ctx) {
  for (let poll = 0; poll < POLL_LIMIT; poll++) {
    await ctx.sleep(POLL_INTERVAL_MS);
    const state = (await fetchStatus(ctx)).lastAsyncUploadState;
    if (state === "SUCCEEDED") return;
    if (state !== "IN_PROGRESS") throw new Error(`Upload ended in state ${state}`);
  }
  throw new Error("Upload did not finish within 5 minutes");
}

/**
 * Uploads the zip and submits it with DEFAULT_PUBLISH. Returns the process exit code.
 * Re-running is safe: a version that is already submitted or live is a no-op.
 */
export async function runPublish({ zipPath, expectedVersion, env, fetch, sleep, log, readZip }) {
  let ctx;
  try {
    ctx = createContext({ env, fetch, sleep, log });
    if (!/^\d+(\.\d+){0,3}$/.test(expectedVersion)) throw new Error(`Expected version "${expectedVersion}" is not dotted numbers`);
    const body = await readZip(zipPath);

    const status = await fetchStatus(ctx);
    const submitted = status.submittedItemRevisionStatus;
    const published = status.publishedItemRevisionStatus;
    ctx.log(`published: ${describe(published)}; submitted: ${describe(submitted)}; uploading ${expectedVersion}`);

    for (const revision of [submitted, published]) {
      if (revision && versionOf(revision) && compareVersions(versionOf(revision), expectedVersion) === 0) {
        if (DONE_STATES.includes(revision.state)) {
          ctx.log(`Version ${expectedVersion} is already ${revision.state}; nothing to do.`);
          return 0;
        }
        if (revision.state === "STAGED") {
          ctx.log(`::warning::Version ${expectedVersion} is approved but staged; publish it in the Chrome Web Store dashboard.`);
          return 0;
        }
      }
    }
    if (versionOf(published) && compareVersions(versionOf(published), expectedVersion) >= 0) {
      throw new Error(`Published version ${versionOf(published)} is not lower than ${expectedVersion}; bump the version.`);
    }
    if (submitted?.state === "PENDING_REVIEW") {
      throw new Error(`Version ${versionOf(submitted)} is in review; cancel it in the dashboard before uploading ${expectedVersion}.`);
    }

    const upload = await ctx.call(ctx.uploadUrl, { method: "POST", headers: { "Content-Type": "application/zip" }, body, timeoutMs: UPLOAD_TIMEOUT_MS });
    if (!upload.ok) throw await httpError("upload", upload);
    const uploaded = await upload.json();
    if (uploaded.uploadState === "IN_PROGRESS") await waitForUpload(ctx);
    else if (uploaded.uploadState !== "SUCCEEDED") throw new Error(`Upload ended in state ${uploaded.uploadState}`);
    if (uploaded.crxVersion && compareVersions(uploaded.crxVersion, expectedVersion) !== 0) {
      throw new Error(`Uploaded version ${uploaded.crxVersion} is not the expected ${expectedVersion}; not publishing.`);
    }
    ctx.log("Upload succeeded.");

    const send = await ctx.call(ctx.publishUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ publishType: "DEFAULT_PUBLISH" }),
      timeoutMs: READ_TIMEOUT_MS
    });
    if (!send.ok) throw await httpError("publish", send);
    const result = await send.json();
    const note = result.warningInfo ? ` (${JSON.stringify(result.warningInfo)})` : "";
    if (DONE_STATES.includes(result.state)) {
      ctx.log(`Submitted ${expectedVersion}: ${result.state}${note}`);
    } else if (result.state === "STAGED") {
      ctx.log(`::warning::Version ${expectedVersion} is staged${note}; publish it in the Chrome Web Store dashboard.`);
    } else {
      throw new Error(`publish returned state ${result.state ?? "(none)"}; the submission is not confirmed.`);
    }
    return 0;
  } catch (error) {
    (ctx?.log ?? log)(`::error::${error.message}`);
    return 1;
  }
}
