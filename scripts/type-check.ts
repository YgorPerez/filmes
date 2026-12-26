// `tsc --noEmit` of the package it runs in, in turns: each package's
// `typecheck`. The site's takes 3 GB at its peak.
import { runInTurn } from './run-in-turn.ts'

await runInTurn('types', 7, ['tsc', '--noEmit', ...process.argv.slice(2)])
