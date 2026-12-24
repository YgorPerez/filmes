import { useCallback, useState } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { PartNotOpened } from './not-opened'
import { Choice, label } from './access'
import {
  Mood,
  MoreRow,
  Question,
  refusalAt,
  Time,
  useRefusal,
} from './ask-parts'
import { EDIT_REQUEST, kindLine } from './ask-words'
import { body } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import {
  askedKind,
  guideFields,
  picksOf,
  type AskedRequest,
  type Picks,
} from './request-guide'
import type { GuideRead } from './request-sheet'
import type { SessionAccess } from './session-access'
import { joinNames, type SessionView } from './session-view'
import { Busy, Failed, Field, useRead } from './social-parts'
import { Text as Words } from './ui/text'
import { BarRoom } from './viewport-root'

// Editar o pedido on the phone and the TV (#2980, map #2937 D28): O que
// assistir?'s screen (`ask-screen.tsx`), filled with the current request of the
// open Sessão. What she sees is the whole request: what she takes off is off.

type Props = {
  view: SessionView
  editor: NonNullable<SessionView['editor']>
  access: SessionAccess
  tv: boolean
  /** The list was redone: read it again. */
  saved: () => Promise<void>
}

/** The request as she left it; none, as the Sessão has it. */
type Draft = { picks: Picks; words: string; preset?: string }

export function RequestEditor(props: Props) {
  const [open, show] = useState(false)
  const [draft, keep] = useState<Draft>()
  const close = () => show(false)
  return (
    <>
      <Choice onPress={() => show(true)}>
        <Text className={label}>{EDIT_REQUEST.open}</Text>
      </Choice>
      {open && (
        <Modal onRequestClose={close}>
          <BarRoom className="bg-canvas">
            <ScrollView
              className="bg-canvas"
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-6 p-6"
            >
              <View className="gap-4">
                <BackLink label="Voltar ao Cartaz" onPress={close} />
                <View className="gap-1">
                  <PageTitle>{EDIT_REQUEST.title}</PageTitle>
                  <Text className={body}>{EDIT_REQUEST.lead}</Text>
                </View>
              </View>
              <Asked {...props} draft={draft} keep={keep} close={close} />
            </ScrollView>
          </BarRoom>
        </Modal>
      )}
    </>
  )
}

type Filling = Props & {
  draft: Draft | undefined
  keep: (draft: Draft | undefined) => void
  close: () => void
}

/** The form, once the current request and the guide are here. */
function Asked(props: Filling) {
  const { access, view } = props
  const menu = useRead(access.guide)
  const asked = useRead(
    useCallback(() => access.asked(view.id), [access, view.id]),
  )
  if (menu.value === 'busy' || asked.value === 'busy') return <Busy />
  if (typeof menu.value === 'string' || typeof asked.value === 'string')
    return (
      <PartNotOpened
        again={() => {
          menu.again()
          asked.again()
        }}
      >
        O pedido não abriu.
      </PartNotOpened>
    )
  return (
    <Form
      {...props}
      menu={menu}
      asked={asked.value}
      start={{
        picks: picksOf(menu.value, asked.value),
        words: asked.value.words ?? '',
      }}
    />
  )
}

type FormProps = Filling & {
  menu: GuideRead
  asked: AskedRequest
  start: Draft
}

function useEdit({
  view,
  access,
  asked,
  start,
  draft = start,
  keep,
  close,
  saved,
}: FormProps) {
  const [saving, setSaving] = useState(false)
  const { fail, clear, ...refusal } = useRefusal()
  const change = (next: Partial<Draft>) => {
    keep({ ...draft, ...next })
    clear()
  }
  return {
    ...draft,
    ...refusal,
    saving,
    change: (picks: Picks) => change({ picks }),
    write: (words: string) => change({ words }),
    choose: (preset: string | undefined) => change({ preset }),
    save: () => {
      if (saving) return
      setSaving(true)
      clear()
      const request = draft.words.trim()
      access
        .edit({
          session: view.id,
          version: asked.version,
          whole: true,
          guide: guideFields(draft.picks),
          ...(request && { request }),
          ...(draft.preset && { preset: draft.preset }),
        })
        .then(
          () => {
            keep(undefined)
            close()
            return saved()
          },
          (error: unknown) => {
            fail(error)
            setSaving(false)
          },
        )
    },
  }
}

function Form(props: FormProps) {
  const { access, close, draft, editor, keep, menu, tv, view } = props
  const state = useEdit(props)
  return (
    <>
      <View className="gap-1">
        <Text className={label}>
          {joinNames(view.members.map(({ name }) => name))}
        </Text>
        <Text className={body}>
          {kindLine(askedKind(state.picks))} · {EDIT_REQUEST.kindFixed}
        </Text>
      </View>
      <Mood state={state} menu={menu} tv={tv} />
      <Time state={state} />
      <Question
        title={EDIT_REQUEST.words}
        hint="Se você mudar as palavras, o que elas pedem entra por cima."
      >
        <Field
          title={EDIT_REQUEST.words}
          value={state.words}
          change={state.write}
          limit={400}
        />
        {refusalAt(state.refused, 'frase')}
      </Question>
      {!!editor.presets?.length && (
        <Presets
          presets={editor.presets}
          chosen={state.preset}
          choose={state.choose}
        />
      )}
      <MoreRow
        editing
        state={state}
        menu={menu}
        access={access}
        chosen={editor.person}
      />
      <View className="gap-group">
        {state.refused && !state.refused.code && (
          <Failed>Não deu para salvar. O que você mudou continua aqui.</Failed>
        )}
        <Choice primary disabled={state.saving} onPress={state.save}>
          <Words>
            {state.saving ? EDIT_REQUEST.submitting : EDIT_REQUEST.submit}
          </Words>
        </Choice>
        {draft && !state.saving && (
          <Choice
            quiet
            onPress={() => {
              keep(undefined)
              close()
            }}
          >
            <Text className={label}>Descartar edição</Text>
          </Choice>
        )}
      </View>
    </>
  )
}

/** The Programas: one adds what it marks to the request. */
function Presets({
  presets,
  chosen,
  choose,
}: {
  presets: readonly string[]
  chosen: string | undefined
  choose: (preset: string | undefined) => void
}) {
  return (
    <Question title="Programa" hint="Entra por cima do pedido.">
      <View className="flex-row flex-wrap gap-2.5">
        {presets.map((preset) => {
          const on = preset === chosen
          return (
            <Choice
              key={preset}
              compact
              selected={on}
              accessibilityLabel={preset}
              onPress={() => choose(on ? undefined : preset)}
            >
              <Text className={label}>
                {on ? '✓ ' : ''}
                {preset}
              </Text>
            </Choice>
          )
        })}
      </View>
    </Question>
  )
}
