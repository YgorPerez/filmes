// The tables the reports of a command's timings print (`shelf-report.ts`,
// `transition-report.ts`, `title-report.ts`).

/** What each line of the timings says of its launch. */
interface Launch {
  readonly project: string
  readonly by: string
  readonly build: string
}

export const ms = (value: number | null) =>
  value === null || Number.isNaN(value)
    ? '—'
    : value.toFixed(value < 20 ? 2 : 0)

/** `of` by profile, input, `name` and build, one table row each. */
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
