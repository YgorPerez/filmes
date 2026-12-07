import { defineConfig } from 'vite-plus'

// `pnpm build`'s third bundle: the engine's admin worker (#1032), with the
// engine and everything it imports, in one file beside the server's entry,
// `.output/server/admin-worker.mjs`, which the image carries with the
// server (`Dockerfile`). The app runs `evaluate` and the replay of the
// Sessions in it (`src/platform/engine.ts`), off its event loop.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: '../packages/engine/src/evaluation/admin-worker.ts',
    outDir: '.output/server',
    // The server is already there: nitro built it just before.
    emptyOutDir: false,
    target: 'node24',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'admin-worker.mjs' } },
  },
})
