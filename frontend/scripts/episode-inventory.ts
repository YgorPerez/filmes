const stages = [
  'listing',
  'filter',
  'admission',
  'merge',
  'selection',
  'inspection',
  'playback',
] as const
type Stage = (typeof stages)[number]

// Tokens live only for one paired replay. Share pack tokens across providers.
// A scope attests equivalent settings, permissions and observation window.
// Use null when any of these is unknown, even for the same provider.
export type Query = {
  provider: number
  scope: number | null
  variant: 'canonical' | 'mapped'
  complete: boolean
  rows: readonly { pack: number | null; fileIdx: number | null; loss?: Stage }[]
}

function known(value: number | null): value is number {
  return value !== null && Number.isSafeInteger(value) && value >= 0
}

function counts() {
  return {
    displayed: 0,
    files: 0,
    providerFiles: 0,
    losses: {} as Partial<Record<Stage | 'unknown', number>>,
  }
}

function overlap<T>(a: Set<T>, b: Set<T>) {
  return [...a].some((value) => b.has(value))
}

type Losses = Map<string, Map<Stage, Set<number | null>>>

function recordLoss(
  losses: Losses,
  key: string,
  loss: Stage,
  scope: number | null,
) {
  const byStage = losses.get(key) ?? new Map<Stage, Set<number | null>>()
  const scopes = byStage.get(loss) ?? new Set<number | null>()
  scopes.add(scope)
  byStage.set(loss, scopes)
  losses.set(key, byStage)
}

function scopedQuery(query: Query) {
  return known(query.provider) && known(query.scope)
}

function inventory(
  queries: readonly Query[],
  totals: ReturnType<typeof counts>,
) {
  const files = new Map<
    string,
    {
      pack: number
      providers: Set<number>
      scopes: Set<number | null>
      origins: Set<string>
    }
  >()
  const losses: Losses = new Map()
  const uncertain = new Set<number | null>()
  const origins = new Set<string>()
  let unidentifiedRows = 0
  for (const { provider, scope, rows } of queries) {
    const origin = [provider, scope].join(':')
    origins.add(origin)
    for (const { pack, fileIdx, loss } of rows) {
      if (loss === undefined) totals.displayed++
      if (!known(pack) || !known(fileIdx)) {
        if (loss === undefined) {
          unidentifiedRows++
          uncertain.add(known(pack) ? pack : null)
        }
        continue
      }
      const key = [pack, fileIdx].join(':')
      if (loss !== undefined) {
        recordLoss(losses, key, loss, scope)
        continue
      }
      const file = files.get(key) ?? {
        pack,
        providers: new Set<number>(),
        scopes: new Set<number | null>(),
        origins: new Set<string>(),
      }
      file.scopes.add(scope)
      file.origins.add(origin)
      file.providers.add(provider)
      files.set(key, file)
    }
  }
  totals.files += files.size
  for (const file of files.values()) totals.providerFiles += file.providers.size
  return {
    files,
    losses,
    uncertain,
    unidentifiedRows,
    origins,
    complete: queries.every((query) => query.complete),
    scoped: queries.every(scopedQuery),
  }
}

type Inventory = ReturnType<typeof inventory>

function sameScope(a: Inventory, b: Inventory) {
  return (
    a.scoped &&
    b.scoped &&
    a.origins.size === b.origins.size &&
    [...a.origins].every((origin) => b.origins.has(origin))
  )
}

function emptyReport() {
  return {
    finder: counts(),
    stremio: counts(),
    shared: 0,
    crossProviderOnly: 0,
    finderOnly: 0,
    stremioOnly: 0,
    indeterminate: {
      scope: 0,
      unidentifiedRows: 0,
      possibleMatch: 0,
      partial: 0,
    },
  }
}

function compareVariant(
  left: Inventory,
  right: Inventory,
  report: ReturnType<typeof emptyReport>,
) {
  report.indeterminate.unidentifiedRows +=
    left.unidentifiedRows + right.unidentifiedRows
  if (!sameScope(left, right)) {
    report.indeterminate.scope += left.files.size + right.files.size
    return
  }
  for (const key of new Set([...left.files.keys(), ...right.files.keys()])) {
    const a = left.files.get(key)
    const b = right.files.get(key)
    if (a && b) {
      if (!overlap(a.scopes, b.scopes)) {
        report.indeterminate.scope += 2
        continue
      }
      report.shared++
      if (!overlap(a.origins, b.origins)) report.crossProviderOnly++
      continue
    }
    const missing = a ? right : left
    const file = a ?? b
    if (!missing.complete) report.indeterminate.partial++
    else if (
      !file ||
      missing.uncertain.has(null) ||
      missing.uncertain.has(file.pack)
    ) {
      report.indeterminate.possibleMatch++
    } else {
      report[a ? 'finderOnly' : 'stremioOnly']++
      const { losses } = a ? report.stremio : report.finder
      const evidence = missing.losses.get(key)
      const reason =
        stages.find((stage) => {
          const scopes = evidence?.get(stage)
          return scopes && overlap(file.scopes, scopes)
        }) ?? 'unknown'
      losses[reason] = (losses[reason] ?? 0) + 1
    }
  }
}

// Only counts and fixed reasons leave the replay. Files are unique within a query variant.
export function compareInventories(
  finder: readonly Query[],
  stremio: readonly Query[],
) {
  const report = emptyReport()
  for (const variant of ['canonical', 'mapped'] as const) {
    const left = inventory(
      finder.filter((query) => query.variant === variant),
      report.finder,
    )
    const right = inventory(
      stremio.filter((query) => query.variant === variant),
      report.stremio,
    )
    compareVariant(left, right, report)
  }
  return report
}
