// Unmounts each story of the stories test inside one React act scope
// (#2866). Storybook's own teardown is `await act(() => unmount())`: its
// wrapper turns `IS_REACT_ACT_ENVIRONMENT` back off as soon as the
// synchronous call returns, and React reopens its act queue when the result
// is awaited, for a few tasks more. In that gap React is acting in an
// environment that says it is not, so anything that reaches it (a lazy piece
// of the unmounted story that finishes loading, for one) logs "The current
// testing environment is not configured to support act(...)", and the next
// story, whose run does the unmounting, fails for it.
import type { ReactRenderer } from '@storybook/react-vite'
import { act } from 'react'
import type { ProjectAnnotations } from 'storybook/internal/types'

type RenderToCanvas = NonNullable<
  ProjectAnnotations<ReactRenderer>['renderToCanvas']
>

const environment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}

/** Runs `teardown` in an act scope, with the flag on until React closes the
 * scope: Storybook's act, nested in it, no longer opens a queue of its own. */
async function inActScope(teardown: () => void | Promise<void>) {
  const previous = environment.IS_REACT_ACT_ENVIRONMENT
  environment.IS_REACT_ACT_ENVIRONMENT = true
  // React calls these two in the same step that closes the scope. A
  // `finally` after an `await` would run later, with the flag still on.
  const restore = () => {
    environment.IS_REACT_ACT_ENVIRONMENT = previous
  }
  await new Promise<void>((resolve, reject) => {
    void act(async () => {
      await teardown()
    }).then(
      () => {
        restore()
        resolve()
      },
      (error: unknown) => {
        restore()
        reject(error)
      },
    )
  })
}

/** Storybook's `renderToCanvas`, with its teardown in one act scope. */
export const withActTeardown =
  (renderToCanvas: RenderToCanvas): RenderToCanvas =>
  async (...args) => {
    const teardown = await renderToCanvas(...args)
    return teardown && (() => inActScope(teardown))
  }
