import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

/** Next.js's recommended rules plus its TypeScript set. Generated and vendored files are not linted. */
const config = [
  { ignores: [".next/**", "node_modules/**", "public/maplibre/**", ".sandbox/**", "next-env.d.ts", "prisma/migrations/**", "coverage/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // Prisma and test fixtures occasionally need an explicit, commented escape hatch; `any` never should.
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
];

export default config;
