import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { machineTurn } from './machine-turn.ts'

/** Runs `command` when its turn comes, and ends with its exit code. */
export async function runInTurn(
  kind: Parameters<typeof machineTurn>[0],
  gigabytes: number,
  command: readonly string[],
) {
  const release = await machineTurn(kind, gigabytes)
  // The shell finds the program in the PATH `pnpm` gives, and its `.cmd` on
  // Windows.
  const child = spawn(command.join(' '), { stdio: 'inherit', shell: true })
  const [code] = await once(child, 'close')
  release()
  process.exitCode = typeof code === 'number' ? code : 1
}
