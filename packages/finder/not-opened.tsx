// A page or a list that did not open (#3170, spec #3166 D16 and D17), the same words as the site.
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
} from 'react'
import { Text } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { body } from './cinema'
import { isOnline, whenBack } from './connection'
import { PageTitle } from './page-parts'
import { NOT_OPENED } from './page-read'

/** Where she goes from a page that did not open; `downloads`, which needs no
 * connection, only where the page has it. */
export const WaysOut = createContext<{
  home: () => void
  downloads?: () => void
}>({ home: () => undefined })

/** Reads again when the connection returns. */
function useConnectionBack(waiting: boolean, again: () => void) {
  const read = useEffectEvent(again)
  useEffect(() => (waiting ? whenBack(() => read()) : undefined), [waiting])
}

/** In place of the page: the one way out, or, with no connection, what still
 * works until it returns and the page opens by `again`. */
export function NotOpened({ again }: { again: () => void }) {
  const { home, downloads } = use(WaysOut)
  const [offline] = useState(() => !isOnline())
  useConnectionBack(offline, again)
  if (!offline)
    return (
      <>
        <PageTitle alert>{NOT_OPENED.title}</PageTitle>
        <Choice primary preferred onPress={home}>
          <Text className={primaryLabel}>{NOT_OPENED.home}</Text>
        </Choice>
      </>
    )
  return (
    <>
      <PageTitle alert>Sem conexão</PageTitle>
      <Text className={body}>
        A página abre sozinha quando a conexão voltar.
      </Text>
      {downloads && (
        <Choice preferred onPress={downloads}>
          <Text className={label}>Downloads</Text>
        </Choice>
      )}
    </>
  )
}

/** A part of an open page that did not come: a line in its place, and with no
 * connection it is read again when that returns. */
export function PartNotOpened({
  again,
  children,
}: {
  again: () => void
  children: ReactNode
}) {
  const [offline] = useState(() => !isOnline())
  useConnectionBack(offline, again)
  return (
    <Text accessibilityRole="alert" className={body}>
      {children}
    </Text>
  )
}
