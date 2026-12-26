// `vp check` (format, lint and types), one at a time on a small machine:
// `pnpm check:static`. It takes 6.5 GB at its peak and every core (#3688),
// and several agents check their own checkouts on one machine.
import { runInTurn } from './run-in-turn.ts'

/** What the machine has, in all, for each check it runs at once: the peak,
 * and as much for everything else. */
await runInTurn('static', 13, ['vp', 'check', ...process.argv.slice(2)])
