import { householdActionSubmit } from '#/content/household-mutations'
import { AppLink } from '#/ui/app-link'
import type { StreamingService } from '@filmes/engine'
import { useRef, useState, type RefObject } from 'react'
import { ARRIVALS_PATH } from '#/content/arrivals'
import { householdActionPath } from '#/content/household-form'
import type { HouseholdServices } from '#/platform/households'
import { SERVICES } from './household-services.copy'
import { buttonClass } from './ds/button-class'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { FoldSection } from './ds/fold-section'
import { useHydrated } from './mutation-submit'
import { useMarkedAtHydration } from './marked-at-hydration'
import { ValidatedForm } from './post-form'
import { asHeld } from './service-ids'
import { ServiceLogo } from './service-logo'
import { BusyLabel } from './ds/busy-label'

// A Casa's Serviços (#494), on its page between "Quem está" and the bottom
// folds: the streaming services it has, which Só o que temos reads. The
// most common services of Brazil (TMDB's list, JustWatch's data, in its
// order) are logo toggles; the rest come up by name in a search under
// them. One form posts every marked one (`acao=servicos`, `servico` per
// id), and "dados: JustWatch" goes wherever its data shows. Without the
// list, the Casa's own are there to take out, and nothing to put in.
// With Serviços, a link leads to the Chegou page (#1176): what arrived on
// them. Folded by default (#938): a Casa sets them once, and its summary names
// the ones it has; it opens when its form came back.

/** How many of the list are toggles; the rest are found by name. */
const COMMON_SERVICES = 12

/** At most this many search results show at once. */
const MATCHES = 8

/** Lower case without accents, for the search. */
const folded = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** One service as a toggle: its logo and name, marked when the Casa has
 * it. */
function Toggle({
  service,
  checked,
  onChange,
}: {
  service: { id: number; name: string | null; logo: string | null }
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const name = service.name ?? SERVICES.unknownName(service.id)
  return (
    <li className="flex">
      <label className="flex min-h-touch w-full cursor-pointer items-center gap-sm rounded-card border-(length:--border-width-stroke) border-rule bg-surface px-sm py-xs has-checked:border-2 has-checked:border-ink has-checked:bg-surface-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
        <input
          type="checkbox"
          name="servico"
          value={service.id}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="size-5 shrink-0 accent-ink"
        />
        <ServiceLogo name={name} logo={service.logo} />
        <span className="min-w-0 font-display text-control text-ink">
          {name}
        </span>
      </label>
    </li>
  )
}

const GRID = 'grid grid-cols-1 gap-sm min-[420px]:grid-cols-2 sm:grid-cols-3'

type OthersProps = {
  rest: readonly StreamingService[]
  picked: ReadonlySet<number>
  toggle: (id: number, on: boolean) => void
}

/** The services not among the common ones: the Casa's always, and the
 * ones whose name has what was typed. */
function Others({ rest, picked, toggle }: OthersProps) {
  const [query, setQuery] = useState('')
  // The search answers only with the JavaScript: until the page hydrates,
  // what is typed would be lost, so it waits disabled (#984).
  const live = useHydrated()
  // The Casa's, and each one toggled here, stay in place when unmarked.
  const [kept, setKept] = useState<ReadonlySet<number>>(
    () => new Set(rest.filter((s) => picked.has(s.id)).map((s) => s.id)),
  )
  const typed = folded(query.trim())
  const pattern = new RegExp(typed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const found =
    typed === '' ? [] : rest.filter((s) => pattern.test(folded(s.name)))
  const matches = found.filter((s) => !kept.has(s.id)).slice(0, MATCHES)
  const shown = [...rest.filter((s) => kept.has(s.id)), ...matches]
  return (
    <div className="flex flex-col gap-sm border-t border-rule pt-lg">
      <FieldLabel label={SERVICES.search} hint={SERVICES.searchHint}>
        <input
          type="search"
          value={query}
          disabled={!live}
          placeholder={SERVICES.searchPlaceholder}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
          autoComplete="off"
          enterKeyHint="search"
          className={`${FIELD} w-full`}
        />
      </FieldLabel>
      {typed !== '' && found.length === 0 && (
        <p className="text-meta text-ink-2">{SERVICES.noMatch(query.trim())}</p>
      )}
      {shown.length > 0 && (
        <ul aria-label={SERVICES.search} className={GRID}>
          {shown.map((service) => (
            <Toggle
              key={service.id}
              service={service}
              checked={picked.has(service.id)}
              onChange={(on) => {
                setKept((now) => new Set(now).add(service.id))
                toggle(service.id, on)
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

/** The Serviços picked on the form: the Casa's, then each pressed. A
 * service marked or unmarked before the page hydrates counts as the box
 * shows it, read under `boxes` (#984). */
function usePicked(
  services: HouseholdServices,
  boxes: RefObject<HTMLElement | null>,
) {
  const { marked, mark } = useMarkedAtHydration(boxes, () =>
    services.chosen.map((s) => String(s.id)),
  )
  const picked: ReadonlySet<number> = new Set([...marked].map(Number))
  const toggle = (id: number, on: boolean) => mark(String(id), on)
  return { picked, toggle }
}

/** The form's foot: Salvar, and the list's source when it came. */
function ServicesSubmit({ busy, listed }: { busy: boolean; listed: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-md">
      <button
        type="submit"
        disabled={busy}
        className={buttonClass({ variant: 'secondary' })}
      >
        <BusyLabel
          busy={busy}
          label={SERVICES.save}
          pending={SERVICES.saving}
        />
      </button>
      {listed && (
        <span className="text-source text-ink-2">{SERVICES.attribution}</span>
      )}
    </div>
  )
}

/** The fold's summary: the Casa's services, or what to do with none. */
const summaryOf = (services: HouseholdServices) =>
  services.chosen.length === 0
    ? SERVICES.pick
    : services.chosen
        .map((s) => s.name ?? SERVICES.unknownName(s.id))
        .join(', ')

type HouseholdServicesSectionProps = {
  /** The Casa's slug. */
  household: string
  services: HouseholdServices
  /** Open from the start (#1044): the default. */
  open?: boolean
}

export function HouseholdServicesSection({
  household,
  services,
  open = true,
}: HouseholdServicesSectionProps) {
  const boxes = useRef<HTMLDivElement>(null)
  const { picked, toggle } = usePicked(services, boxes)
  // A service TMDB lists under another id shows under the Casa's (#938).
  const held = new Set(services.chosen.map((s) => s.id))
  const offered =
    services.offered === null ? null : asHeld(services.offered, held)
  const common = offered?.slice(0, COMMON_SERVICES) ?? []
  const rest = offered?.slice(COMMON_SERVICES) ?? []
  // The Casa's that the list does not give (or all, without it).
  const listed = new Set(offered?.map((s) => s.id))
  const unlisted = services.chosen.filter((s) => !listed.has(s.id))
  return (
    <FoldSection
      id="servicos"
      title={SERVICES.title}
      summary={summaryOf(services)}
      open={open}
    >
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {SERVICES.lead}
      </p>
      <ValidatedForm
        submit={householdActionSubmit}
        values={{ acao: 'servicos' }}
        action={householdActionPath(household)}
        label={SERVICES.title}
        className="flex flex-col gap-lg"
      >
        {(busy) => (
          <>
            {offered === null && (
              <p className="text-meta text-ink-2">
                {SERVICES.offline}
                {unlisted.length === 0 && ` ${SERVICES.none}`}
              </p>
            )}
            <div ref={boxes} className="flex flex-col gap-lg">
              {common.length + unlisted.length > 0 && (
                <ul
                  aria-label={
                    offered === null ? SERVICES.title : SERVICES.common
                  }
                  className={GRID}
                >
                  {[...common, ...unlisted].map((service) => (
                    <Toggle
                      key={service.id}
                      service={service}
                      checked={picked.has(service.id)}
                      onChange={(on) => toggle(service.id, on)}
                    />
                  ))}
                </ul>
              )}
              {rest.length > 0 && (
                <Others rest={rest} picked={picked} toggle={toggle} />
              )}
            </div>
            <ServicesSubmit busy={busy} listed={offered !== null} />
          </>
        )}
      </ValidatedForm>
      {services.chosen.length > 0 && (
        <AppLink
          href={ARRIVALS_PATH}
          className="flex min-h-touch items-center self-start text-meta text-ink underline underline-offset-3"
        >
          {SERVICES.arrivals}
        </AppLink>
      )}
    </FoldSection>
  )
}
