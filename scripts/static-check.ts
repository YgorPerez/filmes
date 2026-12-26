// `vp check` (format, lint and types), one at a time on a small machine:
// `pnpm check:static`. It takes 6.5 GB at its peak and every core (#3688),
// and several agents check their own checkouts on one machine. On CI the
// runner is the run's alone.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { totalmem } from 'node:os'
import { takeTurn } from './turn.ts'

/** What the machine has, in all, for each check it runs at once: the peak,
 * and as much for everything else. */
const GIGABYTES_PER_CHECK = 13
const FIRST_PORT = 47_613

const turns = Math.max(
  1,
  Math.floor(totalmem() / 2 ** 30 / GIGABYTES_PER_CHECK),
)
const release = process.env['CI']
  ? undefined
  : await takeTurn(
      Array.from({ length: turns }, (_, turn) => FIRST_PORT + turn),
      () =>
        console.log(
          'Waiting: another checkout is running `vp check` on this machine.',
        ),
    )
// The shell finds `vp` in the PATH `pnpm` gives, and `vp.cmd` on Windows.
const check = spawn(['vp', 'check', ...process.argv.slice(2)].join(' '), {
  stdio: 'inherit',
  shell: true,
})
const [code] = await once(check, 'close')
release?.()
process.exitCode = typeof code === 'number' ? code : 1
