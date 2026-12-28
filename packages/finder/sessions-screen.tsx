import { NotOpened } from './not-opened'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { useCallback, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { ASK_FILM } from './ask-words'
import { alert, body } from './cinema'
import type { SessionAccess } from './session-access'
import {
  openFirst,
  SESSION_LIST,
  toTell,
  type SessionRow,
} from './session-list'
import { SessionRows } from './session-rows'
import { Busy, useRead, useVisit } from './social-parts'
import type { TellForm } from './tell'
import { TellScreen } from './tell-session'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'
import { usePageBack } from './use-page-back'

// The Sessões on the phone and the TV (#2172, map #2146): the way to O que
// assistir? (`ask-screen.tsx`), a notice that counts the ones to tell and opens
// them (#2981), every Sessão by its posters, and the way in with a Código.

export type SessionsScreenProps = {
  enter: () => void
  tv: boolean
  access: SessionAccess
  /** Opens O que assistir?. */
  ask: () => void
  back: () => void
  open: (id: string) => void
  /** Another each time she comes to the tab: the list is read again. */
  visit?: number
}

export function SessionsScreen({
  access,
  tv,
  ask,
  back,
  enter,
  open,
  visit,
}: SessionsScreenProps) {
  const read = useCallback(
    async () => openFirst((await access.sessions()).map((s) => s.row)),
    [access],
  )
  const list = useRead(read)
  useVisit(visit, list.revisit)
  const [telling, tell] = useState(false)
  /** She came back from the ones to tell, with some left: the TV's remote is on
   * the notice she left (#4881). */
  const [fromNotice, setFromNotice] = useState(false)
  const rows = typeof list.value === 'string' ? [] : list.value
  if (telling)
    return (
      <ToTell
        access={access}
        tv={tv}
        rows={toTell(rows)}
        told={list.reload}
        close={() => {
          setFromNotice(toTell(rows).length > 0)
          tell(false)
        }}
      />
    )
  if (list.value === 'failed' || list.value === 'missing')
    return <NotOpened again={list.again} />
  const notice = SESSION_LIST.notice(toTell(rows).length)
  const focusNotice = fromNotice && !!notice
  return (
    <ScrollView
      // The app's frame gives the margin; the ring needs its room (#2709).
      className="-mx-5"
      contentContainerClassName="gap-4 px-5 py-1"
    >
      {/* The phone has it as a tab, with nowhere to go back to. */}
      {tv && <BackLink preferred={false} label="Início" onPress={back} />}
      <PageTitle>{SESSION_LIST.title}</PageTitle>
      <Button
        variant="primary"
        focusable
        hasTVPreferredFocus={!focusNotice}
        onPress={ask}
      >
        <Words>+ {ASK_FILM.title}</Words>
      </Button>
      {notice && (
        <ListRow
          title={notice}
          preferred={focusNotice}
          onPress={() => tell(true)}
        />
      )}
      {list.value === 'busy' ? (
        <Busy />
      ) : rows.length === 0 ? (
        <Text className={body}>{SESSION_LIST.empty}</Text>
      ) : (
        <SessionRows rows={rows} tv={tv} open={open} />
      )}
      <Choice onPress={enter}>
        <Text className={label}>Tenho um código de Sessão</Text>
      </Choice>
    </ScrollView>
  )
}

/** What the notice opens: the Sessões still to tell, each a tap from Contar
 * como foi. */
function ToTell({
  access,
  tv,
  rows,
  told,
  close,
}: {
  access: SessionAccess
  tv: boolean
  rows: readonly SessionRow[]
  /** One was told: the list is read again. */
  told: () => void
  close: () => void
}) {
  const [telling, setTelling] = useState<{ id: string; form: TellForm }>()
  const [failed, fail] = useState(false)
  const leave = () => (telling ? setTelling(undefined) : close())
  usePageBack(true, leave)
  const open = (id: string) => {
    fail(false)
    access.form(id).then(
      (form) => setTelling({ id, form }),
      () => fail(true),
    )
  }
  if (telling)
    return (
      <Telling
        access={access}
        tv={tv}
        {...telling}
        back={leave}
        done={() => {
          setTelling(undefined)
          told()
        }}
      />
    )
  return (
    <ScrollView className="-mx-5" contentContainerClassName="gap-4 px-5 py-1">
      <BackLink
        preferred={rows.length === 0}
        label={SESSION_LIST.title}
        onPress={leave}
      />
      <PageTitle>{SESSION_LIST.toTell}</PageTitle>
      {failed && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para abrir. Confira a conexão e tente de novo.
        </Text>
      )}
      {rows.length === 0 && (
        <Text className={body}>{SESSION_LIST.allTold}</Text>
      )}
      <SessionRows rows={rows} tv={tv} open={open} telling />
    </ScrollView>
  )
}

/** Contar como foi of one of them, over their list. */
function Telling({
  access,
  tv,
  id,
  form,
  back,
  done,
}: {
  access: SessionAccess
  tv: boolean
  id: string
  form: TellForm
  back: () => void
  done: () => void
}) {
  return (
    <View className="gap-4 py-1">
      <BackLink preferred={false} label={SESSION_LIST.toTell} onPress={back} />
      <TellScreen
        access={access}
        session={id}
        form={form}
        television={tv}
        done={done}
      />
    </View>
  )
}
