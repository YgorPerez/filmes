# The phone and the TV style with the site's Tailwind, through uniwind

Map #2146 follows the T3 Code model: the site, the Android phone and the Android TV keep their own UI and share logic, page content and styling. Until #2150 the React Native screens in `packages/finder` styled themselves with style objects built from `theme.ts`, a hand-kept copy of `frontend/src/ui/ds/tokens.css`. A change to a token or a component's look had to be made twice, and the phone drifted from the site.

## Decision

- **uniwind gives React Native the site's Tailwind classes.** As in T3 Code's mobile app (`apps/mobile`), `packages/finder/metro.config.cjs` wraps the Metro config in `withUniwindConfig`, with `global.css` as the entry (since #2754 Expo's Metro config, with `isTV: true` for the `tv:` variants, ADR 0019), and the native screens write `className="text-body-l text-fg-2"`, `bg-sunken`, `rounded-md`, `focus:border-fg`. uniwind compiles the classes to React Native styles at build time. A `style` prop still overrides a class.
- **The theme is generated from tokens.css, never copied.** `node packages/finder/theme-resources.ts` reads the light palette from `@theme static` and the dark room with the `theme-dark` values on top and writes three files: `uniwind-theme.gen.css` (the colours, radii and font families as Tailwind theme variables, and each `text-*` size as a `@utility` with its line height in pixels and the font file of its weight), `theme.gen.ts` (the same values for code that needs a number, through `theme.ts`) and `modules/finder-device/android/src/main/res/values/finder_theme.xml` (the Kotlin playback chrome). `theme.test.ts` fails when one of them is stale.
- **A viewer can choose the theme on phone and web (#2345).** The catalog, title pages, player and TV stay dark. The other screens use the active profile's preference or the system setting. On the phone, `Palette` supplies the generated light colors through Uniwind scoped variables and `useColors` for native controls. The default palette and Kotlin playback resources stay dark.
- **The class names are the site's.** A colour is `--color-*` of tokens.css with the defaults cleared, so `text-fg-2` means the same on the web and in the app, and a colour that is not a token does not exist on the phone either.
- **The shared primitives are classes.** The text styles (`ink`, `muted`, `heading`, `body`, `alert`, `label`, `link`, `codeStyle`) are class strings, and `Choice` (button, chip, card) draws its fill, padding, radius, focus ring and pressed state with classes. New native UI uses classes. A value that depends on runtime state, like the TV's larger type, can stay a `style`.

## Why

One source for the tokens and one vocabulary for the look is what makes a style change land on web, phone and TV together. uniwind is what T3 Code uses: Tailwind 4, build-time styles with no runtime parser, `focus:` and `active:` from `Pressable`'s state (which the TV's D-pad needs), and bare React Native support, so it worked with react-native-tvos and our own Metro resolver without Expo; since #2754 it wraps Expo's Metro config, as in T3 Code (ADR 0019). Generating the theme, instead of importing tokens.css, leaves out what React Native cannot read (`env()`, keyframes, the sheet's CSS) and turns the web's unitless line heights and weights into the pixel heights and font files Android needs.

## Consequences

- A token changes in `tokens.css` only; then run `node packages/finder/theme-resources.ts` and commit the three generated files.
- uniwind 1.14 serializes a font family whose part after a hyphen is a number (`archivo-latin-500`) as arithmetic. The APK's Archivo files are named by role (`archivo-regular`, `archivo-strong`, `archivo-title`): `modules/finder-device/android/build.gradle` renames them when it copies them from `frontend/src/fonts`, and the Kotlin chrome uses the same names.
- Tailwind scans `packages/finder` for classes from `global.css`. A class built at runtime from pieces is not generated: write each class whole somewhere in the source.
- The web still renders the shared screens (`screens.tsx`, `posters.tsx`) through react-native-web and its own Tailwind; those files keep the `platform.tsx` and `platform.native.tsx` split.
