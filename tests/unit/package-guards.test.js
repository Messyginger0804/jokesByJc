import { describe, expect, it } from "vitest";
import { changelogVersion, htmlReferences, importedModules, referencedAssets, submissionVersion, uncoveredShippedFiles } from "../../scripts/package-guards.mjs";

describe("uncoveredShippedFiles", () => {
  const include = ["background.js", "popup.js"];

  it("reports a shipped first-party .js file missing from the coverage include", () => {
    expect(uncoveredShippedFiles(["background.js", "storage.js", "popup.html"], include)).toEqual(["storage.js"]);
  });

  it("ignores vendor files, non-JS files and covered files", () => {
    expect(uncoveredShippedFiles(["vendor/confetti.js", "styles.css", "popup.js"], include)).toEqual([]);
  });
});

describe("referencedAssets", () => {
  it("finds CSS url() paths relative to the stylesheet and skips data, http and fragment urls", () => {
    const css = '.a{background:url(images/a.png)}.b{background:url("x/b.svg?v=1")}.c{background:url(data:image/png;base64,AA)}.d{background:url(https://e.com/f.png)}.e{filter:url(#f)}';
    expect([...referencedAssets("styles.css", css)]).toEqual(["images/a.png", "x/b.svg"]);
    expect([...referencedAssets("css/site.css", ".a{background:url(a.png)}")]).toEqual(["css/a.png"]);
  });

  it("finds quoted images/ paths in JS and HTML but not templated ones", () => {
    const js = 'const a = "images/lol.png"; const b = `./images/cool.png`; const c = `images/${name}.png`;';
    expect([...referencedAssets("popup.js", js)]).toEqual(["images/lol.png", "images/cool.png"]);
    expect([...referencedAssets("popup.html", '<img src="images/intro.png" />')]).toEqual(["images/intro.png"]);
  });
});

describe("importedModules", () => {
  it("finds relative specifiers in double quotes, single quotes, side-effect imports and dynamic imports", () => {
    const js = [
      'import { a } from "./a.js";',
      "import { b } from './b.js';",
      'import "./side.js";',
      "import './side2.js';",
      "const c = await import('./c.js');",
      'const d = await import("./d.js");',
      "export * from './e.js';"
    ].join("\n");
    expect([...importedModules("popup.js", js)].sort()).toEqual(["a.js", "b.js", "c.js", "d.js", "e.js", "side.js", "side2.js"]);
  });

  it("resolves against the importing file and skips bare and absolute specifiers", () => {
    const js = "import x from 'lib/x.js'; import y from './y.js'; import z from 'https://e.com/z.js';";
    expect([...importedModules("src/main.js", js)]).toEqual(["src/y.js"]);
  });
});

describe("importedModules: look-alikes", () => {
  it("ignores calls and identifiers that merely end in from or import", () => {
    const js = ['const a = Array.from("./orphan.js");', "reimport('./b.js');", 'xfrom "./c.js";', "myimport './d.js';", "const e = obj.import('./e.js');"].join("\n");
    expect([...importedModules("popup.js", js)]).toEqual([]);
  });

  it("still finds real imports next to look-alikes", () => {
    const js = 'Array.from("./orphan.js");\nimport { x } from "./real.js";\nimport("./dyn.js");\nimport"./tight.js";';
    expect([...importedModules("popup.js", js)].sort()).toEqual(["dyn.js", "real.js", "tight.js"]);
  });
});

describe("htmlReferences", () => {
  it("finds src and href values in double or single quotes and skips http urls", () => {
    const html = '<script src="a.js"></script><link href=\'b.css\'><img src="https://e.com/c.png"><a href="http://e.com">';
    expect([...htmlReferences(html)]).toEqual(["a.js", "b.css"]);
  });
});

describe("changelogVersion", () => {
  it("returns the version of the newest (first) entry heading", () => {
    expect(changelogVersion("# Changelog\n\nIntro.\n\n## 4.5\n\n- a\n\n## 4.4\n\n- b\n")).toBe("4.5");
    expect(changelogVersion("## v4.10.1 - 2026-12-01\n## 4.9")).toBe("4.10.1");
  });

  it("returns undefined when there is no entry heading", () => {
    expect(changelogVersion("# Changelog\n\nNothing yet.\n")).toBeUndefined();
  });
});

describe("submissionVersion", () => {
  it("reads the version from the title line", () => {
    expect(submissionVersion("# Chrome Web Store submission: Jokes By JC v4.5\n\nBody v1.0")).toBe("4.5");
  });

  it("returns undefined when the title has no version", () => {
    expect(submissionVersion("# Chrome Web Store submission\n")).toBeUndefined();
  });
});
