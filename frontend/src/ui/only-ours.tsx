import type { OnlyOursChoice, ServiceChoice } from '#/platform/only-ours'
import { Option } from './kit/option'
import { ONLY_OURS } from './only-ours.copy'
import { asHeld } from './service-ids'
import { ServiceLogo } from './service-logo'

// Só o que temos (#500) on Nova Sessão and on the edit form: a chip
// (`so-o-que-temos`) among the Restrições. With a Casa that has Serviços,
// the line under it names them and they are what the Session asks for:
// Nova Sessão leaves them to the engine, which takes the Casa's when the
// Session opens; the edit form sends them (`servico`, hidden). With no
// such Casa, the chip opens a picker of the most common services of
// Brazil, for this Session only: CSS shows it while the chip is on, so it
// works before the JavaScript.

/** How many of TMDB's list the picker shows: the most common. */
const COMMON_SERVICES = 12

const nameOf = (service: ServiceChoice) =>
  service.name ?? ONLY_OURS.unknownName(service.id)

/** The most common services, and the ones asked that are not among them. */
function pickable(
  offered: readonly ServiceChoice[] | null,
  chosen: ReadonlySet<number>,
): ServiceChoice[] {
  // A service TMDB lists under another id shows under the asked one (#938).
  const common = asHeld((offered ?? []).slice(0, COMMON_SERVICES), chosen)
  const shown = new Set(common.map((s) => s.id))
  const others = [...chosen]
    .filter((id) => !shown.has(id))
    .map(
      (id) =>
        offered?.find((s) => s.id === id) ?? { id, name: null, logo: null },
    )
  return [...common, ...others]
}

/** One service to mark: its logo and name. */
function Service({
  service,
  checked,
}: {
  service: ServiceChoice
  checked: boolean
}) {
  return (
    <li className="flex">
      <label className="flex min-h-touch w-full cursor-pointer items-center gap-sm rounded-card border-(length:--border-width-stroke) border-rule bg-surface px-sm py-xs has-checked:border-2 has-checked:border-ink has-checked:bg-surface-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
        <input
          type="checkbox"
          name="servico"
          value={service.id}
          defaultChecked={checked}
          className="size-5 shrink-0 accent-ink"
        />
        <ServiceLogo
          name={nameOf(service)}
          logo={service.logo}
          className="size-6"
        />
        <span className="min-w-0 font-display text-control text-ink">
          {nameOf(service)}
        </span>
      </label>
    </li>
  )
}

/** The services to mark for this Session, shown while the chip is on. */
function Picker({
  offered,
  chosen,
}: {
  offered: readonly ServiceChoice[] | null
  chosen: ReadonlySet<number>
}) {
  const services = pickable(offered, chosen)
  return (
    <fieldset className="hidden flex-col gap-sm group-has-[[name=so-o-que-temos]:checked]/ours:flex">
      <legend className="sr-only">{ONLY_OURS.picker}</legend>
      <p className="text-meta text-ink-2">{ONLY_OURS.pickLead}</p>
      {services.length === 0 ? (
        <p className="text-meta text-ink-2">{ONLY_OURS.noList}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-sm min-[420px]:grid-cols-2 sm:grid-cols-3">
          {services.map((service) => (
            <Service
              key={service.id}
              service={service}
              checked={chosen.has(service.id)}
            />
          ))}
        </ul>
      )}
      {offered !== null && (
        <span className="text-source text-ink-2">{ONLY_OURS.attribution}</span>
      )}
    </fieldset>
  )
}

/** The chip, and under it the Casa's services or the picker. `asked` is
 * Só o que temos as the form starts with it (on when present);
 * `sendHousehold` posts the Casa's services with the chip. */
export function OnlyOurs({
  choice,
  asked,
  sendHousehold = false,
}: {
  choice: OnlyOursChoice
  asked?: { readonly services?: readonly number[] }
  sendHousehold?: boolean
}) {
  const { household } = choice
  return (
    <div className="group/ours flex flex-col gap-sm">
      <div className="flex flex-wrap items-center gap-x-md gap-y-xs">
        <Option name="so-o-que-temos" defaultChecked={asked !== undefined}>
          {ONLY_OURS.chip}
        </Option>
        {household && (
          <span className="text-meta text-ink-2">
            {ONLY_OURS.fromHousehold(
              household.services.map(nameOf),
              household.name,
            )}
          </span>
        )}
      </div>
      {household ? (
        sendHousehold &&
        household.services.map((service) => (
          <input
            key={service.id}
            type="hidden"
            name="servico"
            value={service.id}
          />
        ))
      ) : (
        <Picker offered={choice.offered} chosen={new Set(asked?.services)} />
      )}
    </div>
  )
}
