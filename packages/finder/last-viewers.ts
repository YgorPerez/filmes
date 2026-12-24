/** Who watched last on this device: one profile, or a group and who chose.
 * Each device keeps its own (the web in the browser, the app on the phone or
 * the TV), so two devices of the same Casa start on different profiles. */
export type LastViewers = { people: readonly string[]; chooser: string }

/** Where "Quem está assistindo?" starts: the group already marked, who
 * chooses first, or the profile that OK or a tap confirms. */
export type PickerStart = { ids?: string[]; focus?: string }

export function pickerStart(
  profiles: readonly { person: string }[],
  last?: LastViewers | null,
): PickerStart {
  const present = (last?.people ?? []).filter(
    (id, index, all) =>
      all.indexOf(id) === index && profiles.some((p) => p.person === id),
  )
  if (present.length >= 2) {
    const chooser = present.find((id) => id === last?.chooser)
    return {
      ids: chooser
        ? [chooser, ...present.filter((id) => id !== chooser)]
        : present,
    }
  }
  return { focus: present[0] ?? profiles[0]?.person }
}

/** What the device stores for the Casa, ready for JSON. */
export function rememberedViewers(
  household: string,
  viewers: readonly { person: string }[],
  chooser: { person: string },
) {
  return {
    household,
    people: viewers.map((viewer) => viewer.person),
    chooser: chooser.person,
  }
}

/** The stored value for this Casa, or nothing when it is another Casa's or
 * does not parse: a device signed into a new Casa starts on its first
 * profile. */
export function readLastViewers(
  value: unknown,
  household: string,
): LastViewers | undefined {
  if (typeof value === 'string') {
    try {
      return readLastViewers(JSON.parse(value), household)
    } catch {
      return undefined
    }
  }
  if (!(value instanceof Object)) return undefined
  const stored = value as Record<string, unknown>
  const { people, chooser } = stored
  if (
    stored.household !== household ||
    typeof chooser !== 'string' ||
    !Array.isArray(people) ||
    !people.every((id) => typeof id === 'string')
  )
    return undefined
  return { people: people as string[], chooser }
}

/** Whom the phone opens on at launch, with no picker (#2149): the last
 * profile or group, whoever chose first; a Casa of one, that one. Nobody
 * when no one is remembered, someone left the Casa or a profile has a PIN
 * to type: then "Quem está assistindo?" asks. The TV always asks. */
export function launchViewers<P extends { person: string; locked?: boolean }>(
  profiles: readonly P[],
  last?: LastViewers | null,
): { viewers: P[]; chooser: P } | undefined {
  const find = (id: string) => profiles.find((p) => p.person === id)
  const people = last
    ? [last.chooser, ...last.people.filter((id) => id !== last.chooser)]
    : profiles.length === 1
      ? [profiles[0].person]
      : []
  const viewers = people.map(find)
  if (!viewers.length || viewers.some((p) => !p || p.locked)) return undefined
  const present = viewers as P[]
  return { viewers: present, chooser: present[0] }
}

/** How long a second Back at Início has to close the app. */
export const EXIT_WINDOW_MS = 2000
export const EXIT_HINT = 'Volte de novo para sair'

/** A Back this soon after Início came is one more of those that brought her
 * there (#3327): the TV's remote gets ahead of the page. */
const ARRIVAL_MS = 700

/** Back at Início (#2149): the first press warns with `EXIT_HINT`, a
 * second within `EXIT_WINDOW_MS` closes the app. */
export function exitGuard() {
  let warned: number | undefined
  let arrived: number | undefined
  return {
    /** Início is on the screen. */
    arrive(now: number) {
      arrived = now
    },
    press(now: number): 'warn' | 'exit' | 'stay' {
      if (arrived !== undefined && now - arrived <= ARRIVAL_MS) return 'stay'
      if (warned !== undefined && now - warned <= EXIT_WINDOW_MS) {
        warned = undefined
        return 'exit'
      }
      warned = now
      return 'warn'
    },
    reset() {
      warned = undefined
    },
  }
}
