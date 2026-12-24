import type { StorybookConfig } from '@storybook/react-vite'

const config: StorybookConfig = {
  // Each story lives next to its piece (ADR 0008): the design system's and
  // the site's screens in `src/ui/`, the phone's and the TV's in
  // `packages/finder/` (#2722).
  stories: [
    '../src/ui/**/*.stories.tsx',
    '../../packages/finder/**/*.stories.tsx',
  ],
  // The Avatar gallery (#1951) at the address the app serves it.
  staticDirs: [{ from: '../src/ui/avatars', to: '/avatares' }],
  framework: {
    name: '@storybook/react-vite',
    // The app's `vite.config.ts` builds TanStack Start and nitro, and
    // neither knows how to serve a story. Storybook reads its own.
    options: { builder: { viteConfigPath: '.storybook/vite.config.ts' } },
  },
}

export default config
