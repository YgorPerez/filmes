import childProcess from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { homedir } from 'node:os'
import fs from 'node:fs'
import { dirname, join, resolve } from 'node:path'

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

export async function retainClip(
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
    if (!(await verifiedCleanup(home)) || !privateFolder(folder)) {
      console.error('lab-clip', 'cleanup-unavailable')
      return
    }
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
    (process.platform === 'win32'
      ? !cleanupService.privateWindowsFolder(folder)
      : stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)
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

// Capture the running version once. Updating the installed file without
// restarting the watcher must not let an old process acknowledge a new probe.
const version = createHash('sha256')
  .update(fs.readFileSync(new URL(import.meta.url)))
  .digest('hex')

export function answerProbes(home: string) {
  const folder = join(home, '.finder-lab-clips')
  try {
    const stat = fs.lstatSync(folder, { throwIfNoEntry: false })
    if (!stat?.isDirectory()) return
    for (const name of fs.readdirSync(folder)) {
      if (
        !/^probe-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
          name,
        )
      )
        continue
      if (!privateFolder(folder)) return
      const path = join(folder, name)
      fs.unlinkSync(path)
      fs.writeFileSync(path + '.ack', version, { flag: 'wx', mode: 0o600 })
    }
  } catch (error) {
    failure('probe-delete', error)
  }
}

async function verifiedCleanup(home: string) {
  if (!cleanupService.ready(home)) return false
  const folder = join(home, '.finder-lab-clips')
  if (process.platform !== 'win32')
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (!privateFolder(folder)) return false
  const path = join(folder, 'probe-' + randomUUID())
  const ack = path + '.ack'
  fs.writeFileSync(path, '', { flag: 'wx', mode: 0o600 })
  try {
    for (let attempt = 0; attempt < 60; attempt++) {
      await cleanupService.wait()
      if (!fs.existsSync(ack)) continue
      return (
        privateFolder(folder) &&
        !fs.existsSync(path) &&
        fs.readFileSync(ack, 'utf8') === version
      )
    }
    console.error('lab-clip', 'probe-timeout')
    return false
  } finally {
    if (privateFolder(folder)) {
      remove(path)
      remove(ack)
    }
  }
}

export function watchClips(home: string) {
  setInterval(() => answerProbes(home), 2000)
  cleanClips(home)
  return setInterval(() => cleanClips(home), 60000)
}

// Query only fixed local paths. No clip identifiers, ACLs, task arguments or
// account identifiers leave PowerShell. The watcher can sweep without COM.
const windowsPrivacy = String.raw`
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$folder = Join-Path $env:USERPROFILE '.finder-lab-clips'
$item = Get-Item -LiteralPath $folder -Force
$drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($folder))
$acl = Get-Acl -LiteralPath $folder
$rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
$other = @($rules | Where-Object {
  $_.AccessControlType -ne 'Allow' -or
  $_.IdentityReference.Value -notin @($me, 'S-1-5-18', 'S-1-5-32-544')
})
$own = @($rules | Where-Object {
  $_.IdentityReference.Value -eq $me -and
  $_.FileSystemRights -eq 'FullControl' -and
  [int]$_.InheritanceFlags -eq 3 -and [int]$_.PropagationFlags -eq 0
})
$unsafe = [IO.FileAttributes]::ReparsePoint -bor [IO.FileAttributes]::Encrypted
$checks = @{
  local = ($drive.DriveType -eq 'Fixed' -and $drive.DriveFormat -eq 'NTFS' -and
    $item.PSIsContainer -and !($item.Attributes -band $unsafe) -and
    !((Get-Item -LiteralPath $env:USERPROFILE -Force).Attributes -band $unsafe))
  owner = ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -eq $me)
  protectedAcl = $acl.AreAccessRulesProtected
  limitedAccess = ($other.Count -eq 0)
  inheritable = ($own.Count -gt 0)
}
`

const windowsTask = String.raw`
$scheduler = New-Object -ComObject 'Schedule.Service'
$scheduler.Connect()
$task = $scheduler.GetFolder('\').GetTask('FinderClipCleanup')
$d = $task.Definition
$s = $d.Settings
$p = $d.Principal
$id = $p.UserId
if ($id -notmatch '^S-1-') {
  $id = [Security.Principal.NTAccount]::new($id).Translate([Security.Principal.SecurityIdentifier]).Value
}
$a = $d.Actions.Item(1)
$t = $d.Triggers.Item(1)
$next = ($task.NextRunTime - (Get-Date)).TotalSeconds
$checks.enabled = ($task.Enabled -and $s.Hidden)
$checks.state = [int]$task.State
$checks.sameUser = ($id -eq $me)
$checks.logon = [int]$p.LogonType
$checks.runLevel = [int]$p.RunLevel
$checks.nextSeconds = $next
$checks.action = ($d.Actions.Count -eq 1 -and $a.Type -eq 0 -and
  $a.Path -eq $env:FINDER_CLEANUP_NODE -and
  $a.Arguments -ceq ('"' + $env:FINDER_CLEANUP_SCRIPT + '" --watch "' + $env:USERPROFILE + '"'))
$checks.recurring = ($d.Triggers.Count -eq 1 -and $t.Enabled -and $t.Type -eq 2 -and
  $t.DaysInterval -eq 1 -and !$t.EndBoundary -and $t.Repetition.Interval -eq 'PT1M' -and
  $t.Repetition.Duration -in @('P1D','PT24H') -and !$t.Repetition.StopAtDurationEnd)
$checks.unrestricted = ($s.StartWhenAvailable -and $s.MultipleInstances -eq 2 -and
  $s.ExecutionTimeLimit -eq 'PT0S' -and !$s.DisallowStartIfOnBatteries -and
  !$s.StopIfGoingOnBatteries -and !$s.RunOnlyIfIdle -and !$s.RunOnlyIfNetworkAvailable)
`

export function windowsChecks(scope: 'task' | 'folder') {
  const script =
    windowsPrivacy +
    (scope === 'task' ? windowsTask : '') +
    '\n$checks | ConvertTo-Json -Compress'
  const required = [
    'local',
    'owner',
    'protectedAcl',
    'limitedAccess',
    'inheritable',
  ]
  if (scope === 'task')
    required.push('enabled', 'sameUser', 'action', 'recurring', 'unrestricted')
  try {
    const result = childProcess.execFileSync(
      join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      ),
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      {
        env: {
          ...process.env,
          FINDER_CLEANUP_NODE: process.execPath,
          FINDER_CLEANUP_SCRIPT: join(
            homedir(),
            '.local/lib/finder/playback-clips.ts',
          ),
        },
        windowsHide: true,
        timeout: 10000,
        stdio: ['ignore', 'pipe', 'ignore'],
        encoding: 'utf8',
      },
    )
    const checks = JSON.parse(result)
    if (!required.every((key) => checks?.[key] === true)) return false
    // TASK_STATE_RUNNING, TASK_LOGON_S4U and TASK_RUNLEVEL_LUA.
    return (
      scope === 'folder' ||
      (checks.state === 4 &&
        checks.logon === 2 &&
        checks.runLevel === 0 &&
        typeof checks.nextSeconds === 'number' &&
        checks.nextSeconds > 0 &&
        checks.nextSeconds <= 120)
    )
  } catch (error) {
    failure('windows-check', error)
    return false
  }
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

// The printed unit is also the complete allowlist. Effective properties
// cannot reveal every boot-time condition or reset in a unit file.
function linuxUnit() {
  if (
    process.platform !== 'linux' ||
    !/^\/[a-zA-Z0-9_./+-]+$/.test(process.execPath)
  )
    return null
  return `[Service]
ExecStart=${process.execPath} %h/.local/lib/finder/playback-clips.ts --watch %h
Restart=always

[Install]
WantedBy=default.target
`
}

// --mountpoint only returns exact matches. A more specific, currently
// inactive fstab entry could hide the clips or the watcher after reboot.
function plannedMounts() {
  const table = JSON.parse(
    query('findmnt', [
      '--json',
      '--list',
      '--fstab',
      '--canonicalize',
      '--output',
      'TARGET,FSTYPE',
    ]),
  )
  if (!Array.isArray(table?.filesystems)) return null
  const targets = new Set<string>()
  for (const row of table.filesystems) {
    if (row?.fstype === 'swap') continue
    if (typeof row?.target !== 'string' || !row.target.startsWith('/'))
      return null
    const target = resolve(row.target)
    if (targets.has(target)) return null
    targets.add(target)
  }
  return targets
}

function plannedTarget(targets: Set<string>, path: string) {
  let candidate = path
  while (!targets.has(candidate)) {
    const parent = dirname(candidate)
    if (parent === candidate) return null
    candidate = parent
  }
  return candidate
}

function mountFor(path: string, boot: boolean) {
  const args = boot
    ? [
        '--fstab',
        '--evaluate',
        '--output',
        'TARGET,FSTYPE,SOURCE,OPTIONS',
        '--mountpoint',
      ]
    : ['--output', 'TARGET,FSTYPE,SOURCE,FSROOT', '--target']
  const result = JSON.parse(
    query('findmnt', ['--json', '--canonicalize', ...args, path]),
  )
  const mounts = result?.filesystems
  return Array.isArray(mounts) && mounts.length === 1 ? mounts[0] : null
}

type MountUse = 'read' | 'execute' | 'delete'

// mount(8) applies conflicting options in order. User mounts imply noexec
// until a later exec. Only accept options whose boot behavior is known.
function allowsAtBoot(options: string, use: MountUse) {
  let writable = true
  let executable = true
  for (const [index, option] of options.split(',').entries()) {
    if (option === 'defaults' && index === 0) continue
    if (option === 'rw' || option === 'ro') writable = option === 'rw'
    else if (['user', 'users', 'exec', 'noexec'].includes(option))
      executable = option === 'exec'
    else if (
      ![
        'auto',
        'suid',
        'nosuid',
        'dev',
        'nodev',
        'async',
        'sync',
        'atime',
        'noatime',
        'relatime',
        'strictatime',
        'nodiratime',
      ].includes(option)
    )
      return false
  }
  if (use === 'delete') return writable
  if (use === 'execute') return executable
  return true
}

// A persistent home says nothing about a nested mount or a runtime-installed
// Node. Check the boot configuration for each path, including the root mount.
function persistentPath(
  path: string,
  use: MountUse,
  targets: Set<string>,
  destination = path,
) {
  const real = fs.realpathSync(path)
  if (real !== path) return false
  const mount = mountFor(real, false)
  if (
    mount?.fsroot !== '/' ||
    plannedTarget(targets, destination) !== mount.target ||
    typeof mount.target !== 'string' ||
    !mount.target.startsWith('/') ||
    typeof mount.source !== 'string' ||
    !mount.source ||
    !['ext3', 'ext4', 'xfs', 'btrfs', 'f2fs', 'zfs'].includes(mount.fstype)
  )
    return false
  if (
    mount.target !== '/' &&
    real !== mount.target &&
    !real.startsWith(mount.target + '/')
  )
    return false
  const boot = mountFor(mount.target, true)
  return (
    boot?.target === mount.target &&
    boot.source === mount.source &&
    boot.fstype === mount.fstype &&
    typeof boot.options === 'string' &&
    allowsAtBoot(boot.options, use)
  )
}

function bootCommand(home: string, script: string, state: Set<string>) {
  const unit = 'finder-clip-cleanup.service'
  // Runtime drop-ins disappear at reboot, even when the running process
  // and loaded ExecStart agree. Require the standalone persistent unit.
  const config = join(home, '.config/systemd/user')
  const fragment = join(config, unit)
  const wants = join(config, 'default.target.wants')
  const link = join(wants, unit)
  if (!state.has('DropInPaths=') || !state.has('FragmentPath=' + fragment))
    return false
  if (![fragment, '../' + unit].includes(fs.readlinkSync(link))) return false
  const folder = join(home, '.finder-lab-clips')
  const storage = fs.lstatSync(folder, { throwIfNoEntry: false })
    ? folder
    : home
  const targets = plannedMounts()
  if (
    !targets ||
    targets.has(link) ||
    !persistentPath(storage, 'delete', targets, folder) ||
    !persistentPath(process.execPath, 'execute', targets) ||
    ![home, script, config, fragment, wants].every((path) =>
      persistentPath(path, 'read', targets),
    )
  )
    return false
  fs.accessSync(process.execPath, fs.constants.X_OK)
  const model = linuxUnit()
  if (!model) return false
  const stat = fs.statSync(fragment)
  const expectedUnit = Buffer.from(model)
  if (
    !stat.isFile() ||
    stat.size !== expectedUnit.length ||
    !fs.readFileSync(fragment).equals(expectedUnit)
  )
    return false
  const start = JSON.parse(
    query('busctl', [
      '--user',
      '--json=short',
      'get-property',
      'org.freedesktop.systemd1',
      '/org/freedesktop/systemd1/unit/finder_2dclip_2dcleanup_2eservice',
      'org.freedesktop.systemd1.Service',
      'ExecStart',
    ]),
  )
  const expected = [process.execPath, script, '--watch', home]
  return (
    start?.type === 'a(sasbttttuii)' &&
    Array.isArray(start.data) &&
    start.data.length === 1 &&
    start.data[0][0] === process.execPath &&
    JSON.stringify(start.data[0][1]) === JSON.stringify(expected) &&
    start.data[0][2] === false
  )
}

// The pre-provisioned user service runs a stable copy outside rotating lanes.
export const cleanupService = {
  wait() {
    return new Promise<void>((resolve) => setTimeout(resolve, 250))
  },
  privateWindowsFolder(folder: string) {
    return (
      folder === join(homedir(), '.finder-lab-clips') && windowsChecks('folder')
    )
  },
  ready(home: string) {
    if (home !== homedir()) return false
    const script = join(home, '.local/lib/finder/playback-clips.ts')
    try {
      if (process.platform === 'win32')
        return (
          process.env.USERPROFILE === home &&
          windowsChecks('task') &&
          fs
            .readFileSync(script)
            .equals(fs.readFileSync(new URL(import.meta.url)))
        )
      if (process.platform !== 'linux') return false
      const state = new Set(
        query('systemctl', [
          '--user',
          'show',
          '--all',
          'finder-clip-cleanup.service',
          '--property=ActiveState,UnitFileState,Restart,MainPID,NeedDaemonReload,WantedBy,FragmentPath,DropInPaths',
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
        [...state].some(
          (line) =>
            line.startsWith('WantedBy=') &&
            line.slice(9).split(' ').includes('default.target'),
        ) &&
        query('loginctl', [
          'show-user',
          String(process.getuid?.()),
          '-p',
          'Linger',
        ]) === 'Linger=yes' &&
        fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8') ===
          [process.execPath, script, '--watch', home, ''].join('\0') &&
        bootCommand(home, script, state) &&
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
  if (name === '--print-unit') {
    const model = linuxUnit()
    if (model) process.stdout.write(model)
    else {
      console.error('lab-clip', 'unsupported-unit')
      process.exitCode = 1
    }
  } else if (name === '--check') {
    if (
      !(await verifiedCleanup(homedir()).catch((error) => {
        failure('probe', error)
        return false
      }))
    ) {
      console.error('lab-clip', 'cleanup-unavailable')
      process.exitCode = 1
    }
  } else if (name === '--watch' && process.argv[3] === homedir())
    watchClips(homedir())
  else if (!(name ? resolveClip(name) : cleanClips())) process.exitCode = 1
}
