import js from "@eslint/js";
import globals from "globals";
import importPlugin from "eslint-plugin-import";

export default [
  {
    ignores: ["node_modules/**", "coverage/**", "dist/**", "frontend/**"],
  },

  {
    files: ["**/*.js"],

    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.node,
      },
    },

    plugins: {
      import: importPlugin,
    },

    rules: {
      ...js.configs.recommended.rules,

      // Catch incorrect imports and exports
      "import/named": "error",
      "import/default": "error",
      "import/no-unresolved": ["error", { ignore: ["^vitest/"] }],
      "import/extensions": [
        "error",
        "always",
        {
          js: "always",
          ignorePackages: true,
        },
      ],

      // Catch unused variables
      "no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],

      // Code quality
      "no-undef": "error",
      "no-unreachable": "error",
      "no-redeclare": "error",
    },
  },

  // k6 scripts run inside k6 (Go), not Node: k6/* modules and k6 globals.
  {
    files: ["**/*.k6.js"],
    languageOptions: {
      globals: { __ENV: "readonly", __VU: "readonly", open: "readonly" },
    },
    rules: {
      "import/no-unresolved": ["error", { ignore: ["^k6"] }],
    },
  },
];
