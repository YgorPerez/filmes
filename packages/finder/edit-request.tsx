import { useCallback, useState } from 'react'
import { Text, View } from 'react-native'
import { Modal } from './page-modal'
import { Choice, label } from './access'
import { changedLine } from './ask-fields'
import { useAskForm, useAskPages } from './ask-form'
import { AskFrame } from './ask-frame'
import { MoodLine, refusalAt, TasteLines, TimeLine } from './ask-lines-view'
import { AskPage, pageTitle, type PageView } from './ask-pages'
import { ASK_FILM, EDIT_REQUEST, kindLine } from './ask-words'
import { body } from './cinema'
import { PartNotOpened } from './not-opened'
import { BackLink } from './page-parts'
import {
  askedKind,
  askGroups,
  draftOf,
  guideFields,
  saidOf,
  type AskDraft,
  type AskedRequest,
  type RequestGuide,
} from './request-guide'
import type { SessionAccess } from './session-access'
import { joinNames, type SessionView } from './session-view'
import { Busy, useRead } from './social-parts'
import { BarRoom } from './viewport-root'

// Editar o pedido on the phone and the TV (#2980, #3192, D28 of #3166): O que
// assistir?'s screen, lines, rows and pages, filled with the current request
// of the open Sessão. What she sees is the whole request: what she takes off
// is off. Its Presentes and its kind stay the Sessão's.

type Props = {
  view: SessionView
  editor: NonNullable<SessionView['editor']>
  access: SessionAccess
  tv: boolean
  /** The list was redone: read it again. */
  saved: () => Promise<void>
}

/** The request as she left it; none, as the Sessão has it. */
type Draft = { request: AskDraft; words: string; preset?: string }

export function RequestEditor(props: Props) {
  const [open, show] = useState(false)
  const [draft, keep] = useState<Draft>()
  return (
    <>
      <Choice onPress={() => show(true)}>
        <Text className={label}>{EDIT_REQUEST.open}</Text>
      </Choice>
      {open && (
        <Editor
          {...props}
          draft={draft}
          keep={keep}
          close={() => show(false)}
        />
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
function Editor(props: Filling) {
  const { access, close, tv, view } = props
  const menu = useRead(access.guide)
  const asked = useRead(
    useCallback(() => access.asked(view.id), [access, view.id]),
  )
  if (typeof menu.value !== 'string' && typeof asked.value !== 'string')
    return (
      <Form
        {...props}
        guide={menu.value}
        asked={asked.value}
        start={{
          request: draftOf(asked.value),
          words: asked.value.words ?? '',
        }}
      />
    )
  const busy = menu.value === 'busy' || asked.value === 'busy'
  return (
    <Modal onRequestClose={close}>
      <BarRoom className="bg-canvas">
        <View className={tv ? 'gap-6 p-12' : 'gap-6 p-gutter'}>
          <BackLink label={BACK} onPress={close} />
          {busy ? (
            <Busy />
          ) : (
            <PartNotOpened
              again={() => {
                menu.again()
                asked.again()
              }}
            >
              O pedido não abriu.
            </PartNotOpened>
          )}
        </View>
      </BarRoom>
    </Modal>
  )
}

const BACK = 'Voltar ao Cartaz'

type FormProps = Filling & {
  guide: RequestGuide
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
  const pages = useAskPages()
  const change = (next: Partial<Draft>) => {
    keep({ ...draft, ...next })
    pages.clear()
  }
  const form = useAskForm({
    access,
    attendees: view.members.map(({ person }) => person),
    draft: draft.request,
    change: (request) => change({ request }),
  })
  return {
    ...form,
    pages,
    saving,
    words: draft.words,
    preset: draft.preset,
    write: (words: string) => change({ words }),
    choosePreset: (preset: string | undefined) => change({ preset }),
    save: () => {
      if (saving) return
      setSaving(true)
      pages.clear()
      const request = draft.words.trim()
      access
        .edit({
          session: view.id,
          version: asked.version,
          whole: true,
          guide: guideFields(draft.request),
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
            pages.fail(error)
            setSaving(false)
          },
        )
    },
  }
}

/** What the request asks, her words and the Programa too, for what Salvar
 * changes. */
const itemsOf = (guide: RequestGuide, { request, words, preset }: Draft) => {
  const { request: items } = saidOf(guide, request, words)
  return [
    ...items,
    ...(words ? [`“${words}”`] : []),
    ...(preset ? [preset] : []),
  ]
}

function Form(props: FormProps) {
  const { access, close, draft, editor, guide, keep, start, tv, view } = props
  const state = useEdit(props)
  const { pages, saving } = state
  const { page } = pages
  const form: PageView = {
    ...state,
    tv,
    access,
    chosen: editor.person,
    guide,
    groups: askGroups(guide),
    presets: editor.presets,
  }
  return (
    <Modal onRequestClose={page ? pages.close : close}>
      <BarRoom className="bg-canvas">
        <AskFrame
          tv={tv}
          title={EDIT_REQUEST.title}
          back={{ label: BACK, go: close }}
          page={page && { key: page, title: pageTitle(page) }}
          closePage={pages.close}
          undo={
            draft && !saving
              ? {
                  label: EDIT_REQUEST.discard,
                  press: () => {
                    keep(undefined)
                    close()
                  },
                }
              : undefined
          }
          says={changedLine(
            itemsOf(guide, draft ?? start),
            itemsOf(guide, start),
          )}
          failed={
            pages.refused && !pages.refused.code
              ? 'Não deu para salvar. O que você mudou continua aqui.'
              : undefined
          }
          submit={saving ? EDIT_REQUEST.submitting : EDIT_REQUEST.submit}
          refused={!!pages.refused?.code}
          disabled={saving}
          send={state.save}
        >
          {page ? (
            <AskPage key={page} page={page} view={form} />
          ) : (
            <Lines form={form} view={view} />
          )}
        </AskFrame>
      </BarRoom>
    </Modal>
  )
}

/** The screen's lines; who and the kind are said, for the Sessão has them. */
function Lines({ form, view }: { form: PageView; view: SessionView }) {
  const { draft, pages, set, tv } = form
  return (
    <>
      <Text className={body}>{EDIT_REQUEST.lead}</Text>
      <View className="gap-1">
        <Text accessibilityRole="header" className="text-title-s text-fg">
          {ASK_FILM.lines.quem}
        </Text>
        <Text className={body}>
          {joinNames(view.members.map(({ name }) => name))}
        </Text>
        {refusalAt(pages.refused, 'quem')}
      </View>
      <View className="gap-1">
        <Text accessibilityRole="header" className="text-title-s text-fg">
          {ASK_FILM.lines.tipo}
        </Text>
        <Text className={body}>
          {kindLine(askedKind(draft.filters))} · {EDIT_REQUEST.kindFixed}
        </Text>
      </View>
      <MoodLine view={form} first={tv && !pages.last} />
      <TimeLine
        tv={tv}
        filters={draft.filters}
        set={set}
        refused={pages.refused}
      />
      <TasteLines view={form} />
    </>
  )
}
