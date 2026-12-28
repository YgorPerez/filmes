// The Cartaz as a compact list on the phone and the TV (#2957), as the
// site's (`billboard.tsx`): each film one row with its poster, year and
// length, one Nota and the strongest reason. A tap opens the rest over the
// page: each Presente's reasons with their numbers and the Fonte (only on
// a Presente's own phone, ADR 0017), Trocar, Já vi and the film's details.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Modal } from './page-modal'
import type { ViewNode } from './native-refs'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Choice, label } from './access'
import {
  markNote,
  useBillboardDraft,
  type BillboardDraft,
  type Editor,
} from './billboard-draft'
import {
  BillboardEditor,
  FilmMarks,
  SendMarks,
  SendStatus,
} from './billboard-editor'
import { Artwork, body } from './cinema'
import {
  BackLink,
  ListRow,
  PageTitle,
  ReadingRow,
  RowGroup,
  SectionTitle,
} from './page-parts'
import type { SessionAccess } from './session-access'
import {
  cardNotes,
  groupWhy,
  joinNames,
  removedLine,
  thisTitle,
  withoutFactLine,
  type RowReason,
  type SessionCard,
  type SessionView,
} from './session-view'
import { Stars } from './star-scale'
import { titleLine, imdbText, runtimeText, seenStamp } from './title-card'
import { GroupDetails, GroupReasons } from './title-sections'
import { landFocus } from './tv-focus'
import { BarRoom } from './viewport-root'

const small = 'text-caption text-fg-2'

type ListProps = {
  view: SessionView
  tv: boolean
  /** The film the TV's focus lands on, if the list has it. */
  preferred?: string
  /** Opens the film's own page, from a Sessão of one. */
  open: (card: SessionCard) => void
  /** Her Sim and Não under a row, while she has Votos to give. */
  votes?: (card: SessionCard) => ReactNode
}

/** The list and, for a Dono who may change it, what she marked, what the
 * limits took out, Clima and the request. */
export function Cartaz({
  access,
  again,
  main,
  ...list
}: ListProps & {
  access: SessionAccess
  again: () => Promise<void>
  /** The page's velvet button is free for Enviar alterações. */
  main: boolean
}) {
  const { editor } = list.view
  if (!editor) return <Films {...list} />
  return (
    <EditedCartaz
      {...list}
      editor={editor}
      access={access}
      again={again}
      main={main}
    />
  )
}

function EditedCartaz({
  editor,
  access,
  again,
  main,
  ...list
}: Parameters<typeof Cartaz>[0] & { editor: Editor }) {
  const { view } = list
  const draft = useBillboardDraft(view, editor, access, again)
  return (
    <>
      <Films {...list} draft={draft} />
      {!!editor.removed?.length && (
        <Removed films={editor.removed} draft={draft} />
      )}
      <SendMarks draft={draft} primary={main} />
      <SendStatus draft={draft} />
      <BillboardEditor
        // A new list or another Dono starts the request over.
        key={editor.person + ':' + editor.version}
        view={view}
        editor={editor}
        access={access}
        draft={draft}
        tv={list.tv}
      />
    </>
  )
}

/** The rows: one column on the phone, two on the TV, down and then across. */
function Films({ draft, ...props }: ListProps & { draft?: BillboardDraft }) {
  const { cards } = props.view
  if (cards.length === 0) return null
  const half = props.tv ? Math.ceil(cards.length / 2) : cards.length
  const columns = [cards.slice(0, half), cards.slice(half)]
  return (
    <View className="flex-row items-start gap-4">
      {columns.map(
        (column, index) =>
          column.length > 0 && (
            <View key={index} className="flex-1">
              <RowGroup>
                {column.map((card) => (
                  <FilmRow key={card.id} {...props} card={card} draft={draft} />
                ))}
              </RowGroup>
            </View>
          ),
      )}
    </View>
  )
}

/** Year and length. */
const factsOf = ({ year, runtimeMinutes }: SessionCard) =>
  [year, runtimeMinutes && runtimeText(runtimeMinutes)]
    .filter(Boolean)
    .join(' · ')

/** "Iara e Teo: gosta de X". */
const reasonText = ({ text, who }: RowReason, everyone: number) =>
  (who?.length && who.length < everyone ? joinNames(who) + ': ' : '') + text

/** The row's one reason in words: with its numbers where the Sessão has
 * them, else as it was saved. That it weighs against the film comes first,
 * where the row's two lines never cut it off (#3826). */
function rowText(
  { reasons, reason }: SessionCard,
  view: SessionView,
): string | undefined {
  const row = reasons
    ? reasons.row
    : reason && {
        text: reasonText(reason, view.members.length),
        against: reason.against,
      }
  return row && (row.against ? 'pesa contra · ' : '') + row.text
}

/** Nobody there has a Fato about the film. */
const withoutFacts = ({ reasons, reason, why }: SessionCard) =>
  reasons
    ? !reasons.row && reasons.notes.length > 0 && why?.lines.length === 0
    : !reason && why !== undefined

/** The row's one reason, in two lines at most. */
function Reason({ card, view }: { card: SessionCard; view: SessionView }) {
  const words = rowText(card, view)
  const said =
    words ?? (withoutFacts(card) ? `Sem fato sobre ${thisTitle(view)}` : null)
  if (!said) return null
  // A Casa's device gets the Catálogo's facts, no one's reason.
  const known = words && (card.reasons || card.reason?.who)
  return (
    <Text
      numberOfLines={2}
      className={'text-body-m ' + (known ? 'text-fg' : 'text-fg-2')}
    >
      {said}
    </Text>
  )
}

/** The one Nota: hers, predicted, else the IMDb's. */
function Score({ card }: { card: SessionCard }) {
  if (card.predicted)
    return (
      <Stars
        rating={card.predicted.value}
        confidence={card.predicted.confidence}
        predicted
        forYou
        className="text-body-m font-strong"
        size={14}
      />
    )
  if (card.imdbRating === undefined) return null
  return (
    <Text className="text-body-m text-fg-2">{imdbText(card.imdbRating)}</Text>
  )
}

function Facts({ card }: { card: SessionCard }) {
  return (
    <View className="flex-row flex-wrap items-center gap-x-2">
      <Text className="text-body-m text-fg-2 tabular-nums">
        {factsOf(card)}
      </Text>
      <Score card={card} />
    </View>
  )
}

/** What a row says besides the film: what she marked, Novo, her Já vi, who
 * nominated it and what it broke of the request. */
const notesOf = (card: SessionCard, draft?: BillboardDraft) =>
  [
    draft && markNote(draft.markOf(card.id)),
    card.new && 'Novo',
    card.seen !== undefined && seenStamp(card.seen),
    ...cardNotes(card),
  ].filter((note) => typeof note === 'string')

/** One film. The row stays mounted under what it opens, so the TV's focus
 * goes back to it. */
function FilmRow({
  card,
  draft,
  ...list
}: ListProps & { card: SessionCard; draft?: BillboardDraft }) {
  const { view, tv, preferred, votes } = list
  const row = useRef<ViewNode>(null)
  const left = useRef(false)
  const [opened, inspect] = useState(false)
  // Android accepts focus requests only after the modal window is gone.
  useEffect(() => {
    if (opened || !left.current) return
    left.current = false
    landFocus(tv, row.current)
  }, [opened, tv])
  const notes = notesOf(card, draft)
  return (
    <>
      <Button
        ref={row}
        size="row"
        focusable
        hasTVPreferredFocus={preferred === card.id && !opened}
        accessibilityLabel={[
          `${card.number}. ${titleLine(card)}`,
          factsOf(card),
          ...notes,
          rowText(card, view),
        ]
          .filter(Boolean)
          .join(', ')}
        onPress={() => {
          left.current = true
          inspect(true)
        }}
      >
        <View className="flex-row gap-3">
          <View className="w-14">
            <Artwork film={card} />
          </View>
          <View className="flex-1 gap-0.5">
            <Text numberOfLines={2} className="text-title-s text-fg">
              <Text className="text-fg-2">{card.number} </Text>
              {titleLine(card)}
            </Text>
            <Facts card={card} />
            {notes.length > 0 && (
              <Text className="text-caption text-brand-ink">
                {notes.join(' · ')}
              </Text>
            )}
            <Reason card={card} view={view} />
          </View>
        </View>
      </Button>
      {votes && <View className="pb-2.5 pr-2.5 pl-19">{votes(card)}</View>}
      {opened && (
        <OpenFilm
          {...list}
          card={card}
          draft={draft}
          close={() => inspect(false)}
        />
      )}
    </>
  )
}

/** Each Presente's reasons as a Sessão from before their numbers saved them,
 * with the Fonte, then who has no Fato about the film. */
function SavedReasons({
  why,
  view,
  tv,
}: {
  why: NonNullable<SessionCard['why']>
  view: SessionView
  tv: boolean
}) {
  const alone = view.members.length === 1
  return (
    <>
      <SectionTitle>
        {alone ? 'Por que você vai gostar' : 'Por que cada um vai gostar'}
      </SectionTitle>
      {why.lines.map((line) => (
        <ReadingRow
          key={line.who.join() + line.text}
          television={tv}
          className="gap-0.5"
        >
          <Text className={body}>
            {!alone && (
              <Text className="font-strong text-fg">
                {joinNames(line.who)}:{' '}
              </Text>
            )}
            {line.text}
            {line.against && ' · pesa contra'}
          </Text>
          {line.source && <Text className={small}>{line.source}</Text>}
        </ReadingRow>
      ))}
      {why.withoutFact.length > 0 && (
        <Text className={body}>{withoutFactLine(why.withoutFact, view)}</Text>
      )}
    </>
  )
}

/** Why the film is there, for each Presente. */
function Reasons({
  card: { reasons, why },
  view,
  tv,
}: {
  card: SessionCard
  view: SessionView
  tv: boolean
}) {
  if (!reasons) return why && <SavedReasons why={why} view={view} tv={tv} />
  return (
    <>
      <GroupReasons sides={reasons.sides} television={tv} />
      {reasons.notes.map((note) => (
        <Text key={note} className={body}>
          {note}
        </Text>
      ))}
    </>
  )
}

/** What the row opens, over the page. A room can read it all without
 * opening anyone's own page of the film. */
function OpenFilm({
  card,
  view,
  tv,
  open,
  draft,
  close,
}: ListProps & {
  card: SessionCard
  draft?: BillboardDraft
  close: () => void
}) {
  const [details, expand] = useState(false)
  const title = card.groupTitle
  const alone = view.members.length === 1
  return (
    <Modal onRequestClose={close}>
      <BarRoom className="bg-canvas">
        <ScrollView
          className="bg-canvas"
          contentContainerClassName={tv ? 'gap-4 p-7' : 'gap-4 p-4.5'}
        >
          <BackLink preferred label="Voltar ao Cartaz" onPress={close} />
          <PageTitle>{titleLine(card)}</PageTitle>
          <Facts card={card} />
          <Reasons card={card} view={view} tv={tv} />
          {title && (
            <>
              <SectionTitle>
                {alone ? 'O que o título tem' : groupWhy}
              </SectionTitle>
              {title.reasons.map((line) => (
                <Text key={line} className={body}>
                  {line}
                </Text>
              ))}
            </>
          )}
          {draft && (
            <>
              <FilmMarks
                view={view}
                mark={draft.markOf(card.id)}
                change={(mark) => draft.mark(card.id, mark)}
              />
              <SendMarks draft={draft} sent={close} />
            </>
          )}
          {alone ? (
            <Choice onPress={() => open(card)}>
              <Text className={label}>Ver detalhes</Text>
            </Choice>
          ) : (
            title &&
            !details && (
              <Choice onPress={() => expand(true)}>
                <Text className={label}>Ver detalhes</Text>
              </Choice>
            )
          )}
          {title && details && (
            <>
              {title.synopsis && <Text className={body}>{title.synopsis}</Text>}
              <GroupDetails
                page={{ id: card.id, about: title.about, watch: title.watch }}
                television={tv}
              />
              <BackLink
                preferred={false}
                label="Voltar ao Cartaz"
                onPress={close}
              />
            </>
          )}
        </ScrollView>
      </BarRoom>
    </Modal>
  )
}

/** "34 tirados pelos limites": one line after the list that opens the films
 * by the limit that took each out, to bring any back. */
function Removed({
  films,
  draft,
}: {
  films: NonNullable<Editor['removed']>
  draft: BillboardDraft
}) {
  const [open, show] = useState(false)
  const back = draft.pending.bringBack ?? []
  const limits = [...new Set(films.map((film) => film.limit))]
  return (
    <>
      <RowGroup>
        <ListRow
          title={removedLine(films.length)}
          expanded={open}
          onPress={() => show(!open)}
        />
      </RowGroup>
      {open &&
        limits.map((limit) => (
          <View key={limit} className="gap-1">
            <SectionTitle>{limit}</SectionTitle>
            {films
              .filter((film) => film.limit === limit)
              .map(({ id, title }) => (
                <Checkbox
                  key={id}
                  checked={back.includes(id)}
                  onCheckedChange={() =>
                    draft.change({
                      bringBack: back.includes(id)
                        ? back.filter((film) => film !== id)
                        : [...back, id],
                    })
                  }
                >
                  <Text className={label + ' shrink'}>
                    Trazer de volta {title}
                  </Text>
                </Checkbox>
              ))}
          </View>
        ))}
    </>
  )
}
