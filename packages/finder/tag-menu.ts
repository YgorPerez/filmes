import { useEffect, useEffectEvent, useState } from 'react'
import type { Filters, Group, Option } from './discovery'
import { FILTER_LAYOUT_WORDS as WORDS } from './filter-layout.ts'
import { GALLERY_PARAMS } from './filter-fields.ts'

// The page of tags in Filtros (#3371), the same on the site, the phone and
// the TV: the most used first, then every tag in its named group, the first
// ones of each and more a tap away. The server leaves out a tag with no title
// under the other filters, so the page asks once as it opens. Client-safe.

type MenuGroup = {
  readonly id: string
  readonly title: string
  /** How many tags it has; `tags` are the first of them. */
  readonly total: number
  readonly tags: readonly Option[]
}

export type TagMenu = {
  /** How many tags the groups have. */
  readonly total: number
  /** The most used of all. */
  readonly top: readonly Option[]
  readonly groups: readonly MenuGroup[]
}

/** Reads the tags with a title under `filters`: `limit` of each group, or
 * of `group` alone. */
export type ReadTags = (
  filters: Filters,
  asked: { readonly group?: string; readonly limit: number },
) => Promise<TagMenu>

const TAGS = GALLERY_PARAMS.tags

/** How many tags a group opens with: about two lines, so the TV's page
 * stays a few steps of the remote long. */
const GROUP_TAGS = 8
/** How many more each tap brings. */
const MORE_TAGS = 40

/** The filters but the tags: what the menu is of. */
function otherFilters(filters: Filters): Filters {
  const {
    cursor: _,
    [TAGS.include]: __,
    [TAGS.exclude]: ___,
    ...rest
  } = filters
  return rest
}

/** A part of a page, before what is on in it. */
export type MenuPart = {
  readonly key: string
  readonly title: string
  readonly hint?: string
  readonly options: readonly Option[]
  /** How many it leaves out. */
  readonly rest: number
}

/** The menu as the parts of its page. */
export const tagParts = (menu: TagMenu, narrowed: boolean): MenuPart[] => [
  {
    key: 'top',
    title: WORDS.mostUsed,
    hint: narrowed ? WORDS.tagsLeft(menu.total) : WORDS.tagsInAll(menu.total),
    options: menu.top,
    rest: 0,
  },
  ...menu.groups.map(({ id, title, total, tags }) => ({
    key: id,
    title,
    options: tags,
    rest: total - tags.length,
  })),
]

type Read =
  | { readonly key: string; readonly menu: TagMenu }
  | { readonly key: string; readonly menu: null }

/** The page's tags; none for a page without them. */
export function useTagMenu(
  group: Group | undefined,
  filters: Filters,
  read: ReadTags | undefined,
) {
  const others = otherFilters(filters)
  const key = JSON.stringify(others)
  const [landed, setLanded] = useState<Read>()
  const [coming, setComing] = useState<string>()
  const [fresh, setFresh] = useState<{ part: string; value: string }>()
  const asks = group !== undefined && read !== undefined
  const ask = useEffectEvent(
    (asked: Parameters<ReadTags>[1]) =>
      read?.(others, asked) ?? Promise.reject(new Error('No tags')),
  )
  useEffect(() => {
    if (!asks) return
    const run = { active: true }
    const land = (menu: TagMenu | null) => {
      if (run.active) setLanded({ key, menu })
    }
    ask({ limit: GROUP_TAGS }).then(land, () => land(null))
    return () => {
      run.active = false
    }
  }, [asks, key])
  const now = landed?.key === key ? landed : undefined
  const menu = now?.menu ?? undefined

  /** The next tags of a group, under the ones it shows. */
  const more = async (id: string) => {
    const shown = menu?.groups.find((each) => each.id === id)?.tags.length
    if (shown === undefined || !read || coming) return
    setComing(id)
    try {
      const got = await read(others, { group: id, limit: shown + MORE_TAGS })
      const next = got.groups[0]
      if (!next) return
      setLanded((was) =>
        was?.key === key && was.menu
          ? {
              key,
              menu: {
                ...was.menu,
                groups: was.menu.groups.map((g) => (g.id === id ? next : g)),
              },
            }
          : was,
      )
      const first = next.tags[shown]
      if (first) setFresh({ part: id, value: first.value })
    } catch {
      // The button stays, to try again.
    } finally {
      setComing(undefined)
    }
  }
  return {
    parts: menu && tagParts(menu, Object.keys(others).length > 0),
    /** The groups are on their way. */
    loading: asks && now === undefined,
    failed: now?.menu === null,
    coming,
    /** The first tag the last tap brought: the focus goes to it. */
    fresh,
    more,
  }
}
