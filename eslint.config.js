"use strict";

module.exports = [
  {
    ignores: [
      ".build/**",
      "artifacts/**",
      "coverage/**",
      "data/cache/**",
      "data/downloads/**",
      "data/generated/**",
      "dist/**",
      "node_modules/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  {
    files: ["**/*.{cjs,js}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: {
        AbortSignal: "readonly",
        Buffer: "readonly",
        __dirname: "readonly",
        console: "readonly",
        fetch: "readonly",
        module: "readonly",
        process: "readonly",
        require: "readonly",
        structuredClone: "readonly",
      },
    },
    rules: {
      "no-constant-condition": "error",
      "no-duplicate-imports": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-useless-catch": "error",
      "prefer-const": "error",
    },
  },
  {
    files: ["**/*.mjs", "apps/web/**/*.js", "public/**/*.js"],
    languageOptions: {
      sourceType: "module",
      globals: {
        AbortSignal: "readonly",
        Buffer: "readonly",
        console: "readonly",
        document: "readonly",
        fetch: "readonly",
        localStorage: "readonly",
        navigator: "readonly",
        process: "readonly",
        structuredClone: "readonly",
        window: "readonly",
      },
    },
  },
  {
    files: ["**/*.config.mjs", "vite.config.mjs"],
    languageOptions: {
      sourceType: "module",
    },
  },
];
