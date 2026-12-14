import type { PopularTag, TagMatch } from '@filmes/engine'
import { useState, useEffect, useId, useRef } from 'react'
import { controlValues } from './session-actions'
import type { TagAnswer } from '#/platform/catalog-search'
import { FIELD } from './ds/field-class'
import { InlineIcon as Icon } from './ds/icons'
import { Option } from './ds/option'
import { TAG_PICKER, type TagChip, labelOf } from './tag-chips'

/** The chips' state, as the Painel keeps it. */
export function useTagChips(initial: () => TagChip[]) {
  const [chips, setChips] = useState(initial)
  return {
    chips,
    add: (tag: Pick<TagMatch, 'name' | 'label'>) =>
      setChips((now) =>
        now.some((chip) => chip.name === tag.name)
          ? now
          : [...now, { name: tag.name, label: labelOf(tag) }],
      ),
    remove: (name: string) =>
      setChips((now) => now.filter((chip) => chip.name !== name)),
  }
}

type TagChips = ReturnType<typeof useTagChips>

// The tag picker (#588, map #455): "Subgênero ou tag" in the Painel. The
// field autocompletes from the engine's `searchTags` as the Dono types,
// each result with its pt-BR label and the English name under it; a result
// or one of the popular tags under the field (`popularTags`) becomes a
// chip, which pulls the order and posts `tags`. Keeping only a tag's films,
// or turning a tag away, is the filter sheet's (#989). Before the
// JavaScript the popular tags are checkboxes that post `tags`, and the
// sentence reads any other.

const DEBOUNCE_MS = 300

const MIN_LENGTH = 2

/** The answer to what the field holds, searched once the Dono stops
 * typing; null with nothing to search, and "curta" under 2 letters. */
function useTagSearch(
  query: string,
  search: (text: string) => Promise<TagAnswer>,
) {
  const text = query.trim()
  const short = text.length < MIN_LENGTH
  const [found, setFound] = useState<TagAnswer | null>(null)
  const [searching, setSearching] = useState(false)
  const latest = useRef(0)
  useEffect(() => {
    const run = ++latest.current
    if (short) return
    const land = (answer: TagAnswer) => {
      if (run !== latest.current) return
      setFound(answer)
      setSearching(false)
    }
    const timer = setTimeout(() => {
      setSearching(true)
      search(text).then(land, () =>
        land({ query: text, refused: 'indisponivel' }),
      )
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text, short, search])
  if (text === '') return { answer: null, searching: false }
  if (short)
    return {
      answer: { query: text, refused: 'curta' } as TagAnswer,
      searching: false,
    }
  return { answer: found, searching }
}

/** A chosen tag: its label and Tirar; posts `tags`. The chosen look of
 * `ds/chosen.ts`, always on (#1283). */
function Chosen({ chip, chips }: { chip: TagChip; chips: TagChips }) {
  return (
    <li
      ref={controlValues({ tags: chip.name })}
      className="inline-flex max-w-full items-center gap-sm rounded-pill border-(length:--border-width-stroke) border-brand bg-brand-tint py-xs pl-lg font-bold text-fg"
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">{chip.label}</span>
      <button
        type="button"
        aria-label={TAG_PICKER.remove(chip.label)}
        onClick={() => chips.remove(chip.name)}
        className="grid min-h-touch min-w-touch shrink-0 place-items-center"
      >
        <Icon name="close" className="size-4" />
      </button>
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

type TagPickerProps = {
  /** The tags of the most Candidatos (`popularTags`). */
  popular: readonly PopularTag[]
  /** The chips' state (`useTagChips`). */
  chips: TagChips
  /** The tag vocabulary's search (`searchTags`). */
  search: (text: string) => Promise<TagAnswer>
  /** The JavaScript runs: the field searches and the chips show. */
  live: boolean
  /** The line under the field, when not the plain one: Pedir filme's
   * Tags step says where the "só" and the "sem" of a tag are. */
  hint?: string
}

export function TagPicker({
  popular,
  chips,
  search,
  live,
  hint: said = TAG_PICKER.hint,
}: TagPickerProps) {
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
        {searching ? TAG_PICKER.searching : said}
      </p>
      {answer && <Results answer={answer} chosen={chosen} onPick={pick} />}
      <Popular popular={popular} chosen={chosen} onPick={pick} />
    </div>
  )
}
