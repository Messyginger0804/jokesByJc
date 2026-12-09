// Builds the Web Store zip with build.sh and checks what went into it.
// Usage: npm run check:package
// Also unpacks it into dist/unpacked so the E2E suite can run against the packaged build
// (EXT_DIR=dist/unpacked npm run e2e).
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync, mkdirSync, existsSync } from "node:fs";
import { join, posix } from "node:path";
import coverageConfig from "../vitest.config.js";
import { changelogVersion, htmlReferences, importedModules, referencedAssets, submissionVersion, uncoveredShippedFiles } from "./package-guards.mjs";

const ZIP = "jokesByJc-extension.zip";
const UNPACKED = "dist/unpacked";
const SHIPPED_FILES = ["manifest.json", "background.js", "storage-keys.js", "popup.html", "popup.js", "jokes.js", "offline-jokes.js", "motion.js", "styles.css", "ad.css", "vendor/motion-mini.js", "vendor/confetti.js"];
const SHIPPED_DIRS = ["icons", "images", "vendor/licenses"];

const failures = [];
const fail = (message) => failures.push(message);

const listDir = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => posix.join(e.parentPath.replaceAll("\\", "/"), e.name));

execFileSync("./build.sh", { stdio: ["ignore", "ignore", "inherit"] });
const entries = execFileSync("unzip", ["-Z1", ZIP], { encoding: "utf8" })
  .split("\n")
  .filter((line) => line && !line.endsWith("/"));

// 1. Exactly the shipped files: nothing missing, nothing extra.
const expected = new Set([...SHIPPED_FILES, ...SHIPPED_DIRS.flatMap(listDir)]);
for (const file of expected) if (!entries.includes(file)) fail(`missing from zip: ${file}`);
for (const entry of entries) if (!expected.has(entry)) fail(`unexpected file in zip: ${entry}`);

// 2. Unpack it and check the packaged manifest.
rmSync("dist", { recursive: true, force: true });
mkdirSync(UNPACKED, { recursive: true });
execFileSync("unzip", ["-q", ZIP, "-d", UNPACKED]);
const sourceManifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const packagedManifest = JSON.parse(readFileSync(join(UNPACKED, "manifest.json"), "utf8"));
if (packagedManifest.version !== sourceManifest.version) {
  fail(`manifest version mismatch: zip ${packagedManifest.version}, source ${sourceManifest.version}`);
}
if (!/^\d+(\.\d+){0,3}$/.test(packagedManifest.version)) fail(`invalid manifest version: ${packagedManifest.version}`);
// jokes.js calls AbortSignal.any, which needs Chrome 116; without the key older Chrome installs the
// extension and then fails every joke source with a TypeError.
const MIN_CHROME_REQUIRED = 116;
const minChrome = Number.parseInt(packagedManifest.minimum_chrome_version, 10);
if (!(minChrome >= MIN_CHROME_REQUIRED)) {
  fail(`manifest minimum_chrome_version is ${JSON.stringify(packagedManifest.minimum_chrome_version)}, needs at least ${MIN_CHROME_REQUIRED} (AbortSignal.any)`);
}
const readme = readFileSync("README.md", "utf8");
const readmeVersion = readme.match(/## Version\s+(\S+)/)?.[1];
if (readmeVersion !== sourceManifest.version) fail(`README version ${readmeVersion} does not match manifest ${sourceManifest.version}`);
// The newest CHANGELOG.md entry and the store/SUBMISSION.md title must name the manifest version too.
const newestChangelog = changelogVersion(readFileSync("CHANGELOG.md", "utf8"));
if (newestChangelog !== sourceManifest.version) fail(`CHANGELOG.md newest entry ${newestChangelog} does not match manifest ${sourceManifest.version}`);
const submission = submissionVersion(readFileSync("store/SUBMISSION.md", "utf8"));
if (submission !== sourceManifest.version) fail(`store/SUBMISSION.md title version ${submission} does not match manifest ${sourceManifest.version}`);

// 3. Every file the extension references is in the package.
const referenced = new Set([
  packagedManifest.background.service_worker,
  packagedManifest.action.default_popup,
  ...Object.values(packagedManifest.icons),
  ...Object.values(packagedManifest.action.default_icon)
]);
const html = readFileSync(join(UNPACKED, "popup.html"), "utf8");
for (const ref of htmlReferences(html)) referenced.add(ref);
for (const file of entries.filter((e) => e.endsWith(".js") && !e.startsWith("vendor/"))) {
  for (const ref of importedModules(file, readFileSync(join(UNPACKED, file), "utf8"))) referenced.add(ref);
}
// Assets named in shipped CSS (url(...)), JS and HTML (quoted images/ paths) count as referenced too.
for (const file of entries.filter((e) => /\.(?:css|html)$/.test(e) || (e.endsWith(".js") && !e.startsWith("vendor/")))) {
  for (const ref of referencedAssets(file, readFileSync(join(UNPACKED, file), "utf8"))) referenced.add(ref);
}
for (const ref of referenced) if (!existsSync(join(UNPACKED, ref))) fail(`referenced but not packaged: ${ref}`);

// 3b. Every shipped first-party .js file is under the 100% coverage gate.
for (const file of uncoveredShippedFiles(entries, coverageConfig.test.coverage.include)) fail(`shipped but not in the vitest coverage include: ${file}`);

// 4. Icons are real PNGs at the size their manifest key names (the store rejects stretched ones).
const iconSizes = new Map([...Object.entries(packagedManifest.icons), ...Object.entries(packagedManifest.action.default_icon)].map(([size, file]) => [`${file}@${size}`, [file, Number(size)]]));
for (const [file, size] of iconSizes.values()) {
  const path = join(UNPACKED, file);
  if (!existsSync(path)) continue;
  const png = readFileSync(path);
  const isPng = png.subarray(1, 4).toString("ascii") === "PNG";
  const [w, h] = isPng ? [png.readUInt32BE(16), png.readUInt32BE(20)] : [0, 0];
  if (w !== size || h !== size) fail(`${file} is ${isPng ? `${w}x${h}` : "not a PNG"}, manifest says ${size}x${size}`);
}

if (failures.length) {
  console.error(`Package check failed:\n  ${failures.join("\n  ")}`);
  // Never leave a bad build behind for EXT_DIR=dist/unpacked to pick up.
  rmSync("dist", { recursive: true, force: true });
  process.exit(1);
}
console.log(`Package OK: ${entries.length} files, version ${packagedManifest.version}, unpacked to ${UNPACKED}`);
