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
