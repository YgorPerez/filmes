import childProcess from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import fs from 'node:fs'
import { join } from 'node:path'

export type ClipPermit = {
  authorized: boolean
  role: 'primary' | 'control'
  offsetMs: number
  durationMs: number
}

function failure(operation: string, error: unknown) {
  const code = (error as NodeJS.ErrnoException)?.code
  console.error(
    'lab-clip',
    operation,
    code && /^E[A-Z]+$/.test(code) ? code : 'unknown',
  )
}

export function retainClip(
  home: string,
  permit: ClipPermit | undefined,
  role: ClipPermit['role'],
  verdict: string,
  pcm: Int16Array | null,
) {
  if (
    process.env.NODE_ENV === 'production' ||
    permit?.authorized !== true ||
    permit.role !== role ||
    (verdict !== 'mismatch' && verdict !== 'inconclusive') ||
    !pcm
  )
    return
  const { offsetMs, durationMs } = permit
  const end = offsetMs + durationMs
  if (
    !Number.isSafeInteger(offsetMs) ||
    !Number.isSafeInteger(durationMs) ||
    offsetMs < 0 ||
    durationMs <= 0 ||
    end > 30000 ||
    end * 16 > pcm.length
  )
    return
  const folder = join(home, '.finder-lab-clips')
  try {
    if (!cleanupService.ready(home)) {
      console.error('lab-clip', 'cleanup-unavailable')
      return
    }
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
    if (!privateFolder(folder)) return
    const name = `${Date.now()}-${randomUUID()}.pcm`
    const path = join(folder, name)
    fs.writeFileSync(path + '.pending', pcm.subarray(offsetMs * 16, end * 16), {
      flag: 'wx',
      mode: 0o600,
    })
    fs.renameSync(path + '.pending', path)
  } catch (error) {
    failure('write', error)
  }
  cleanClips(home)
}

const lifetime = 72 * 3600000
const clipName =
  /^(\d{13})-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.pcm$/
const timers = new Map<string, NodeJS.Timeout>()

function privateFolder(folder: string) {
  const stat = fs.lstatSync(folder, { throwIfNoEntry: false })
  if (!stat) return false
  if (
    !stat.isDirectory() ||
    (process.platform !== 'win32' &&
      (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0))
  ) {
    console.error('lab-clip', 'unsafe-folder')
    return false
  }
  return true
}

export function resolveClip(name: string, home = homedir()) {
  if (!clipName.test(name)) return false
  return cleanClips(home, name)
}

function remove(path: string) {
  try {
    fs.unlinkSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

function sweep(folder: string, resolved?: string) {
  let next = Infinity
  let ok = true
  if (!privateFolder(folder)) {
    return { next, ok: !fs.existsSync(folder) && !resolved }
  }
  if (
    resolved &&
    clipName.test(resolved) &&
    !fs.existsSync(join(folder, resolved + '.resolved'))
  ) {
    // Record intent before touching a possibly locked clip.
    fs.writeFileSync(join(folder, resolved + '.resolved'), '', {
      flag: 'ax',
      mode: 0o600,
      flush: true,
    })
  }
  const names = new Set(fs.readdirSync(folder))
  for (const name of names) {
    const pending = name.endsWith('.pending')
    const base = pending ? name.slice(0, -8) : name
    const match = clipName.exec(base)
    if (!match) continue
    const created = Number(match[1])
    const now = Date.now()
    if (
      !pending &&
      !names.has(name + '.resolved') &&
      created <= now &&
      created + lifetime > now
    ) {
      next = Math.min(next, created + lifetime)
      continue
    }
    try {
      remove(join(folder, name))
      names.delete(name)
    } catch (error) {
      failure('delete', error)
      ok = false
    }
  }
  for (const name of names) {
    if (!name.endsWith('.resolved')) continue
    const base = name.slice(0, -9)
    if (clipName.test(base) && !names.has(base)) remove(join(folder, name))
  }
  return { next, ok }
}

export function cleanClips(home = homedir(), resolved?: string) {
  const folder = join(home, '.finder-lab-clips')
  clearTimeout(timers.get(folder))
  timers.delete(folder)
  let next = Infinity
  let ok = false
  try {
    const result = sweep(folder, resolved)
    next = result.next
    ok = result.ok
  } catch (error) {
    failure('scan', error)
  }
  if (!ok) next = Math.min(next, Date.now() + 60000)
  if (Number.isFinite(next)) {
    timers.set(
      folder,
      setTimeout(
        () => cleanClips(home, ok ? undefined : resolved),
        Math.max(1, next - Date.now()),
      ).unref(),
    )
  }
  return ok
}

export function watchClips(home: string) {
  cleanClips(home)
  return setInterval(() => cleanClips(home), 60000)
}

function query(command: string, args: string[]) {
  return childProcess
    .execFileSync(command, args, {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    .trim()
}

// The pre-provisioned user service runs a stable copy outside rotating lanes.
export const cleanupService = {
  ready(home: string) {
    if (process.platform !== 'linux' || home !== homedir()) return false
    const script = join(home, '.local/lib/finder/playback-clips.ts')
    try {
      const state = new Set(
        query('systemctl', [
          '--user',
          'show',
          'finder-clip-cleanup.service',
          '--property=ActiveState,UnitFileState,Restart,MainPID,NeedDaemonReload',
        ]).split('\n'),
      )
      const pid = [...state]
        .find((line) => /^MainPID=[1-9]\d*$/.test(line))
        ?.slice(8)
      return (
        !!pid &&
        state.has('ActiveState=active') &&
        state.has('UnitFileState=enabled') &&
        state.has('Restart=always') &&
        state.has('NeedDaemonReload=no') &&
        query('loginctl', [
          'show-user',
          String(process.getuid?.()),
          '-p',
          'Linger',
        ]) === 'Linger=yes' &&
        fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8') ===
          [process.execPath, script, '--watch', home, ''].join('\0') &&
        fs
          .readFileSync(script)
          .equals(fs.readFileSync(new URL(import.meta.url)))
      )
    } catch (error) {
      failure('scheduler', error)
      return false
    }
  },
}

if (import.meta.main) {
  const name = process.argv[2]
  if (name === '--watch' && process.argv[3] === homedir()) watchClips(homedir())
  else if (!(name ? resolveClip(name) : cleanClips())) process.exitCode = 1
}
