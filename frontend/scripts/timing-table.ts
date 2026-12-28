// The tables of the timings on the web (`shelf-report.ts`, `search-report.ts`,
// `transition-report.ts`, `title-report.ts`).

export interface Launch {
  readonly project: string
  readonly build: string
  readonly traced: boolean
  readonly by: string
}

export const ms = (value: number | null) =>
  value === null || Number.isNaN(value)
    ? '—'
    : value.toFixed(value < 20 ? 2 : 0)

/** `of` by project, input, `name` and build, one table row each. */
export function table<L extends Launch>(
  title: string,
  head: readonly string[],
  of: readonly L[],
  name: (line: L) => string,
  cells: (group: readonly L[]) => readonly (string | number)[],
) {
  const columns = ['profile', 'input', 'command', 'build', ...head]
  console.log(`\n${title}\n\n| ${columns.join(' | ')} |`)
  console.log(`|${' --- |'.repeat(columns.length)}`)
  const groups = Map.groupBy(of, (line) =>
    [line.project, line.by, name(line), line.build].join(' | '),
  )
  for (const [key, group] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1)))
    console.log(`| ${key} | ${cells(group).join(' | ')} |`)
}
