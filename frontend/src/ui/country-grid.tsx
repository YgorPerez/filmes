import {
  COUNTRY_SEARCH,
  countriesFound,
  type CountryTile,
} from '@filmes/finder/country-search'
import { type ReactNode, useId, useState } from 'react'
import { cx } from './ds/cx'
import { CountryFlag } from './ds/country-flag'
import { TextField } from './ds/field'

// "Ver tudo" by country (#4522): a grid of flags with a search over it. A country opens under its row, one at a time.
// The order is the caller's. The app's is `packages/finder/country-grid.tsx`.

export function CountryGrid<T extends CountryTile>({
  countries,
  children,
}: {
  countries: readonly T[]
  /** What a country opens. */
  children: (country: T) => ReactNode
}) {
  const [typed, type] = useState('')
  const [open, setOpen] = useState<string>()
  const panel = useId()
  const found = countriesFound(countries, typed)
  return (
    <div className="flex flex-col gap-group">
      <TextField
        type="search"
        label={COUNTRY_SEARCH.label}
        placeholder={COUNTRY_SEARCH.placeholder}
        icon="search"
        value={typed}
        onChange={(event) => type(event.target.value)}
      />
      {/* There from the start: a screen reader hears what enters it. */}
      <p role="status" className="text-body-m text-fg-2 empty:hidden">
        {found.length === 0 && COUNTRY_SEARCH.none(typed)}
      </p>
      {/* `dense`: the tiles after an open one still fill its row. */}
      <ul className="grid grid-flow-row-dense grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
        {found.map((country) => {
          const shown = open === country.code
          return (
            <li key={country.code} className="contents">
              <Tile
                country={country}
                panel={shown ? panel : undefined}
                turn={() => setOpen(shown ? undefined : country.code)}
              />
              {shown && (
                <div
                  id={panel}
                  className="col-span-full rounded-md bg-sunken p-3 text-body-m"
                >
                  {children(country)}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const Tile = ({
  country: { code, name, detail, language },
  panel,
  turn,
}: {
  country: CountryTile
  /** What it opened, while it is open. */
  panel: string | undefined
  turn: () => void
}) => (
  <button
    type="button"
    aria-expanded={panel !== undefined}
    aria-controls={panel}
    onClick={turn}
    className={cx(
      'flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-md border p-2 pt-3 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg',
      panel === undefined
        ? 'border-line bg-raised hover:bg-sunken'
        : 'border-brand bg-brand-tint',
    )}
  >
    <CountryFlag code={code} size="tile" />
    <span className="max-w-full text-control-s break-words">{name}</span>
    <bdi
      lang={language ?? undefined}
      className="line-clamp-3 max-w-full text-caption break-words text-fg-2 tabular-nums"
    >
      {detail}
    </bdi>
  </button>
)
