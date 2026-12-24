// A page that did not open.
import { type Screen } from './app-screens'
import { NotOpened } from './not-opened'
import { type App } from './use-app'

export function errorPage(
  { open }: App,
  { waiting }: Extract<Screen, { kind: 'error' }>,
) {
  return (
    <NotOpened
      again={() => waiting && void open(waiting.load, waiting.options)}
    />
  )
}
