// Before the stories test (`src/platform/storybook/stories.browser.test.tsx`):
// the Storybook preview, with the app's styles, and each story unmounted in
// one act scope (`act-teardown.ts`).
import { setProjectAnnotations } from '@storybook/react-vite'
import { beforeAll } from 'vite-plus/test'
import { withActTeardown } from './act-teardown'
import preview from './preview'

const { renderToCanvas } = setProjectAnnotations(preview)
const annotations = setProjectAnnotations([
  preview,
  renderToCanvas ? { renderToCanvas: withActTeardown(renderToCanvas) } : {},
])
beforeAll(annotations.beforeAll)
