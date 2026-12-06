import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
        display: ["system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
      },
      colors: {
        ink: "#0b0c0f",
        leaf: "#ef3340",
        paper: "#f7f7f8",
        charcoal: "#17181d",
        signal: "#ef3340",
      },
      boxShadow: {
        soft: "0 20px 60px rgba(11, 12, 15, .12)",
      },
    },
  },
  plugins: [],
} satisfies Config;
