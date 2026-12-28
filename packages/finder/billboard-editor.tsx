import { Toggle } from './ui/toggle'
import { useState, type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Modal } from './page-modal'
import { RequestEditor } from './edit-request'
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
  tv: boolean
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
  const rate = (person: string, n: number) => {
    const ratings = { ...mark.ratings }
    // The same half again takes the Nota off.
    if (ratings[person] === n) delete ratings[person]
    else ratings[person] = n
    change({ ...mark, ratings })
  }
  return (
    <>
      <Toggle
        pressed={mark.swap}
        onPressedChange={(swap) => change({ ...mark, swap })}
      >
        <Text className={label}>{mark.swap ? '✓ Trocar' : 'Trocar'}</Text>
      </Toggle>
      <Text className={body}>Já vi: escolha quem assistiu e dê a nota.</Text>
      <View className="flex-row flex-wrap gap-2">
        {view.members.map(({ person, name }) => (
          <Choice
            key={person}
            compact
            selected={person === selected}
            onPress={() => select(person === selected ? undefined : person)}
          >
            <Text className={label}>
              {name}
              {mark.ratings[person]
                ? ' · ' + starsLabel(mark.ratings[person])
                : ''}
            </Text>
          </Choice>
        ))}
      </View>
      {selected && (
        <StarScale
          key={selected}
          title={null}
          rating={mark.ratings[selected]}
          focus
          choose={(n) => rate(selected, n)}
        />
      )}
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

/** What changes the whole list, after it: Clima and the request. */
export function BillboardEditor({ view, editor, access, draft, tv }: Props) {
  const [moods, show] = useState(false)
  const close = () => {
    if (draft.status !== 'sending') show(false)
  }
  return (
    <View className="flex-row flex-wrap gap-3">
      {editor.choices.length > 0 && (
        <Choice onPress={() => show(true)}>
          <Text className={label}>Mudar o clima</Text>
        </Choice>
      )}
      {/* The request makes a new list, and the marks belong to this one. */}
      {!draft.marked && (
        <RequestEditor
          view={view}
          editor={editor}
          access={access}
          tv={tv}
          saved={draft.refresh}
        />
      )}
      {moods && <MoodSheet editor={editor} draft={draft} close={close} />}
    </View>
  )
}
