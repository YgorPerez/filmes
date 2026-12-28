import { useEffect, useEffectEvent, useState } from 'react'
import { pickerStart, type LastViewers } from './last-viewers'
import { MENU_ROWS } from './profile-menu'

type Person = { person: string; name: string }

/** What "Quem vai assistir?" says while she puts a group together. */
function groupHint(group: readonly Person[]) {
  const [chooser] = group
  if (!chooser) return 'Comece por quem escolhe o título.'
  return group.length < 2
    ? `${chooser.name} escolhe. Inclua quem vai assistir junto.`
    : `${chooser.name} escolhe, e o título começa de onde parou.`
}

/** The state of "Quem vai assistir?", the same on the site and in the app:
 * the profiles, with this device's last choice already marked, so one tap or
 * OK confirms. Alone, a tap goes in. In a group the first tapped chooses,
 * and choosing another profile keeps everyone in the group. */
export function useViewerChoice<T extends Person>(
  profiles: readonly T[],
  last?: LastViewers | null,
  /** She came to put a group together (#3672). */
  several = false,
) {
  const [start] = useState(() =>
    several ? { ids: [], focus: undefined } : pickerStart(profiles, last),
  )
  const [ids, setIds] = useState(start.ids)
  const [touched, setTouched] = useState(false)
  function change(next: string[] | undefined) {
    setTouched(true)
    setIds(next)
  }
  // Keep the chooser first for PIN prompts and group shelves.
  const group = ids?.flatMap(
    (id) => profiles.find((p) => p.person === id) ?? [],
  )
  const ready = group && group.length >= 2 ? group : undefined
  return {
    title: 'Quem vai assistir?',
    /** The group, whoever chooses first; none while she watches alone. */
    group,
    /** Whether this device's last group is still as it came back. */
    restored: !touched && !!start.ids?.length,
    /** Where the focus starts, alone or with a group to put together. */
    focus:
      several && !touched ? profiles[0]?.person : ids ? undefined : start.focus,
    /** In or out of the group. */
    toggle: ({ person }: Person) =>
      ids &&
      change(
        ids.includes(person)
          ? ids.filter((id) => id !== person)
          : [...ids, person],
      ),
    hint: group && groupHint(group),
    /** Who may choose, and the way on: once there are two. */
    ready: ready && {
      chooser: ready[0],
      actors: profiles.filter((p) => ids?.includes(p.person)),
      choose: ({ person }: Person) =>
        change([
          person,
          ...ready.map((p) => p.person).filter((id) => id !== person),
        ]),
      submit: `Continuar com ${ready.length} pessoas`,
    },
    /** From alone to a group and back; none in a Casa of one. */
    mode: profiles.length > 1 && {
      title: ids ? 'Assistir sozinho' : MENU_ROWS.group.label,
      toggle: () => change(ids ? undefined : []),
    },
  }
}

/** How long a group stays as it is before its Início is made ahead: the server
 * makes one at a time, so a face on the way to the group must not take the
 * place of the whole of it. */
const SETTLED_MS = 300

/** Tells `prepare` of the group on the picker once it rests, in the app and
 * on the site: its Início may be made ahead (#4869, #4902). */
export function useGroupAhead<T extends Person>(
  { ready, group }: { ready: unknown; group: readonly T[] | undefined },
  prepare: ((viewers: readonly T[]) => void) | undefined,
) {
  const settled = ready && group?.map((p) => p.person).join(',')
  const makeAhead = useEffectEvent(() => {
    if (group) prepare?.(group)
  })
  useEffect(() => {
    if (!settled) return
    const timer = setTimeout(makeAhead, SETTLED_MS)
    return () => clearTimeout(timer)
  }, [settled])
}

export const actorTitle = ({ name }: Person) => 'Quem escolhe · ' + name
