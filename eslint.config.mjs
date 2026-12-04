import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

export default [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "coverage/**",
      "next-env.d.ts",
      "*.config.mjs",
    ],
  },
  ...nextCoreWebVitals,
  {
    // The app intentionally fetches from Route Handlers inside effects (no client
    // data library). The new React compiler rule flags that pattern even when
    // state updates happen only after an awaited network response.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
    },
  },
];
