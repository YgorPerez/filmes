import { type MouseEvent, useState } from 'react'
import { optionLabel } from '@filmes/finder/settings'
import { Button } from './ds/button'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'

// The languages of her audio (#3937) or of her subtitles (#2047) in order, in
// Reprodução: what starts by itself follows it, and so do the groups of the
// player's Legendas list.

type Options = readonly (readonly [string, string])[]

function Language({
  name,
  index,
  list,
  set,
}: {
  name: string
  index: number
  list: readonly string[]
  set: (next: string[]) => void
}) {
  function up({ currentTarget }: MouseEvent<HTMLButtonElement>) {
    set(list.toSpliced(index - 1, 2, list[index]!, list[index - 1]!))
    // At the top "Subir" goes: the keyboard stays on the row.
    if (index === 1)
      (currentTarget.nextElementSibling as HTMLElement | null)?.focus()
  }
  return (
    <li className="flex min-h-control items-center gap-2 text-body-m text-fg">
      <span className="flex-1">
        {index + 1}. {name}
      </span>
      <Button
        type="button"
        aria-label={`Subir ${name}`}
        disabled={index === 0}
        onClick={up}
        // Out of sight where it can't act, keeping the row's columns (a
        // faded button reads as a broken one).
        variant="quiet"
        className={index === 0 ? 'invisible' : undefined}
      >
        Subir
      </Button>
      <Button
        type="button"
        aria-label={`Remover ${name}`}
        disabled={list.length === 1}
        onClick={() => set(list.toSpliced(index, 1))}
        variant="quiet"
        className={list.length === 1 ? 'invisible' : undefined}
      >
        Remover
      </Button>
    </li>
  )
}

/** The languages that are not in the list yet, each put at its end. */
function MoreLanguages({
  add,
  options,
  list,
  set,
}: {
  add: string
  options: Options
  list: readonly string[]
  set: (next: string[]) => void
}) {
  const hers = new Set(list)
  const missing = options.filter(([value]) => !hers.has(value))
  if (!missing.length) return null
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-control-s">{add}</span>
      <NativeSelect
        value=""
        onChange={(event) => set([...list, event.currentTarget.value])}
      >
        <NativeSelectOption value="">Escolha um idioma</NativeSelectOption>
        {missing.map(([value, label]) => (
          <NativeSelectOption key={value} value={value}>
            {label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  )
}

/** Her languages in order, as the form `fields` post them: the first, then the
 * others, or all under one name. */
export function LanguageList({
  title,
  add,
  options,
  fields: [first, rest],
  initial,
  onReorder,
}: {
  title: string
  /** The label of the languages she can still add. */
  add: string
  options: Options
  fields: readonly [first: string, rest: string]
  initial: readonly string[]
  onReorder: () => void
}) {
  const [list, set] = useState<readonly string[]>(initial)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-control-s">{title}</p>
      {list.map((language, index) => (
        <input
          key={language}
          type="hidden"
          name={index ? rest : first}
          value={language}
        />
      ))}
      <ol className="flex flex-col">
        {list.map((language, index) => (
          <Language
            key={language}
            name={optionLabel(options, language)}
            index={index}
            list={list}
            set={(next) => {
              set(next)
              onReorder()
            }}
          />
        ))}
      </ol>
      <MoreLanguages {...{ add, options, list, set }} />
    </div>
  )
}
