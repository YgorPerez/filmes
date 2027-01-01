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
    (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)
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

export function cleanClips(home = homedir(), resolved?: string) {
  const folder = join(home, '.finder-lab-clips')
  clearTimeout(timers.get(folder))
  timers.delete(folder)
  let next = Infinity
  let ok = true
  try {
    if (!privateFolder(folder)) return false
    for (const name of fs.readdirSync(folder)) {
      const pending = name.endsWith('.pending')
      const match = clipName.exec(pending ? name.slice(0, -8) : name)
      if (!match) continue
      const created = Number(match[1])
      const now = Date.now()
      if (
        !pending &&
        name !== resolved &&
        created <= now &&
        created + lifetime > now
      ) {
        next = Math.min(next, created + lifetime)
        continue
      }
      try {
        const path = join(folder, name)
        if (name === resolved) {
          // Preserve resolution across a crash or a failed unlink.
          fs.renameSync(path, path + '.pending')
          fs.unlinkSync(path + '.pending')
        } else {
          fs.unlinkSync(path)
        }
      } catch (error) {
        failure('delete', error)
        ok = false
      }
    }
  } catch (error) {
    failure('scan', error)
    ok = false
  }
  if (!ok) next = Math.min(next, Date.now() + 60000)
  if (Number.isFinite(next)) {
    timers.set(
      folder,
      setTimeout(
        () => cleanClips(home, ok ? undefined : resolved),
        Math.max(1, next - Date.now()),
      ),
    )
  }
  return ok
}

if (import.meta.main) {
  const name = process.argv[2]
  if (!(name ? resolveClip(name) : cleanClips())) process.exitCode = 1
}
