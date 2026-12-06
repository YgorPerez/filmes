import { defineConfig } from 'vite-plus'

// `pnpm build`'s second bundle: `scripts/data-store.ts` with the engine and
// everything it imports, in one file at `.output/ops/data-store.mjs`, which
// the image carries (`Dockerfile`). The cutover to users.sqlite runs it in
// the live image on the VPS (`scripts/deploy-plan.ts`, #483), where there is
// no checkout and no `pnpm install`.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'scripts/data-store.ts',
    outDir: '.output/ops',
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'data-store.mjs' } },
  },
})
