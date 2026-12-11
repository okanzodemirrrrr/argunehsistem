import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Sayfalar veriyi istemcide, effect içinde Supabase'den çeker (RLS oturuma bağlı); bilinçli tercih.
      "react-hooks/set-state-in-effect": "off",
      // Giriş/çıkışta oturum çerezlerinin tazelenmesi için tam sayfa yönlendirme bilinçli.
      "@next/next/no-location-assign-relative-destination": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
