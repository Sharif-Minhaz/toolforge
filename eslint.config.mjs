import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
    ...nextVitals,
    ...nextTs,
    // Disable ESLint rules that conflict with Prettier. Must stay last.
    prettier,
    // Override default ignores of eslint-config-next.
    globalIgnores([
        // Default ignores of eslint-config-next:
        ".next/**",
        "out/**",
        "build/**",
        "next-env.d.ts",
        // Prisma Client is generated code, not ours to lint.
        "src/generated/**",
        // Written by scripts/build-sw-manifest.ts after `next build`.
        "public/sw-manifest.js",
        // The extension's bundle is build output (9 MB of other people's code).
        "packages/*/dist/**",
    ]),
]);

export default eslintConfig;
