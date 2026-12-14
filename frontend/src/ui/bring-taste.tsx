import { AppLink } from '#/ui/app-link'
import { importsPath } from '#/content/paths'
import { IMPORT_SOURCES, sourcePath } from '#/content/imports-search'
import { BRING_TASTE } from './bring-taste.copy'
import { FoldRow } from './kit/fold-row'

// "Traga o seu gosto" (#1512) and "Traga o gosto de <nome>" (#1538): every
// source the import reads as its own card, each opening its row of the
// Pessoa's import page.

type Whose = {
  /** Her slug. */
  person: string
  name: string
  /** The logged-in Dono's own taste. */
  self: boolean
}

/** The source cards, then the line that points to the rating. */
export function BringTasteSources({
  person,
  self,
  orRate,
}: Omit<Whose, 'name'> & {
  /** The line under the cards. */
  orRate: string
}) {
  const imports = importsPath(person, self)
  const sources = BRING_TASTE.sources(self)
  return (
    <>
      <ul
        aria-label={BRING_TASTE.sourcesLabel}
        className="grid grid-cols-2 gap-xs min-[560px]:grid-cols-3"
      >
        {IMPORT_SOURCES.map((source) => {
          const { name: label, hint } = sources[source]
          return (
            <li key={source} className="flex">
              <AppLink
                href={sourcePath(imports, source)}
                className="flex min-h-14 w-full flex-col justify-center gap-2xs rounded-md border border-line px-md py-sm text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
              >
                <span className="text-title-s">{label}</span>
                <span className="text-caption text-pretty text-fg-2">
                  {hint}
                </span>
              </AppLink>
            </li>
          )
        })}
      </ul>
      <p className="text-body-m text-pretty text-fg-2">{orRate}</p>
    </>
  )
}

/** Avaliar's head (#1538): while she has no Nota and no import, one line,
 * "Trazer de outro site", that opens on every source (#1596: the seven
 * cards above the grid pushed the first poster a third of the way down);
 * after, one discreet line to the import page. */
export function BringTaste({
  person,
  name,
  self,
  open,
}: Whose & {
  /** No Nota and no import yet. */
  open: boolean
}) {
  if (!open)
    return (
      <p className="text-body-m text-pretty text-fg-2">
        {BRING_TASTE.line(name, self)}{' '}
        <AppLink
          href={importsPath(person, self)}
          className="text-fg underline underline-offset-3"
        >
          {BRING_TASTE.lineLink}
        </AppLink>
      </p>
    )
  return (
    <FoldRow id="trazer-gosto" summary={BRING_TASTE.fold}>
      <p className="text-body-m text-pretty text-fg-2">
        {BRING_TASTE.text(name, self)}
      </p>
      <BringTasteSources
        person={person}
        self={self}
        orRate={BRING_TASTE.orRateBelow(name, self)}
      />
    </FoldRow>
  )
}
