import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: ["node_modules/", "coverage/", "dist/", "vendor/", ".dfwsc/", ".opencode/", ".claude/", ".codex/", ".agents/", "*.zip"]
  },
  js.configs.recommended,
  {
    // Extension pages: the popup and its modules run in a window.
    files: ["*.js"],
    ignores: ["background.js", "*.config.js"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.browser, ...globals.webextensions }
    }
  },
  {
    // The service worker has no document, window or localStorage.
    files: ["background.js"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.serviceworker, ...globals.webextensions }
    }
  },
  {
    // Rules for all shipped extension code. The popup builds DOM with textContent, never innerHTML.
    files: ["*.js"],
    ignores: ["*.config.js"],
    rules: {
      "no-unused-vars": ["error", { caughtErrors: "none" }],
      eqeqeq: "error",
      "prefer-const": "error",
      "no-var": "error",
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "Use textContent or DOM methods; the popup avoids innerHTML." },
        { property: "outerHTML", message: "Use textContent or DOM methods; the popup avoids outerHTML." }
      ]
    }
  },
  {
    // Dev tooling and tests run in Node.
    files: ["scripts/**/*.mjs", "store/scripts/**/*.mjs", "tests/**/*.{js,mjs}", "*.config.js"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: { ...globals.node, ...globals.browser, ...globals.webextensions }
    }
  }
];
