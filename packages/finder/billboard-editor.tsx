import { Checkbox } from './ui/checkbox'
import { Toggle } from './ui/toggle'
import { useRef, useState, type ReactNode } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Field } from './social-parts'
import { Guide } from './sessions-screen'
import { guideFields, type Picks } from './request-guide'
import { Choice, label, primaryLabel } from './access'
import { alert, body, heading } from './cinema'
import type { SessionAccess } from './session-access'
import type {
  BillboardChange,
  BillboardMark,
  SessionView,
  SessionCard,
} from './session-view'
import { BarRoom } from './viewport-root'

type Props = {
  view: SessionView
  editor: NonNullable<SessionView['editor']>
  access: SessionAccess
  again: () => Promise<void>
  details: (card: SessionCard) => ReactNode
}

function FilmMarks({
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
      <Text className={body}>Já vi · Escolha quem assistiu e dê uma nota.</Text>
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
                {value ? ' · Nota ' + value : ''}
              </Text>
            </Choice>
            {person === selected && (
              <View className="flex-row flex-wrap gap-2">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <Toggle
                    key={n}
                    size="chip"
                    accessibilityLabel={'Nota ' + n + ' para ' + name}
                    pressed={value === n}
                    onPressedChange={() => {
                      const ratings = { ...mark.ratings }
                      if (value === n) delete ratings[person]
                      else ratings[person] = n
                      change({ ...mark, ratings })
                    }}
                  >
                    <Text className={label}>{n}</Text>
                  </Toggle>
                ))}
              </View>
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
  editor: Props['editor']
  chosen: readonly string[]
  choose: (next: string[]) => void
}) {
  return (
    <>
      <Text className={heading}>Clima</Text>
      <Text className={body}>Mudar o clima refaz a lista inteira.</Text>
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

function Draft({
  view,
  editor,
  details,
  draft,
  change,
}: Pick<Props, 'view' | 'editor' | 'details'> & {
  draft: BillboardChange
  change: (next: BillboardChange) => void
}) {
  return (
    <>
      <Text className={heading}>Editar o Cartaz</Text>
      <Text className={body}>{view.request}</Text>
      {view.cards.map((card) => (
        <View key={card.id} className="gap-2">
          <Text className={heading}>
            {card.number}. {card.title}
          </Text>
          {details(card)}
          <FilmMarks
            view={view}
            mark={draft.marks[card.id] ?? { swap: false, ratings: {} }}
            change={(mark) =>
              change({ ...draft, marks: { ...draft.marks, [card.id]: mark } })
            }
          />
        </View>
      ))}
      {editor.removed?.map(({ id, title }) => {
        const back = draft.bringBack ?? []
        const selected = back.includes(id)
        return (
          <Checkbox
            key={id}
            checked={selected}
            onCheckedChange={() =>
              change({
                ...draft,
                bringBack: selected
                  ? back.filter((f) => f !== id)
                  : [...back, id],
              })
            }
          >
            <Text className={label + ' shrink'}>Trazer de volta {title}</Text>
          </Checkbox>
        )
      })}
      <MoodChoices
        editor={editor}
        chosen={draft.moods}
        choose={(moods) => change({ ...draft, moods })}
      />
    </>
  )
}

function useRequestDraft() {
  const [picks, pick] = useState<Picks>({})
  const [words, write] = useState('')
  const [preset, choose] = useState<string>()
  const [adjusting, adjust] = useState(false)
  const guide = guideFields(picks)
  const changed = !!(Object.keys(guide).length || words.trim() || preset)
  const reset = () => {
    pick({})
    write('')
    choose(undefined)
    adjust(false)
  }
  return {
    picks,
    pick,
    words,
    write,
    preset,
    choose,
    adjusting,
    adjust,
    guide,
    changed,
    reset,
  }
}

function hasMarks(pending: BillboardChange, editor: Props['editor']) {
  return (
    !!pending.bringBack?.length ||
    Object.values(pending.marks).some(
      (m) => m.swap || Object.keys(m.ratings).length > 0,
    ) ||
    editor.choices.some(
      (m) => pending.moods.includes(m) !== editor.moods.includes(m),
    )
  )
}

function useDraft({ view, editor, access, again }: Props) {
  const request = useRequestDraft()
  const [visible, show] = useState(false)
  const [draft, change] = useState<BillboardChange>()
  const [status, set] = useState<'sending' | 'failed' | 'saved' | 'refresh'>()
  const busy = useRef(false)
  const pending: BillboardChange = draft ?? {
    session: view.id,
    version: editor.version,
    marks: {},
    moods: editor.moods,
  }
  const dirty = request.changed || hasMarks(pending, editor)
  const send = async () => {
    if (busy.current) return
    busy.current = true
    set('sending')
    try {
      await access.edit(
        request.adjusting
          ? {
              session: view.id,
              version: editor.version,
              guide: request.guide,
              request: request.words,
              preset: request.preset,
            }
          : pending,
      )
      request.reset()
      change(undefined)
      show(false)
      set('saved')
      await again().catch(() => set('refresh'))
    } catch {
      set('failed')
    }
    busy.current = false
  }
  const close = () => {
    if (!busy.current) show(false)
  }
  return {
    request,
    visible,
    show,
    dirty,
    status,
    set,
    pending,
    change,
    send,
    close,
  }
}

type State = ReturnType<typeof useDraft>

function RequestForm({
  view,
  editor,
  access,
  request,
}: Pick<Props, 'view' | 'editor' | 'access'> & { request: State['request'] }) {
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
        <Text className={label}>Ajustar pedido</Text>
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

function EditForm({
  view,
  editor,
  details,
  access,
  state,
}: Props & { state: State }) {
  const { dirty, status, set, pending, change, send, close } = state
  return (
    <>
      <Choice preferred onPress={close}>
        <Text className={label}>Voltar ao Cartaz</Text>
      </Choice>
      {state.request.adjusting ? (
        <RequestForm
          view={view}
          editor={editor}
          access={access}
          request={state.request}
        />
      ) : (
        <Draft
          view={view}
          editor={editor}
          draft={pending}
          change={change}
          details={details}
        />
      )}
      {status === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para enviar. Suas alterações continuam aqui.
        </Text>
      )}
      {dirty && (
        <Choice primary onPress={() => void send()}>
          <Text className={primaryLabel}>
            {status === 'failed' ? 'Tentar de novo' : 'Enviar alterações'}
          </Text>
        </Choice>
      )}
      <Choice
        quiet
        onPress={() => {
          change(undefined)
          state.request.reset()
          set(undefined)
          close()
        }}
      >
        <Text className={label}>Descartar edição</Text>
      </Choice>
    </>
  )
}

export function BillboardEditor(props: Props) {
  const state = useDraft(props)
  const { visible, show, dirty, status, set, close } = state
  const { again } = props
  return (
    <>
      <Choice
        onPress={() => {
          if (!dirty) state.request.adjust(false)
          show(true)
        }}
      >
        <Text className={label}>
          {dirty ? 'Continuar edição' : 'Editar o Cartaz'}
        </Text>
      </Choice>
      {!dirty && (
        <Choice
          onPress={() => {
            state.request.adjust(true)
            show(true)
          }}
        >
          <Text className={label}>Editar pedido</Text>
        </Choice>
      )}
      {status === 'saved' && <Text className={body}>Alterações salvas.</Text>}
      {status === 'refresh' && (
        <Choice
          onPress={() =>
            void again().then(
              () => set('saved'),
              () => set('refresh'),
            )
          }
        >
          <Text className={label}>Alterações salvas. Atualizar Cartaz</Text>
        </Choice>
      )}
      {visible && (
        <Modal onRequestClose={close}>
          <BarRoom className="bg-sunken">
            <ScrollView
              className="bg-sunken"
              contentContainerClassName="p-6 gap-4"
            >
              {status === 'sending' ? (
                <Text className={body}>Enviando…</Text>
              ) : (
                <EditForm {...props} state={state} />
              )}
            </ScrollView>
          </BarRoom>
        </Modal>
      )}
    </>
  )
}
