import type {
  BillboardChosen,
  BillboardPerson,
  BillboardReaction,
} from '@filmes/engine'
import { AgeRating } from './age-rating'
import { BILLBOARD } from './billboard.copy'
import { useTitleKind } from './billboard-kind'
import { FilmDetails } from './film-details'
import { CHOSEN } from './billboard-chosen.copy'
import { Avatar } from './kit/person'
import { FilmTitle } from './kit/film-title'

// The chosen film on a closed Cartaz (#264): below "Por que", opened by
// the same dashed rule, one line per Presente with the Nota prevista the
// version stored beside her Reação ("Ana: previsto 8,3 · gostou", "Bruno:
// previsto 7,1 · deu 6 de 10"). A Presente with only one of the two has that
// one; the engine leaves out who has neither. A chosen film with no card
// (outside the Recomendação, or not among the films shown) has a block of
// its own above the cards, `ChosenFilm`, with its title, its ClassInd and
// the compact Ficha técnica, as on a card (#572), and the same lines.
// What a Presente said of it in the Feedback goes under her line, in the
// clerk's hand (#272). Each Presente is named as the Cartaz names her
// ("Você", #277), and who has no Reação closes the lines, muted ("Iara e
// Teo: sem reação", #272): the head lists every Presente.

/** The film's title level: 2 alone, 3 under a section's title. */
type Level = 2 | 3

/** One Presente's line: her name, then what was predicted and what came. */
const lineOf = (name: string, reaction: BillboardReaction) => {
  const parts = [
    reaction.predicted !== null && CHOSEN.predicted(reaction.predicted),
    reaction.rating !== null && CHOSEN.rating(reaction.rating),
    reaction.reaction !== null && CHOSEN.reaction[reaction.reaction],
  ].filter((part): part is string => typeof part === 'string')
  return CHOSEN.line(name, parts)
}

/** The Presentes' lines, under a title of the caller's, each with her
 * avatar in the Session's colour. */
function Lines({
  reactions,
  people,
}: {
  reactions: readonly BillboardReaction[]
  people: readonly BillboardPerson[]
}) {
  const known = new Map(people.map((p) => [p.slug, p]))
  const reacted = new Set(reactions.map((r) => r.person))
  const silent = people.filter((p) => !reacted.has(p.slug))
  const kind = useTitleKind()
  return (
    <ul aria-label={CHOSEN.title(kind)} className="flex flex-col gap-xs">
      {reactions.map((reaction) => {
        const person = known.get(reaction.person)
        return (
          <li
            key={reaction.person}
            className="flex items-start gap-sm text-evidence tabular-nums text-pretty"
          >
            {person && (
              <span aria-hidden="true" className="mt-px inline-flex">
                <Avatar person={person} />
              </span>
            )}
            <span className="flex flex-col gap-2xs">
              <span>{lineOf(person?.label ?? reaction.person, reaction)}</span>
              {reaction.comment && (
                <span className="font-hand text-hand-small text-ink">
                  {CHOSEN.comment(reaction.comment)}
                </span>
              )}
            </span>
          </li>
        )
      })}
      {silent.length > 0 && (
        <li className="text-meta text-ink-2">
          {CHOSEN.noReaction(BILLBOARD.names(silent))}
        </li>
      )}
    </ul>
  )
}

export function ChosenReactions({
  reactions,
  people,
  level = 2,
  bare = false,
  labelOnly = false,
}: {
  reactions: readonly BillboardReaction[]
  people: readonly BillboardPerson[]
  level?: Level
  /** The lines alone, under a title of the caller's: the told Session's
   * "Fita devolvida" (#272). */
  bare?: boolean
  /** The label alone: the lines are on the Cartaz's head (#351). */
  labelOnly?: boolean
}) {
  const Label = level === 3 ? 'h4' : 'h3'
  const kind = useTitleKind()
  if (reactions.length === 0) return null
  if (bare) return <Lines reactions={reactions} people={people} />
  return (
    <div className="col-span-2 flex flex-col gap-sm border-t border-dashed border-rule pt-lg min-[560px]:col-span-1 min-[560px]:col-start-2">
      <Label className="font-display text-label text-ink-2 uppercase">
        {CHOSEN.title(kind)}
      </Label>
      {!labelOnly && <Lines reactions={reactions} people={people} />}
    </div>
  )
}

/** The chosen film when no card shows it: its title, then each line.
 * Nothing when a card shows it or there is none. */
export function ChosenFilm({
  chosen,
  people,
}: {
  chosen: BillboardChosen | undefined
  people: readonly BillboardPerson[]
}) {
  const kind = useTitleKind()
  if (!chosen) return null
  const id = `escolhido-${chosen.id}`
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-sm rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id={id} className="font-display text-label text-ink-2 uppercase">
        {CHOSEN.title(kind)}
      </h2>
      <div className="flex items-center gap-sm">
        <FilmTitle
          as="p"
          title={chosen.title}
          year={chosen.year}
          titleClassName="font-display text-title"
        />
        {chosen.details.ageRating && (
          <AgeRating rating={chosen.details.ageRating} />
        )}
      </div>
      <FilmDetails details={chosen.details} density="compact" />
      {chosen.reactions.length > 0 && (
        <Lines reactions={chosen.reactions} people={people} />
      )}
    </section>
  )
}
