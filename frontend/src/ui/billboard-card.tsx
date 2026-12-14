import { AppLink } from '#/ui/app-link'
import type {
  BillboardFilm,
  BillboardLine,
  BillboardNotes,
  BillboardPerson,
} from '@filmes/engine'
import { useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { AgeRating } from './age-rating'
import { ratingOrigin } from './ficha-rating'
import { FilmDetails } from './film-details'
import { ratedSeen, type FilmMarks } from './billboard-marks'
import { Chip } from './kit/chip'
import { FilmTitle } from './kit/film-title'
import { Avatar } from './kit/person'
import { NewSticker, PriceSticker, Sticker } from './session-marks'
import { TapeCase } from './kit/tape-case'
import { TmdbImage } from './kit/tmdb-image'
import { TrailerPlayer } from './kit/trailer-player'
import { BILLBOARD } from './billboard.copy'
import { useTitleKind } from './billboard-kind'
import { BetStamp } from './billboard-bet'
import { ChosenReactions } from './billboard-chosen'
import { FilmMarksControls, SheetMarks } from './billboard-card-marks'
import { useHydrated } from './kit/mutation-submit'
import { usePageBody } from './kit/page-body'
import { SessionFilmSheet } from './session-film-sheet'
import { CartazIcon } from './billboard-icons'
import { BillboardEvidence, Predicted } from './billboard-evidence'
import { Icon } from './ds/icons'
import { CardWantedToggle } from './household-list-toggle'
import { WatchProvidersBlock } from './watch-providers'
import { titlePath } from '#/content/paths'

// One film of the Cartaz (DESIGN.md, Card do filme): the tape in its case
// with the price sticker (and NOVO on a film that came in with this
// version, #380), the header (the synopsis, in English when TMDB has no
// pt-BR one, #385; the IMDb), the trailer on YouTube, when TMDB has one
// (#289), played in place on its own row (#636; in the MCP Apps view,
// which loads no frame, a link among the chips), "Onde assistir" when
// TMDB knows the film (#482), the reason lines with each Presente's Nota
// prevista after them (#326, #1644), and, while
// the Session takes a reply, the marks (`billboard-card-marks.tsx`). A grid:
// the case on the left (112px, 160px from 560px, 240px from 900px, where
// the Cartaz has the wide column, #1427), the header on the right;
// "Por que" and the marks across below, each opened by a rule, "Por
// que" going up under the chips from 560px. The state is the Cartaz's (`billboard.tsx`). Inside a
// section by Motivo (#183) the title is a level below the section's.
//
// While the Session takes a reply, the card is closed (#934): the case,
// the title and its chips, the reason (its lines, then the Nota
// prevista), and Trocar, Já vi and "Fatos de cada um" (#1533).
// The poster and the title open the film's sheet (`SessionFilmSheet`,
// #1534), the whole film page with the other marks on top (Nunca mais,
// the stars, reveria, Comentar); "Fatos de cada um" opens it on each
// Presente's tab. Every card has that same skeleton, so the heights no
// longer jump with a synopsis.

/** The outlined chips that leave the app: the IMDb and the trailer. The
 * link is 44px tall and the chip drawn inside it (#272, #277). */
const LINK_CHIP =
  'inline-flex min-h-touch items-center text-control-s font-bold text-fg tabular-nums no-underline'
const LINK_CHIP_FACE = 'rounded-full border border-line px-2.25 py-1'

/** The film's title level: 2 alone, 3 under a section's title. */
type Level = 2 | 3

const byslug = (people: readonly BillboardPerson[]) =>
  new Map(people.map((p) => [p.slug, p]))

/** Their names as the Cartaz says them: the Dono who looks is "Você"
 * (#277). */
const namesOf = (people: readonly BillboardPerson[]) => BILLBOARD.names(people)

/** The stamp on the cover: TROCAR, or JÁ VI with the initials of who saw
 * it when not every Presente did (#272). A Já visto the engine knows, with
 * no Já vi marked on this Cartaz, is VISTO ANTES with the initials of who
 * saw it, always: her Já vi option stays unpressed, and the stamp does not
 * say she marked it (#272). */
type Stamp =
  | { kind: 'swap' }
  | { kind: 'seen'; who: BillboardPerson[] }
  | { kind: 'seenBefore'; who: BillboardPerson[] }

type PosterProps = {
  film: BillboardFilm
  first: boolean
  stamp: Stamp | null
  everyone: boolean
  /** Opens the film's sheet in place of the page (#1533). */
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void
}

function Poster({ film, first, stamp, everyone, onOpen }: PosterProps) {
  const { card } = BILLBOARD
  // A poster that does not load gives way to the title, as none does: the
  // browser's clipped alt text never shows under the stickers (#272, #277).
  const [broken, setBroken] = useState(false)
  const cover = film.poster !== null && !broken
  const kind = useTitleKind()
  return (
    <div className="relative self-start min-[560px]:row-span-2">
      <TapeCase
        className="w-full"
        cover={
          // The film's page (#1039): the IMDb is the chip beside the title.
          <AppLink
            href={titlePath(film.id, kind)}
            onClick={onOpen}
            // The title is the same link, one stop for the keyboard.
            tabIndex={-1}
            // With no poster the case only draws the title, which the
            // heading already says: hidden, or it is read twice (#1093).
            aria-hidden={cover ? undefined : true}
            className="absolute inset-0 grid place-items-center p-md text-fg-2 no-underline"
          >
            {cover ? (
              <TmdbImage
                src={film.poster}
                kind="poster"
                sizes="(min-width: 900px) 240px, (min-width: 560px) 160px, 112px"
                load={first ? 'priority' : 'lazy'}
                alt={card.poster(film.title)}
                onError={() => setBroken(true)}
                // It may have failed before the page came alive.
                ref={(img) => {
                  if (img?.complete && img.naturalWidth === 0) setBroken(true)
                }}
                // The alt text is for a screen reader, never drawn.
                className="absolute inset-0 size-full object-cover text-transparent group-data-swap/card:opacity-70"
              />
            ) : (
              // The title on the top half: a stamp goes on the bottom one.
              // It starts below NOVO and the number at the top corners and
              // stops above the seals at the foot (#1238).
              <span className="line-clamp-4 self-start pt-6.5 text-center text-title-s text-balance hyphens-auto [overflow-wrap:break-word]">
                {film.title}
              </span>
            )}
          </AppLink>
        }
      />
      {stamp && <PosterStamp stamp={stamp} everyone={everyone} cover={cover} />}
      <CornerMarks film={film} />
    </div>
  )
}

/** TROCAR or JÁ VI over the poster, with who saw it unless everyone
 * did. */
function PosterStamp({
  stamp,
  everyone,
  cover,
}: {
  stamp: Stamp
  everyone: boolean
  cover: boolean
}) {
  const { card } = BILLBOARD
  return (
    <Sticker
      kind={stamp.kind === 'swap' ? 'swap' : 'seen'}
      // As wide as the case and 4px a side, the turn adding the rest of a
      // sticker's 9px: the label and the dots wrap rather than spill past
      // the card's padding on a phone's 112px case (#351).
      className={`absolute left-1/2 inline-flex w-max max-w-[calc(100%+8px)] -translate-x-1/2 flex-wrap items-center justify-center gap-xs text-center ${cover ? 'top-[40%]' : 'top-[62%]'}`}
    >
      {stamp.kind === 'swap'
        ? card.swapStamp
        : stamp.kind === 'seen'
          ? card.seenStamp
          : card.seenBeforeStamp}
      {stamp.kind !== 'swap' && (!everyone || stamp.kind === 'seenBefore') && (
        <>
          <span aria-hidden="true" className="inline-flex gap-0.5">
            {stamp.who.map((p) => (
              <Avatar key={p.slug} person={p} />
            ))}
          </span>
          <span className="sr-only">
            {(stamp.kind === 'seen'
              ? card.seenStampWho
              : card.seenBeforeStampWho)(stamp.who.map((p) => p.label))}
          </span>
        </>
      )}
    </Sticker>
  )
}

/** What sticks out of the case's corners: the price sticker and the
 * Aposta's stamp. NOVO is on the title's row (#1409). */
function CornerMarks({ film }: { film: BillboardFilm }) {
  const { card } = BILLBOARD
  return (
    <>
      {film.bet && (
        <>
          <BetStamp className="absolute bottom-[17px] -left-sm">
            {card.bet}
          </BetStamp>
          <span className="sr-only">{card.betHint}</span>
        </>
      )}
      {/* The title says the number to a screen reader (#1093). */}
      <span aria-hidden="true" className="absolute -top-[9px] -left-[9px]">
        <PriceSticker>{film.position}</PriceSticker>
      </span>
    </>
  )
}

/** The title, after NOVO on a film that came in with this version (#380):
 * on the title's row, not over the poster's corner, where it covered both
 * (#1409). */
function TitleRow({
  film,
  id,
  level,
  onOpen,
}: {
  film: BillboardFilm
  id: string
  level: Level
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const Title = level === 3 ? 'h3' : 'h2'
  const kind = useTitleKind()
  const title = (
    // The anchor of a tape on the home (`#filme-…`): room above for the
    // card's padding, the price sticker and a gutter (#271).
    <FilmTitle
      as={Title}
      id={id}
      title={film.title}
      original={film.originalTitle}
      href={titlePath(film.id, kind)}
      onClick={onOpen}
      before={<span className="sr-only">{film.position} </span>}
      titleClassName="scroll-mt-24 text-title-m"
    />
  )
  if (!film.new) return title
  return (
    <div className="flex min-w-0 items-start gap-sm">
      <NewSticker className="mt-xs shrink-0" />
      {title}
    </div>
  )
}

/** The film's chips and its ClassInd badge (#572), then the IMDb as a
 * linked chip. In a Session with a child, the badge is the rating that
 * let the film in, with where it came from (#1094). */
function Chips({ film }: { film: BillboardFilm }) {
  const { card } = BILLBOARD
  return (
    <div className="flex flex-wrap items-center gap-x-xs">
      {film.chips.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      {film.childRating ? (
        <span className="inline-flex items-center gap-xs">
          <AgeRating rating={film.childRating.rating} />
          <span className="text-caption text-fg-2">
            {ratingOrigin(film.childRating.from)}
          </span>
        </span>
      ) : (
        film.details.ageRating && <AgeRating rating={film.details.ageRating} />
      )}
      <AppLink
        href={film.imdbUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={LINK_CHIP}
      >
        <span className={LINK_CHIP_FACE}>
          {card.imdb(film.imdbRatingText, film.votesText)}
        </span>
      </AppLink>
    </div>
  )
}

/** A film the Falta let in by relaxing a Restrição (#358) says what puts
 * it outside the request, with the alert mark the Falta's notice carries
 * (#1229): the label above still says what was asked. */
function OutsideRequest({ film }: { film: BillboardFilm }) {
  if (!film.outsideRequest) return null
  return (
    <p className="flex items-start gap-xs text-caption text-fg">
      <Icon name="alert" size={16} className="mt-px shrink-0 text-error" />
      <span>{BILLBOARD.card.outsideRequest(film.outsideRequest)}</span>
    </p>
  )
}

/** What the card says about the film besides the reasons: who put it
 * forward (#506), the Casa's Coleção (#656) and Lista (#502), none a Fato,
 * then its awards, curated lists and critics. */
function FilmNotes({ film }: { film: BillboardFilm }) {
  const notes = [film.nomination, film.collection, film.householdList]
  const facts = [
    ...(film.awards ?? []),
    ...(film.curatedLists ?? []),
    ...(film.critics ?? []),
  ]
  return (
    <>
      {notes.map(
        (note) =>
          note && (
            <p key={note} className="text-caption text-fg">
              {note}
            </p>
          ),
      )}
      {facts.length > 0 && (
        <ul className="text-caption text-fg-2">
          {facts.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </>
  )
}

/** The synopsis, in English when TMDB has no pt-BR one (#385): a screen
 * reader reads it in English. */
function Synopsis({ film }: { film: BillboardFilm }) {
  if (!film.synopsis) return null
  return (
    <p
      lang={film.synopsisLanguage}
      className="max-w-[60ch] text-body-m text-pretty"
    >
      {film.synopsis}
    </p>
  )
}

/** The closed card's header (#934): the title, a Série's seasons, the
 * chips and who put the film forward (#506), the short line that says why
 * it is there; the rest is in the fold. */
function CompactHeader({
  film,
  id,
  level,
  onOpen,
}: {
  film: BillboardFilm
  id: string
  level: Level
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <TitleRow film={film} id={id} level={level} onOpen={onOpen} />
      {film.show && <p className="text-caption text-fg-2">{film.show}</p>}
      <Chips film={film} />
      <OutsideRequest film={film} />
      {film.nomination && (
        <p className="text-caption text-fg">{film.nomination}</p>
      )}
    </div>
  )
}

function Header({
  film,
  id,
  level,
}: {
  film: BillboardFilm
  id: string
  level: Level
}) {
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <TitleRow film={film} id={id} level={level} />
      <Synopsis film={film} />
      {film.show && (
        // A Série de TV (#512): its seasons and its episodes' runtime.
        <p className="text-caption text-fg-2">{film.show}</p>
      )}
      <Chips film={film} />
      <OutsideRequest film={film} />
      <FilmNotes film={film} />
      <FilmDetails details={film.details} density="compact" />
    </div>
  )
}

/** Whether a film has any reason of its own to show. */
const hasReason = (film: BillboardFilm, without: readonly BillboardPerson[]) =>
  film.lines.length > 0 ||
  without.length > 0 ||
  film.predictedRatings.length > 0 ||
  Boolean(film.cautiousBetReason)

const lineKeyOf = (line: BillboardLine) =>
  `${line.people.join(' ')}:${line.text}`

type WhyProps = {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  open: boolean
}

/** The card's reason, with no heading of its own (#1644): the reason
 * lines first, one per Presente (the engine gives each Presente one, the
 * section's Motivo first, else her strongest), else "sem fato", then the
 * Nota prevista. "Como chegamos nisso" stays in the film's sheet. The list
 * keeps "Por que cada um vai gostar" as its name for a screen reader. A
 * card with no reason of its own (no line, no Nota prevista, no cautious
 * Aposta) has no block: its section's title says it (#272). */
function Why({ film, people, open }: WhyProps) {
  const { card } = BILLBOARD
  const kind = useTitleKind()
  const known = byslug(people)
  const without = film.withoutFact.flatMap((slug) => known.get(slug) ?? [])
  if (!hasReason(film, without)) return null
  // An Aposta nobody has a Nota prevista for says so in one sentence
  // (#1349), not "sem fato sobre este filme" after the line of who has none.
  const betNone = film.bet && film.predictedRatings.length === 0
  const label = !open
    ? card.whyClosed
    : people.length === 1
      ? card.whyAlone
      : card.why
  const listed =
    Boolean(film.cautiousBetReason) ||
    film.lines.length > 0 ||
    without.length > 0
  return (
    <div className="col-span-2 flex flex-col gap-sm border-t border-line pt-lg min-[560px]:col-span-1 min-[560px]:col-start-2">
      {listed && (
        <ul aria-label={label} className="flex flex-col gap-2.25">
          {film.cautiousBetReason && (
            <li className="text-body-m text-fg-2">{film.cautiousBetReason}</li>
          )}
          {film.lines.map((line) => (
            <BillboardEvidence
              key={lineKeyOf(line)}
              line={line}
              people={known}
            />
          ))}
          {without.length > 0 && (
            <li className="text-body-m text-fg-2">
              {betNone
                ? card.betNone
                : card.withoutFact(namesOf(without), kind)}
            </li>
          )}
        </ul>
      )}
      <Predicted
        ratings={film.predictedRatings}
        people={people}
        explain={false}
      />
    </div>
  )
}

/** The stars and comments the Dono gave the film in this Session, kept
 * in sight after a redo and once it is closed (#272). */
function Notes({
  notes,
  marking,
}: {
  notes: BillboardNotes
  /** The Session takes marks: the stars are in their controls. */
  marking: boolean
}) {
  const { card } = BILLBOARD
  const stars = marking ? null : notes.stars
  if (stars === null && notes.comments.length === 0) return null
  return (
    <p className="col-span-2 flex flex-wrap items-center gap-x-sm gap-y-2xs text-caption text-fg-2 min-[560px]:col-span-1 min-[560px]:col-start-2">
      <span className="text-control-s uppercase">
        {marking ? card.notesComments : card.notes}
      </span>
      {stars !== null && (
        <span className="inline-flex items-center gap-xs">
          <span
            role="img"
            aria-label={card.notesStars(stars)}
            className="inline-flex text-mark-ink"
          >
            {Array.from({ length: stars }, (_, i) => (
              <CartazIcon key={i} name="star" className="size-4 fill-current" />
            ))}
          </span>
          <span aria-hidden="true">{card.notesStarsText(stars)}</span>
        </span>
      )}
      {notes.comments.map((comment) => (
        <q key={comment} className="text-fg">
          {comment}
        </q>
      ))}
    </p>
  )
}

/** Who marked Já vi, and who the engine knows saw it (#272); the poster's
 * stamp from them, or Trocar's. */
function stampOf(
  film: BillboardFilm,
  people: readonly BillboardPerson[],
  marks: FilmMarks | undefined,
): { seen: BillboardPerson[]; stamp: Stamp | null } {
  // A Já vi with no Nota is no mark (#1542).
  const marked = marks ? ratedSeen(marks) : []
  const seenBy = new Set([...marked, ...film.seen])
  const seen = people.filter((p) => seenBy.has(p.slug))
  const stamp: Stamp | null = marks?.swap
    ? { kind: 'swap' }
    : seen.length === 0
      ? null
      : marked.length > 0
        ? { kind: 'seen', who: seen }
        : { kind: 'seenBefore', who: seen }
  return { seen, stamp }
}

/** A film of the Cartaz. `marks` and `onChange` are absent when the
 * Session takes no reply (it has its Feedback). `level` 3 under a
 * section's title. */
export function BillboardCard({
  film,
  whole = film,
  people,
  first,
  level = 2,
  marks,
  onChange,
}: {
  film: BillboardFilm
  /** The film with every line, those its section says once too: what the
   * film's sheet says (#1533). */
  whole?: BillboardFilm
  people: readonly BillboardPerson[]
  first: boolean
  level?: Level
  marks?: FilmMarks
  onChange?: (marks: FilmMarks) => void
}) {
  const { seen, stamp } = stampOf(film, people, marks)
  const marking = marks !== undefined && onChange !== undefined
  // The film's sheet, from the poster and title or on "Fatos de cada
  // um" (#1533); only while the card takes marks.
  const [sheet, setSheet] = useState<'top' | 'people' | null>(null)
  const hydrated = useHydrated()
  const body = usePageBody()
  const open =
    marking && hydrated
      ? (event: MouseEvent<HTMLAnchorElement>) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          setSheet('top')
        }
      : undefined
  return (
    <article
      aria-labelledby={`filme-${film.id}`}
      data-swap={marks?.swap || undefined}
      className="group/card grid grid-cols-[112px_1fr] content-start gap-xl rounded-md border border-line bg-raised px-xl pt-2xl pb-xl min-[560px]:grid-cols-[160px_1fr] min-[900px]:grid-cols-[240px_1fr] min-[900px]:gap-x-2xl"
    >
      <Poster
        film={film}
        first={first}
        stamp={stamp}
        everyone={seen.length === people.length}
        onOpen={open}
      />
      {marking ? (
        <>
          <ClosedCard
            film={film}
            people={people}
            level={level}
            marks={marks}
            onChange={onChange}
            onOpen={open}
            onFacts={() => setSheet('people')}
          />
          {sheet !== null &&
            body !== null &&
            // Out of the Cartaz's form: the page in it posts forms of its
            // own, never nested in the reply's.
            createPortal(
              <SessionFilmSheet
                id={film.id}
                presentes={{ people, sheet: whole }}
                section={sheet === 'people' ? 'people' : undefined}
                onClose={() => setSheet(null)}
                actions={
                  <>
                    <SheetMarks
                      film={film}
                      people={people}
                      marks={marks}
                      onChange={onChange}
                    />
                    <CardWantedToggle film={film.id} className="" />
                  </>
                }
              />,
              body,
            )}
        </>
      ) : (
        <OpenCard film={film} people={people} level={level} marks={marks} />
      )}
    </article>
  )
}

/** Everything about the film, as a told Session (or one that takes no
 * reply) shows it. */
function OpenCard({
  film,
  people,
  level,
  marks,
}: {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  level: Level
  marks: FilmMarks | undefined
}) {
  return (
    <>
      <Header film={film} id={`filme-${film.id}`} level={level} />
      <Extras film={film} />
      <Why film={film} people={people} open={marks !== undefined} />
      {film.notes && <Notes notes={film.notes} marking={marks !== undefined} />}
      {film.reactions && (
        <ChosenReactions
          reactions={film.reactions}
          people={people}
          level={level}
        />
      )}
    </>
  )
}

/** The trailer, the Lista da Casa's toggle and where to watch, each on
 * its own row. */
function Extras({ film }: { film: BillboardFilm }) {
  return (
    <>
      {film.trailer && (
        <div className="col-span-2 min-[560px]:col-span-1 min-[560px]:col-start-2">
          <TrailerPlayer trailer={film.trailer} title={film.title} />
        </div>
      )}
      <CardWantedToggle film={film.id} />
      {film.watchProviders && (
        <div className="col-span-2 border-t border-line pt-lg min-[560px]:col-span-1 min-[560px]:col-start-2">
          <WatchProvidersBlock providers={film.watchProviders} />
        </div>
      )}
    </>
  )
}

type ClosedCardProps = {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  level: Level
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void
  onFacts: () => void
}

/** The closed card of a Session that takes a reply (#934): the head, the
 * reason and Trocar, Já vi and "Fatos de cada um" (#1533). The stars and
 * comments of an earlier version stay in sight (#272). */
function ClosedCard({
  film,
  people,
  level,
  marks,
  onChange,
  onOpen,
  onFacts,
}: ClosedCardProps) {
  return (
    <>
      <CompactHeader
        film={film}
        id={`filme-${film.id}`}
        level={level}
        onOpen={onOpen}
      />
      <Why film={film} people={people} open />
      {/* What the Session says of it, which the film sheet does not: the
          Coleção and the Lista da Casa (#1533). */}
      {[film.collection, film.householdList].map(
        (note) =>
          note && (
            <p
              key={note}
              className="col-span-2 text-caption text-fg min-[560px]:col-span-1 min-[560px]:col-start-2"
            >
              {note}
            </p>
          ),
      )}
      {film.notes && <Notes notes={film.notes} marking />}
      <FilmMarksControls
        film={film}
        people={people}
        marks={marks}
        onChange={onChange}
        onFacts={onFacts}
      />
    </>
  )
}
