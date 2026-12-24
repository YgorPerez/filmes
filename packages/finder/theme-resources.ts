// Writes the app's theme from the site's tokens (#1949, #2150):
// node packages/finder/theme-resources.ts
import { readFileSync, writeFileSync } from 'node:fs'
import {
  readTokens,
  shadcnWebTheme,
  tokensModule,
  uniwindTheme,
} from './theme-tokens.ts'

const at = (path: string) => new URL(path, import.meta.url)
const tokens = readTokens(
  readFileSync(at('../../frontend/src/ui/ds/tokens.css'), 'utf8'),
)
writeFileSync(at('theme.gen.ts'), tokensModule(tokens))
writeFileSync(at('uniwind-theme.gen.css'), uniwindTheme(tokens))
// The web's shadcn names over the same tokens (#2747), for `src/styles.css`.
writeFileSync(
  at('../../frontend/src/ui/shadcn/theme.gen.css'),
  shadcnWebTheme(),
)
// The Android resources come from theme.ts, which reads theme.gen.ts: a new
// process sees the file just written.
const { themeResources } = await import('./theme.ts')
writeFileSync(
  at('modules/finder-device/android/src/main/res/values/finder_theme.xml'),
  themeResources(),
)
