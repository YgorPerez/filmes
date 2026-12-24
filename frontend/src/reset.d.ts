// ts-reset: `JSON.parse` and `.json()` give `unknown`, `.filter(Boolean)`
// drops `undefined`, `includes` accepts any value of the list.
import '@total-typescript/ts-reset'

interface ImportMetaEnv {
  readonly FINDER_BUILD: string
  /** The commit of this build, after its time (`vite.config.ts`). */
  readonly FINDER_VERSION: string
  /** The extension's ID in the Chrome Web Store (`vite.config.ts`). */
  readonly FINDER_EXTENSION: string
  /** The browser bar's colour, the token `logo-shade` (`vite.config.ts`). */
  readonly FINDER_THEME_COLOR: string
}
