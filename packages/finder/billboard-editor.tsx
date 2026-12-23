import { Toggle } from './ui/toggle'
import { useState, type ReactNode } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Field } from './social-parts'
import { ASK_FILM } from './ask-words'
import { Guide } from './request-sheet'
import { guideFields, type Picks } from './request-guide'
import { Choice, label, primaryLabel } from './access'
import { alert, body, heading } from './cinema'
import { BackLink } from './page-parts'
import type { BillboardDraft, Editor } from './billboard-draft'
import type { SessionAccess } from './session-access'
import type { BillboardMark, SessionView } from './session-view'
import { StarScale } from './star-scale'
import { starsLabel } from './stars'
import { BarRoom } from './viewport-root'

type Props = {
  view: SessionView
  editor: Editor
  access: SessionAccess
  draft: BillboardDraft
}

/** Trocar and Já vi of one film, on what its row opens. */
export function FilmMarks({
  mark,
  change,
  view,
}: {
  mark: BillboardMark
  change: (mark: BillboardMark) => void
  view: SessionView
}) {
  const [selected, select] = useState<string>()
  return (
    <>
      <Toggle
        pressed={mark.swap}
        onPressedChange={(swap) => change({ ...mark, swap })}
      >
        <Text className={label}>{mark.swap ? '✓ Trocar' : 'Trocar'}</Text>
      </Toggle>
      <Text className={body}>Já vi: escolha quem assistiu e dê a nota.</Text>
      {view.members.map(({ person, name }) => {
        const value = mark.ratings[person]
        return (
          <View key={person} className="gap-2">
            <Choice
              selected={person === selected}
              onPress={() => select(person === selected ? undefined : person)}
            >
              <Text className={label}>
                {name}
                {value ? ' · ' + starsLabel(value) : ''}
              </Text>
            </Choice>
            {person === selected && (
              <StarScale
                title={null}
                rating={value}
                focus
                // The same half again takes the Nota off.
                choose={(n) => {
                  const ratings = { ...mark.ratings }
                  if (value === n) delete ratings[person]
                  else ratings[person] = n
                  change({ ...mark, ratings })
                }}
              />
            )}
          </View>
        )
      })}
    </>
  )
}

function MoodChoices({
  editor,
  chosen,
  choose,
}: {
  editor: Editor
  chosen: readonly string[]
  choose: (next: string[]) => void
}) {
  return (
    <>
      <Text className={heading}>Mudar o clima</Text>
      <Text className={body}>Outro clima refaz a lista inteira.</Text>
      <View className="flex-row flex-wrap gap-2">
        {editor.choices.map((mood) => {
          const on = chosen.includes(mood)
          return (
            <Toggle
              size="chip"
              key={mood}
              pressed={on}
              onPressedChange={() =>
                choose(
                  on ? chosen.filter((m) => m !== mood) : [...chosen, mood],
                )
              }
            >
              <Text className={label}>
                {on ? '✓ ' : ''}
                {mood}
              </Text>
            </Toggle>
          )
        })}
      </View>
    </>
  )
}

function useRequestDraft() {
  const [picks, pick] = useState<Picks>({})
  const [words, write] = useState('')
  const [preset, choose] = useState<string>()
  const guide = guideFields(picks)
  const changed = !!(Object.keys(guide).length || words.trim() || preset)
  const reset = () => {
    pick({})
    write('')
    choose(undefined)
  }
  return {
    picks,
    pick,
    words,
    write,
    preset,
    choose,
    guide,
    changed,
    reset,
  }
}

/** Sends what she marked, or drops it: on the page and on what a row opens,
 * whose `sent` closes it. */
export function SendMarks({
  draft,
  primary = true,
  sent,
}: {
  draft: BillboardDraft
  /** The screen's one velvet button, unless it has another. */
  primary?: boolean
  sent?: () => void
}) {
  const { status } = draft
  if (status === 'sending') return <Text className={body}>Enviando…</Text>
  if (!draft.marked) return null
  return (
    <View className="gap-2">
      {status === 'failed' && <NotSent />}
      <Choice
        primary={primary}
        onPress={() => void draft.send().then((ok) => ok && sent?.())}
      >
        <Text className={primary ? primaryLabel : label}>
          {status === 'failed' ? 'Tentar de novo' : 'Enviar alterações'}
        </Text>
      </Choice>
      <Choice quiet onPress={draft.discard}>
        <Text className={label}>Descartar alterações</Text>
      </Choice>
    </View>
  )
}

const NotSent = () => (
  <Text accessibilityRole="alert" className={alert}>
    Não deu para enviar. Suas alterações continuam aqui.
  </Text>
)

/** What came of the last send, on the page. */
export function SendStatus({ draft }: { draft: BillboardDraft }) {
  if (draft.status === 'saved' && !draft.marked)
    return <Text className={body}>Alterações salvas.</Text>
  if (draft.status !== 'refresh') return null
  return (
    <Choice onPress={() => void draft.refresh()}>
      <Text className={label}>Alterações salvas. Atualizar Cartaz</Text>
    </Choice>
  )
}

function RequestForm({
  view,
  editor,
  access,
  request,
}: Pick<Props, 'view' | 'editor' | 'access'> & {
  request: ReturnType<typeof useRequestDraft>
}) {
  const [open, show] = useState(false)
  return (
    <>
      <Text className={heading}>Editar pedido</Text>
      <Text className={body}>{view.request}</Text>
      <Text className={body}>
        Os critérios que você não mudar continuam valendo.
      </Text>
      <Field
        title="O que vocês querem ver?"
        value={request.words}
        change={request.write}
        limit={400}
      />
      {editor.presets?.map((p) => (
        <Toggle
          key={p}
          pressed={p === request.preset}
          onPressedChange={() =>
            request.choose(p === request.preset ? undefined : p)
          }
        >
          <Text className={label}>{p}</Text>
        </Toggle>
      ))}
      {Object.entries(request.picks).map(
        ([key, items]) =>
          items.length > 0 && (
            <Text key={key} className={body}>
              {items.map((i) => i.summary ?? i.label).join(' · ')}
            </Text>
          ),
      )}
      <Choice onPress={() => show(true)}>
        <Text className={label}>{ASK_FILM.more}</Text>
      </Choice>
      {open && (
        <Guide
          editing
          access={access}
          chosen={editor.person}
          people={[]}
          picks={request.picks}
          change={request.pick}
          close={() => show(false)}
        />
      )}
    </>
  )
}

/** A page of its own over the Cartaz. */
function Sheet({
  close,
  children,
}: {
  close: () => void
  children: ReactNode
}) {
  return (
    <Modal onRequestClose={close}>
      <BarRoom className="bg-sunken">
        <ScrollView className="bg-sunken" contentContainerClassName="p-6 gap-4">
          <BackLink label="Voltar ao Cartaz" onPress={close} />
          {children}
        </ScrollView>
      </BarRoom>
    </Modal>
  )
}

/** Clima on the draft the rows write on. */
function MoodSheet({
  editor,
  draft,
  close,
}: Pick<Props, 'editor' | 'draft'> & { close: () => void }) {
  return (
    <Sheet close={close}>
      <MoodChoices
        editor={editor}
        chosen={draft.pending.moods}
        choose={(moods) => draft.change({ moods })}
      />
      <SendMarks draft={draft} sent={close} />
    </Sheet>
  )
}

/** Editar pedido, with a draft of its own: it redoes the list whatever the
 * rows say. */
function RequestSheet({
  view,
  editor,
  access,
  draft,
  request,
  close,
}: Props & {
  request: ReturnType<typeof useRequestDraft>
  close: () => void
}) {
  const { status } = draft
  const send = () =>
    draft.save({
      session: view.id,
      version: editor.version,
      guide: request.guide,
      request: request.words,
      preset: request.preset,
    })
  return (
    <Sheet close={close}>
      <RequestForm
        view={view}
        editor={editor}
        access={access}
        request={request}
      />
      {status === 'failed' && <NotSent />}
      {request.changed && (
        <Choice
          primary
          onPress={() =>
            void send().then((ok) => {
              if (!ok) return
              request.reset()
              close()
            })
          }
        >
          <Text className={primaryLabel}>
            {status === 'sending'
              ? 'Enviando…'
              : status === 'failed'
                ? 'Tentar de novo'
                : 'Enviar alterações'}
          </Text>
        </Choice>
      )}
      <Choice
        quiet
        onPress={() => {
          request.reset()
          draft.discard()
          close()
        }}
      >
        <Text className={label}>Descartar edição</Text>
      </Choice>
    </Sheet>
  )
}

/** What changes the whole list, after it: Clima and the request. */
export function BillboardEditor(props: Props) {
  const { editor, draft } = props
  const request = useRequestDraft()
  const [shown, show] = useState<'moods' | 'request'>()
  const close = () => {
    if (draft.status !== 'sending') show(undefined)
  }
  return (
    <>
      {editor.choices.length > 0 && !request.changed && (
        <Choice onPress={() => show('moods')}>
          <Text className={label}>Mudar o clima</Text>
        </Choice>
      )}
      {/* The request makes a new list, and the marks belong to this one. */}
      {!draft.marked && (
        <Choice onPress={() => show('request')}>
          <Text className={label}>
            {request.changed ? 'Continuar edição' : 'Editar pedido'}
          </Text>
        </Choice>
      )}
      {shown === 'moods' && (
        <MoodSheet editor={editor} draft={draft} close={close} />
      )}
      {shown === 'request' && (
        <RequestSheet {...props} request={request} close={close} />
      )}
    </>
  )
}
