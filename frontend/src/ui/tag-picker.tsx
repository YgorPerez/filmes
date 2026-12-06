import type { PopularTag, TagMatch } from '@filmes/engine'
import { useEffect, useId, useRef, useState } from 'react'
import type { TagAnswer } from '#/platform/catalog-search'
import { FIELD } from './kit/field'
import { Icon } from './kit/icon'
import { Option } from './kit/option'
import { TAG_PICKER } from './tag-picker.copy'

// The tag picker (#588, map #455): "Subgênero ou tag" in the Painel. The
// field autocompletes from the engine's `searchTags` as the Dono types,
// each result with its pt-BR label and the English name under it; a result
// or one of the popular tags under the field (`popularTags`) becomes a
// chip. A chip pulls the order ("puxa") or keeps only its films ("só"), and
// posts `tags` and, for "só", `so-tags`. Before the JavaScript the popular
// tags are checkboxes that post `tags`, and the sentence reads any other.

/** A chosen tag: its English name (what the engine takes), how it reads,
 * and whether only its films stay. */
export type TagChip = {
  readonly name: string
  readonly label: string
  readonly only: boolean
}

/** How a tag reads: its pt-BR label, else its name. */
const labelOf = (tag: Pick<TagMatch, 'name' | 'label'>) => tag.label ?? tag.name

/** The chips a request asked for, labelled by the popular tags when one
 * of them is the tag. */
export function startingTags(
  asked: { tags?: readonly string[]; onlyTags?: readonly string[] },
  popular: readonly PopularTag[],
): TagChip[] {
  const only = new Set(asked.onlyTags)
  const names = [...new Set([...(asked.tags ?? []), ...only])]
  return names.map((name) => {
    const known = popular.find((tag) => tag.name === name)
    return { name, label: known ? labelOf(known) : name, only: only.has(name) }
  })
}

/** The summary line's items for the chips: "heist", "só time loop". */
export const tagsSummary = (chips: readonly TagChip[]) =>
  chips.map((chip) =>
    chip.only ? TAG_PICKER.onlyItem(chip.label) : chip.label,
  )

/** The chips' state, as the Painel keeps it. */
export function useTagChips(initial: () => TagChip[]) {
  const [chips, setChips] = useState(initial)
  return {
    chips,
    add: (tag: Pick<TagMatch, 'name' | 'label'>) =>
      setChips((now) =>
        now.some((chip) => chip.name === tag.name)
          ? now
          : [...now, { name: tag.name, label: labelOf(tag), only: false }],
      ),
    remove: (name: string) =>
      setChips((now) => now.filter((chip) => chip.name !== name)),
    setOnly: (name: string, only: boolean) =>
      setChips((now) =>
        now.map((chip) => (chip.name === name ? { ...chip, only } : chip)),
      ),
  }
}

export type TagChips = ReturnType<typeof useTagChips>

const DEBOUNCE_MS = 300
const MIN_LENGTH = 2

/** The answer to what the field holds, searched once the Dono stops
 * typing; null with nothing to search. */
function useTagSearch(
  query: string,
  search: (text: string) => Promise<TagAnswer>,
) {
  const [answer, setAnswer] = useState<TagAnswer | null>(null)
  const [searching, setSearching] = useState(false)
  const latest = useRef(0)
  useEffect(() => {
    const text = query.trim()
    const run = ++latest.current
    const land = (found: TagAnswer | null) => {
      if (run !== latest.current) return
      setAnswer(found)
      setSearching(false)
    }
    if (text.length < MIN_LENGTH) {
      land(text === '' ? null : { query: text, refused: 'curta' })
      return
    }
    const timer = setTimeout(() => {
      setSearching(true)
      search(text).then(land, () =>
        land({ query: text, refused: 'indisponivel' }),
      )
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query, search])
  return { answer, searching }
}

/** The two halves of a chip's mode: "puxa" and "só". */
function ModeSwitch({ chip, chips }: { chip: TagChip; chips: TagChips }) {
  const half = (only: boolean, text: string) => (
    <button
      type="button"
      aria-pressed={chip.only === only}
      onClick={() => chips.setOnly(chip.name, only)}
      className="min-h-touch rounded-pill px-md font-display text-label uppercase text-ink-2 aria-pressed:bg-ink aria-pressed:text-surface"
    >
      {text}
    </button>
  )
  return (
    <span
      role="group"
      aria-label={TAG_PICKER.mode(chip.label)}
      className="inline-flex rounded-pill border border-rule"
    >
      {half(false, TAG_PICKER.pull)}
      {half(true, TAG_PICKER.only)}
    </span>
  )
}

/** A chosen tag: its label, its mode and Tirar; posts `tags` and, for
 * "só", `so-tags`. */
function Chosen({ chip, chips }: { chip: TagChip; chips: TagChips }) {
  return (
    <li className="inline-flex max-w-full items-center gap-sm rounded-pill border-2 border-ink bg-surface-2 py-xs pl-lg">
      <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
        {chip.label}
      </span>
      <ModeSwitch chip={chip} chips={chips} />
      <button
        type="button"
        aria-label={TAG_PICKER.remove(chip.label)}
        onClick={() => chips.remove(chip.name)}
        className="grid min-h-touch min-w-touch shrink-0 place-items-center"
      >
        <Icon name="close" className="size-4" />
      </button>
      <input type="hidden" name="tags" value={chip.name} />
      {chip.only && <input type="hidden" name="so-tags" value={chip.name} />}
    </li>
  )
}

/** A result to pick: the pt-BR label, the English name under it. */
function Result({ tag, onPick }: { tag: TagMatch; onPick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        aria-label={TAG_PICKER.add(labelOf(tag))}
        className="flex min-h-touch w-full flex-col items-start rounded-nav-row px-lg py-sm text-left hover:bg-surface-2"
      >
        <span className="font-semibold">{labelOf(tag)}</span>
        {tag.label !== null && (
          <span lang="en" className="text-meta text-ink-2">
            {tag.name}
          </span>
        )}
      </button>
    </li>
  )
}

/** What the search says: the tags not chosen yet, or why none. */
function Results({
  answer,
  chosen,
  onPick,
}: {
  answer: TagAnswer
  chosen: ReadonlySet<string>
  onPick: (tag: TagMatch) => void
}) {
  if ('refused' in answer)
    return (
      <p role="status" className="text-meta text-ink-2">
        {answer.refused === 'curta' ? TAG_PICKER.short : TAG_PICKER.failed}
      </p>
    )
  const tags = answer.found.filter((tag) => !chosen.has(tag.name))
  if (tags.length === 0)
    return (
      <p role="status" className="text-meta text-ink-2">
        {TAG_PICKER.none}
      </p>
    )
  return (
    <ul className="flex flex-col rounded-card border border-rule bg-surface">
      {tags.map((tag) => (
        <Result key={tag.name} tag={tag} onPick={() => onPick(tag)} />
      ))}
    </ul>
  )
}

/** The popular tags not chosen yet, each a button that adds it. */
function Popular({
  popular,
  chosen,
  onPick,
}: {
  popular: readonly PopularTag[]
  chosen: ReadonlySet<string>
  onPick: (tag: PopularTag) => void
}) {
  const left = popular.filter((tag) => !chosen.has(tag.name))
  if (left.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-sm">
      <span className="font-display text-label text-ink-2 uppercase">
        {TAG_PICKER.popular}
      </span>
      {left.map((tag) => (
        <button
          key={tag.name}
          type="button"
          onClick={() => onPick(tag)}
          aria-label={TAG_PICKER.add(labelOf(tag))}
          className="inline-flex min-h-touch items-center gap-xs rounded-pill border border-rule px-lg text-meta font-semibold"
        >
          <Icon name="plus" className="size-3.5 shrink-0" />
          {labelOf(tag)}
        </button>
      ))}
    </div>
  )
}

/** Before the JavaScript: the popular tags as checkboxes. */
function PlainPopular({
  popular,
  chosen,
}: {
  popular: readonly PopularTag[]
  chosen: ReadonlySet<string>
}) {
  return (
    <div className="flex flex-wrap gap-sm">
      {popular.map((tag) => (
        <Option
          key={tag.name}
          name="tags"
          value={tag.name}
          defaultChecked={chosen.has(tag.name)}
        >
          {labelOf(tag)}
        </Option>
      ))}
    </div>
  )
}

export function TagPicker({
  popular,
  chips,
  search,
  live,
}: {
  /** The tags of the most Candidatos (`popularTags`). */
  popular: readonly PopularTag[]
  /** The chips' state (`useTagChips`). */
  chips: TagChips
  /** The tag vocabulary's search (`searchTags`). */
  search: (text: string) => Promise<TagAnswer>
  /** The JavaScript runs: the field searches and the chips show. */
  live: boolean
}) {
  const field = useId()
  const hint = useId()
  const [query, setQuery] = useState('')
  const { answer, searching } = useTagSearch(live ? query : '', search)
  const chosen = new Set(chips.chips.map((chip) => chip.name))
  const pick = (tag: Pick<TagMatch, 'name' | 'label'>) => {
    chips.add(tag)
    setQuery('')
  }
  if (!live)
    return (
      <div
        role="group"
        aria-label={TAG_PICKER.label}
        className="flex flex-col gap-sm"
      >
        <span className="font-display text-field-label">
          {TAG_PICKER.label}
        </span>
        <PlainPopular popular={popular} chosen={chosen} />
      </div>
    )
  return (
    <div className="flex flex-col gap-sm">
      <label htmlFor={field} className="font-display text-field-label">
        {TAG_PICKER.label}
      </label>
      {chips.chips.length > 0 && (
        <ul aria-label={TAG_PICKER.label} className="flex flex-wrap gap-sm">
          {chips.chips.map((chip) => (
            <Chosen key={chip.name} chip={chip} chips={chips} />
          ))}
        </ul>
      )}
      <input
        id={field}
        type="search"
        value={query}
        placeholder={TAG_PICKER.placeholder}
        aria-describedby={hint}
        aria-busy={searching}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault()
        }}
        autoComplete="off"
        enterKeyHint="search"
        className={`${FIELD} w-full`}
      />
      <p id={hint} className="text-meta text-ink-2">
        {searching ? TAG_PICKER.searching : TAG_PICKER.hint}
      </p>
      {answer && <Results answer={answer} chosen={chosen} onPick={pick} />}
      <Popular popular={popular} chosen={chosen} onPick={pick} />
    </div>
  )
}
