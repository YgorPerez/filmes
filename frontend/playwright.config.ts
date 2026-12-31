// The app in the browser, over the build's SSR server (`pnpm build`), as it
// goes to production, with a stand-in for Google (`e2e/fake-google.ts`) and
// the engine's fixture: the fixture's Pessoas in English (Bruno and Vera are
// Donos, Iara is not), the English config and the database the engine's `rebuild` builds
// from `tests/fixture`. `pnpm e2e` builds once and starts the stand-in
// (`e2e/run.ts`); each e2e file's server, over a copy of its own, starts with
// its first test (`e2e/servers.ts`). The files end in `.e2e.ts`, so Vitest
// leaves them alone.

import { availableParallelism } from 'node:os'
import { defineConfig, devices } from '@playwright/test'
import { imageRules } from './e2e/image-host.ts'
import { E2E_FILES } from './e2e/servers.ts'
import { localWorkers } from '../scripts/local-workers.ts'

const images = imageRules()

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/run.ts',
  // Only the files of `E2E_SPECS`: a positional `shows.e2e.ts` is a
  // substring filter that would also run `household-shows.e2e.ts`.
  testMatch: E2E_FILES.map((file) => `**/${file}`),
  fullyParallel: true,
  // A Chrome and an app server each; Playwright's half of the cores at most.
  workers: localWorkers(
    1.5,
    Math.max(1, Math.floor(availableParallelism() / 2)),
  ),
  // In CI, `.github/scripts/run-tests.ts` runs a failing test again, alone, on
  // a clean server and with a trace, and says which ones were flaky (#2999).
  retries: 0,
  reporter: 'list',
  // `baseURL` is each file's server, from `test` in `e2e/support.ts`.
  use: {
    // The Chrome installed on the machine; GitHub's ubuntu image has it too.
    channel: 'chrome',
    screenshot: 'only-on-failure',
    // The home's hero asks YouTube for its trailer (#2971): no test does.
    launchOptions: {
      // Nor does a login of a connected service leave for the real one: a
      // redirect skips `page.route` (#4196).
      args: [
        `--host-resolver-rules=${[
          'MAP www.youtube-nocookie.com ~NOTFOUND',
          'MAP *.trakt.tv ~NOTFOUND',
          'MAP trakt.tv ~NOTFOUND',
          'MAP *.simkl.com ~NOTFOUND',
          'MAP simkl.com ~NOTFOUND',
          'MAP kitsu.app ~NOTFOUND',
          'MAP kitsu.io ~NOTFOUND',
          'MAP *.anilist.co ~NOTFOUND',
          'MAP anilist.co ~NOTFOUND',
          'MAP *.myanimelist.net ~NOTFOUND',
          'MAP myanimelist.net ~NOTFOUND',
          ...images.rules,
        ].join(', ')}`,
        ...images.args,
      ],
    },
  },
  projects: [
    {
      name: 'mobile',
      // The phone runs only the tests whose assertions depend on its layout
      // (the bottom tabs, a sheet, a sticky bar, the swipe, a capture at
      // 390), tagged `@layout`; `E2E_ALL_MOBILE=1` runs it on every test,
      // as the night does (#1193).
      grep: process.env.E2E_ALL_MOBILE === '1' ? undefined : /@layout/u,
      use: { ...devices['Pixel 7'], channel: 'chrome' },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
})
