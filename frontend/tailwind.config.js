import forms from "@tailwindcss/forms";
import containerQueries from "@tailwindcss/container-queries";

// theme.extend copied from the Stitch screens (docs/design/seatline ui/*/code.html).
// Only the COLORS changed: each token is a CSS variable (src/theme/tokens.css),
// so the same class (bg-surface-card) is right in light AND dark.
/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: "rgb(var(--primary) / <alpha-value>)",
        "on-primary": "rgb(var(--on-primary) / <alpha-value>)",
        "primary-hover": "rgb(var(--primary-hover) / <alpha-value>)",
        "primary-container": "rgb(var(--primary-container) / <alpha-value>)",
        "on-primary-container":
          "rgb(var(--on-primary-container) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        "on-surface": "rgb(var(--on-surface) / <alpha-value>)",
        "surface-card": "rgb(var(--surface-card) / <alpha-value>)",
        "on-surface-card": "rgb(var(--on-surface-card) / <alpha-value>)",
        "surface-muted": "rgb(var(--surface-muted) / <alpha-value>)",
        "on-surface-variant": "rgb(var(--on-surface-variant) / <alpha-value>)",
        outline: "rgb(var(--outline) / <alpha-value>)",
        "outline-variant": "rgb(var(--outline-variant) / <alpha-value>)",
        "seat-held": "rgb(var(--seat-held) / <alpha-value>)",
        "on-seat-held": "rgb(var(--on-seat-held) / <alpha-value>)",
        "seat-held-container":
          "rgb(var(--seat-held-container) / <alpha-value>)",
        "on-seat-held-container":
          "rgb(var(--on-seat-held-container) / <alpha-value>)",
        "seat-sold": "rgb(var(--seat-sold) / <alpha-value>)",
        "on-seat-sold": "rgb(var(--on-seat-sold) / <alpha-value>)",
        "seat-sold-container":
          "rgb(var(--seat-sold-container) / <alpha-value>)",
        "on-seat-sold-container":
          "rgb(var(--on-seat-sold-container) / <alpha-value>)",
        error: "rgb(var(--error) / <alpha-value>)",
        "on-error": "rgb(var(--on-error) / <alpha-value>)",
        "error-container": "rgb(var(--error-container) / <alpha-value>)",
        "on-error-container": "rgb(var(--on-error-container) / <alpha-value>)",
        success: "rgb(var(--success) / <alpha-value>)",
        "on-success": "rgb(var(--on-success) / <alpha-value>)",
      },
      borderRadius: {
        sm: "6px",
        DEFAULT: "10px",
        md: "10px",
        lg: "14px",
        full: "9999px",
      },
      spacing: {
        "gutter-xs": "4px",
        "gutter-sm": "8px",
        "gutter-md": "16px",
        "gutter-lg": "24px",
        "gutter-xl": "32px",
        section: "48px",
        "page-margin": "32px",
      },
      fontFamily: {
        display: ['"Inter"', "sans-serif"],
        headline: ['"Inter"', "sans-serif"],
        title: ['"Inter"', "sans-serif"],
        body: ['"Inter"', "sans-serif"],
        label: ['"Inter"', "sans-serif"],
        mono: ['"Spline Sans Mono"', "monospace"],
      },
      fontSize: {
        "display-lg": [
          "36px",
          { lineHeight: "44px", letterSpacing: "-0.75px", fontWeight: "700" },
        ],
        "display-lg-mobile": [
          "28px",
          { lineHeight: "36px", letterSpacing: "-0.5px", fontWeight: "700" },
        ],
        "headline-lg": [
          "28px",
          { lineHeight: "36px", letterSpacing: "-0.4px", fontWeight: "600" },
        ],
        "headline-md": [
          "20px",
          { lineHeight: "28px", letterSpacing: "-0.2px", fontWeight: "600" },
        ],
        "title-md": [
          "16px",
          { lineHeight: "24px", letterSpacing: "-0.1px", fontWeight: "600" },
        ],
        "body-md": [
          "15px",
          { lineHeight: "24px", letterSpacing: "0px", fontWeight: "400" },
        ],
        "body-sm": [
          "13px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "400" },
        ],
        "label-lg": [
          "14px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "600" },
        ],
        "label-sm": [
          "12px",
          { lineHeight: "16px", letterSpacing: "0.2px", fontWeight: "500" },
        ],
        "mono-lg": [
          "18px",
          { lineHeight: "24px", letterSpacing: "-0.2px", fontWeight: "600" },
        ],
        "mono-md": [
          "14px",
          { lineHeight: "20px", letterSpacing: "0px", fontWeight: "500" },
        ],
        "mono-sm": [
          "12px",
          { lineHeight: "16px", letterSpacing: "0px", fontWeight: "500" },
        ],
      },
      transitionDuration: {
        "state-change": "120ms",
        "surface-enter": "200ms",
      },
      transitionDelay: {
        "state-change": "0ms",
        "surface-enter": "0ms",
      },
      transitionTimingFunction: {
        "state-change": "ease-out",
        "surface-enter": "cubic-bezier(0.2, 0, 0, 1)",
      },
    },
  },
  plugins: [forms, containerQueries],
};
