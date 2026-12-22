import { useState } from 'react'
import { LANGUAGES } from '@filmes/finder/settings'
import { buttonClass } from './ds/button-class'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'

// Her subtitle languages in order (#2047, map #2041): the first is the
// profile's `subtitleLanguage`, the rest its `subtitleFallbacks`. The order
// sets the groups of the player's Legendas list and which language starts.

const NAMES = new Map(LANGUAGES)
const nameOf = (language: string) => NAMES.get(language) ?? language
const hiddenIf = (hidden: boolean) => (hidden ? ' invisible' : '')

function Language({
  language,
  index,
  list,
  set,
}: {
  language: string
  index: number
  list: readonly string[]
  set: (next: string[]) => void
}) {
  const name = nameOf(language)
  const up = () => set(list.toSpliced(index - 1, 2, language, list[index - 1]!))
  return (
    <li className="flex min-h-touch items-center gap-2 text-body text-ink">
      <span className="flex-1">
        {index + 1}. {name}
      </span>
      <button
        type="button"
        aria-label={`Subir ${name}`}
        disabled={index === 0}
        onClick={up}
        // Out of sight where it can't act, keeping the row's columns (a
        // faded button reads as a broken one).
        className={buttonClass({ variant: 'quiet' }) + hiddenIf(index === 0)}
      >
        Subir
      </button>
      <button
        type="button"
        aria-label={`Remover ${name}`}
        disabled={list.length === 1}
        onClick={() => set(list.toSpliced(index, 1))}
        className={
          buttonClass({ variant: 'quiet' }) + hiddenIf(list.length === 1)
        }
      >
        Remover
      </button>
    </li>
  )
}

export function SubtitleLanguages({
  initial,
  onReorder,
}: {
  initial: readonly string[]
  onReorder?: () => void
}) {
  const [list, set] = useState<string[]>([...initial])
  const missing = LANGUAGES.filter(([value]) => !list.includes(value))
  return (
    <div className="flex flex-col gap-2">
      <p className="font-display text-field-label">
        Idiomas das legendas, em ordem
      </p>
      <input type="hidden" name="legenda-idioma" value={list[0]} />
      {list.slice(1).map((language) => (
        <input
          key={language}
          type="hidden"
          name="legenda-outros-idiomas"
          value={language}
        />
      ))}
      <ol className="flex flex-col">
        {list.map((language, index) => (
          <Language
            key={language}
            language={language}
            index={index}
            list={list}
            set={(next) => {
              set(next)
              onReorder?.()
            }}
          />
        ))}
      </ol>
      {missing.length > 0 && (
        <label className="flex flex-col gap-xs">
          <span className="font-display text-field-label">
            Adicionar idioma
          </span>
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
      )}
    </div>
  )
}
