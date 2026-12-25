// A page that did not open.
import { memo } from 'react'
import { type Screen } from './app-screens'
import { NotOpened } from './not-opened'
import { type Pages } from './use-app'

export const ErrorPage = memo(function ErrorPage({
  open,
  screen: { waiting },
}: Pages['error'] & { screen: Extract<Screen, { kind: 'error' }> }) {
  return (
    <NotOpened
      again={() => waiting && void open(waiting.load, waiting.options)}
    />
  )
})
