// Writes the Android theme from theme.ts (#1949):
// node packages/finder/theme-resources.ts
import { writeFileSync } from 'node:fs'
import { themeResources } from './theme.ts'

writeFileSync(
  new URL('android/src/main/res/values/finder_theme.xml', import.meta.url),
  themeResources(),
)
