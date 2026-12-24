import { useCallback, useEffect, useState } from 'react'
import { BackHandler } from 'react-native'
import { askRefusal, type AskPlace, type AskRow } from './ask-words'
import type { Filters, Option } from './discovery'
import {
  askedKind,
  pressSeed,
  type AskDraft,
  type AskGroups,
  type RequestGuide,
} from './request-guide'
import { insertAfter, MAX_SEEDS, type SeedTile } from './seed-tiles'
import type { SessionAccess } from './session-access'

// What O que assistir? (`ask-screen.tsx`) and Editar o pedido
// (`edit-request.tsx`) share on the phone and the TV (#2956, #2980, #3192):
// the request as she leaves it, the page open over it, the refusal on its
// field and the tiles of Parecido com.

/** The lines and the rows with a page of their own. */
export type AskPageKey =
  | Extract<AskPlace, 'clima' | 'parecido' | 'genero' | 'onde'>
  | AskRow

const PAGES: ReadonlySet<AskPlace> = new Set<AskPageKey>([
  'clima',
  'parecido',
  'genero',
  'onde',
  'limites',
  'origem',
  'tags',
  'ajuste',
  'frase',
])

const isPage = (place: AskPlace): place is AskPageKey => PAGES.has(place)

/** Why it did not go: the code of a refusal, or nothing known. */
export type Refused = { code?: string }

/** The page open over the request, and what opened it, where the TV's focus
 * comes back to. Android's Back closes the page first. */
function usePages() {
  const [page, setPage] = useState<AskPageKey>()
  const [last, setLast] = useState<string>()
  const close = useCallback(() => setPage(undefined), [])
  useEffect(() => {
    if (!page) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => handler.remove()
  }, [page, close])
  return {
    page,
    /** What opened the last page: a line's or a row's key. */
    last,
    open: (key: AskPageKey) => {
      setLast(key)
      setPage(key)
    },
    close,
    /** Back to the request's first line, as it opens. */
    restart: () => {
      close()
      setLast(undefined)
    },
  }
}

/** Why the last send did not go: a refusal about a field opens its page. */
export function useAskPages() {
  const pages = usePages()
  const [refused, refuse] = useState<Refused>()
  return {
    ...pages,
    refused,
    clear: () => refuse(undefined),
    fail: (error: unknown) => {
      const code = error instanceof Error ? error.message : ''
      const at = askRefusal(code)
      refuse(at ? { code } : {})
      if (at && isPage(at.place)) pages.open(at.place)
      else pages.close()
    },
  }
}

export type AskPages = ReturnType<typeof useAskPages>

type Seeds = { key: string; tiles: readonly SeedTile[]; max: number }

/** The tiles that suggest a Parecido com, for who is watching and the kind
 * she asks. They stay where they are as she picks: a pick brings the titles
 * like it right after it. */
function useSeeds(
  access: SessionAccess,
  attendees: readonly string[],
  filters: Filters,
) {
  const key = JSON.stringify({
    attendees: [...attendees].sort(),
    ...askedKind(filters),
  })
  const [kept, keep] = useState<Seeds>()
  const read = access.seeds
  useEffect(() => {
    if (attendees.length === 0) return
    const run = { active: true }
    // She may be marking the others still.
    const timer = setTimeout(() => {
      void read(JSON.parse(key)).then(
        ({ tiles, maxPicks: max }) => {
          if (run.active) keep({ key, tiles, max })
        },
        // The search still works without them.
        () => {
          if (run.active) keep({ key, tiles: [], max: MAX_SEEDS })
        },
      )
    }, 300)
    return () => {
      run.active = false
      clearTimeout(timer)
    }
  }, [read, key, attendees.length])
  const now = kept?.key === key ? kept : undefined
  return {
    /** None yet while they are on their way. */
    tiles: attendees.length === 0 ? [] : now?.tiles,
    max: now?.max ?? MAX_SEEDS,
    more: (film: string) => {
      const shown = now?.tiles.map((tile) => tile.id)
      if (!shown?.includes(film)) return
      void read({ ...JSON.parse(key), film, shown: shown.slice(0, 200) }).then(
        ({ tiles }) =>
          keep((was) =>
            was?.key === key
              ? { ...was, tiles: insertAfter(was.tiles, film, tiles) }
              : was,
          ),
        () => undefined,
      )
    },
  }
}

/** The request she is writing. */
export function useAskForm({
  access,
  attendees,
  draft,
  change,
}: {
  access: SessionAccess
  attendees: readonly string[]
  draft: AskDraft
  /** Keeps the draft, and takes back what a refusal said. */
  change: (draft: AskDraft) => void
}) {
  const seeds = useSeeds(access, attendees, draft.filters)
  // What was on as she opened it: the first of each line.
  const [opened] = useState(draft.filters)
  return {
    draft,
    opened,
    attendees,
    seeds,
    set: (filters: Filters, found?: readonly Option[]) =>
      change({ filters, found: found ?? draft.found }),
    /** Takes a film for Parecido com, or takes it off. */
    seed: (film: { id: string; label: string }) => {
      const next = pressSeed(draft, film, seeds.max)
      change(next)
      if (
        (next.filters.parecido?.length ?? 0) >
        (draft.filters.parecido?.length ?? 0)
      )
        seeds.more(film.id)
    },
  }
}

/** What each page and line reads: the request, and what it is chosen from. */
export type AskView = ReturnType<typeof useAskForm> & {
  tv: boolean
  access: SessionAccess
  chosen: string
  pages: AskPages
  guide: RequestGuide
  groups: AskGroups
  words: string
  /** The Programa she adds to the request, on Editar. */
  preset?: string
}
