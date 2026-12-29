import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";

// Theme rule (section 4): components use token classes only. A hex color or a
// "dark:" color class in JSX would break one of the two themes.
const themeRules = {
  "no-restricted-syntax": [
    "error",
    {
      selector: "Literal[value=/#[0-9a-fA-F]{3,8}\\b/]",
      message:
        "No hex colors: use a token class (bg-surface-card, text-primary...).",
    },
    {
      selector: "TemplateElement[value.raw=/#[0-9a-fA-F]{3,8}\\b/]",
      message:
        "No hex colors: use a token class (bg-surface-card, text-primary...).",
    },
    {
      selector:
        "Literal[value=/\\bdark:(bg|text|border|ring|fill|stroke|from|to|via|outline|divide|placeholder|decoration|shadow)-/]",
      message:
        "No dark: color classes: the tokens already switch with the theme.",
    },
  ],
};

export default [
  { ignores: ["dist/**", "coverage/**"] },
  {
    files: ["**/*.{js,jsx}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...js.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      // context files export their hook next to the provider; style helpers
      // live next to their component
      "react-refresh/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
          allowExportNames: [
            "useAuth",
            "useTheme",
            "useToast",
            "ME_KEY",
            "buttonClasses",
            "pageWindow",
          ],
        },
      ],
      // Capitalised names are JSX components (used as <Tag />, which core
      // no-unused-vars cannot see without eslint-plugin-react).
      "no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^(_|[A-Z])",
          varsIgnorePattern: "^[A-Z_]",
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  { files: ["src/**/*.{js,jsx}"], rules: themeRules },
  {
    files: ["*.config.js", "src/test/**", "**/*.test.{js,jsx}"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    // tests assert real values (e.g. the meta theme-color) and export helpers
    rules: {
      "no-restricted-syntax": "off",
      "react-refresh/only-export-components": "off",
    },
  },
];
