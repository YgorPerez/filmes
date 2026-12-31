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

type KeptFile = {
  pack: number
  providers: Set<number>
  scopes: Set<number | null>
  origins: Set<string>
}

/** What the rows of a side hold. */
function emptyInventory() {
  return {
    files: new Map<string, KeptFile>(),
    losses: new Map() as Losses,
    uncertain: new Set<number | null>(),
    origins: new Set<string>(),
    unidentifiedRows: 0,
  }
}

function keepFile(
  { files }: ReturnType<typeof emptyInventory>,
  key: string,
  pack: number,
  { provider, scope }: Query,
) {
  const file = files.get(key) ?? {
    pack,
    providers: new Set<number>(),
    scopes: new Set<number | null>(),
    origins: new Set<string>(),
  }
  file.scopes.add(scope)
  file.origins.add(originOf({ provider, scope }))
  file.providers.add(provider)
  files.set(key, file)
}

const originOf = ({ provider, scope }: Pick<Query, 'provider' | 'scope'>) =>
  [provider, scope].join(':')

function addRow(
  kept: ReturnType<typeof emptyInventory>,
  query: Query,
  { pack, fileIdx, loss }: Query['rows'][number],
) {
  const identified = known(pack) && known(fileIdx)
  if (identified) {
    const key = [pack, fileIdx].join(':')
    if (loss === undefined) keepFile(kept, key, pack, query)
    else recordLoss(kept.losses, key, loss, query.scope)
  } else if (loss === undefined) {
    kept.unidentifiedRows++
    kept.uncertain.add(known(pack) ? pack : null)
  }
}

function inventory(
  queries: readonly Query[],
  totals: ReturnType<typeof counts>,
) {
  const kept = emptyInventory()
  for (const query of queries) {
    kept.origins.add(originOf(query))
    for (const row of query.rows) addRow(kept, query, row)
    totals.displayed += query.rows.filter((r) => r.loss === undefined).length
  }
  totals.files += kept.files.size
  for (const file of kept.files.values())
    totals.providerFiles += file.providers.size
  return {
    ...kept,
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

type Report = ReturnType<typeof emptyReport>

/** A file on both sides. */
function compareShared(a: KeptFile, b: KeptFile, report: Report) {
  if (!overlap(a.scopes, b.scopes)) {
    report.indeterminate.scope += 2
    return
  }
  report.shared++
  if (!overlap(a.origins, b.origins)) report.crossProviderOnly++
}

/** Why `missing` does not have `file`: the first stage that dropped it. */
function countLoss(
  key: string,
  file: KeptFile,
  missing: Inventory,
  losses: ReturnType<typeof counts>['losses'],
) {
  const evidence = missing.losses.get(key)
  const reason =
    stages.find((stage) => {
      const scopes = evidence?.get(stage)
      return scopes && overlap(file.scopes, scopes)
    }) ?? 'unknown'
  losses[reason] = (losses[reason] ?? 0) + 1
}

/** A file on one side only. Gives whether the other surely lacks it. */
function surelyMissing(file: KeptFile, missing: Inventory, report: Report) {
  if (!missing.complete) {
    report.indeterminate.partial++
    return false
  }
  if (missing.uncertain.has(null) || missing.uncertain.has(file.pack)) {
    report.indeterminate.possibleMatch++
    return false
  }
  return true
}

function compareVariant(left: Inventory, right: Inventory, report: Report) {
  report.indeterminate.unidentifiedRows +=
    left.unidentifiedRows + right.unidentifiedRows
  if (!sameScope(left, right)) {
    report.indeterminate.scope += left.files.size + right.files.size
    return
  }
  for (const [key, file] of left.files) {
    const other = right.files.get(key)
    if (other) compareShared(file, other, report)
    else if (surelyMissing(file, right, report)) {
      report.finderOnly++
      countLoss(key, file, right, report.stremio.losses)
    }
  }
  for (const [key, file] of right.files)
    if (!left.files.has(key) && surelyMissing(file, left, report)) {
      report.stremioOnly++
      countLoss(key, file, left, report.finder.losses)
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
