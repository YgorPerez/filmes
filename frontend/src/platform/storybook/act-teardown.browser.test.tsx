// A story's teardown in the stories test (#2866,
// `.storybook/act-teardown.ts`). Storybook unmounts a story as the next one
// starts, so what the old story leaves behind lands on the next one's
// console.
import { composeStory } from '@storybook/react-vite'
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vite-plus/test'

afterEach(() => vi.restoreAllMocks())

const Next = composeStory({ render: () => <p>next</p> }, { title: 'Next' })

/** Runs `task` in the first task after it unmounts. */
function OnUnmount({ task }: { task: () => void }) {
  useEffect(
    () => () => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => {
        port1.close()
        task()
      }
      port2.postMessage(null)
    },
    [task],
  )
  return null
}

/** Logs an error as it unmounts. */
function BrokenCleanup() {
  useEffect(() => () => console.error('broken cleanup'), [])
  return null
}

it('a piece that finishes loading as its story unmounts leaves the console clean', async () => {
  const errors = vi.spyOn(console, 'error')
  const piece = Promise.withResolvers<{ default: () => ReactNode }>()
  const Piece = lazy(() => piece.promise)
  const Loading = composeStory(
    {
      render: () => (
        <>
          <OnUnmount
            task={() => piece.resolve({ default: () => <p>late</p> })}
          />
          <Suspense fallback={<p>loading</p>}>
            <Piece />
          </Suspense>
        </>
      ),
    },
    { title: 'Loading' },
  )

  await Loading.run()
  await Next.run()

  await piece.promise
  expect(errors.mock.calls).toEqual([])
})

it('an error logged as a story unmounts still reaches the console', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const Failing = composeStory(
    { render: () => <BrokenCleanup /> },
    { title: 'Failing' },
  )

  await Failing.run()
  await Next.run()

  expect(errors.mock.calls).toEqual([['broken cleanup']])
})
