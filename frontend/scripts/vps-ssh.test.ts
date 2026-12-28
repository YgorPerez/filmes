// SSH connection retries in `overSsh` (#1835): only a connection that failed
// before anything ran on the VPS is retried (3 times with growing waits); an
// ambiguous failure or a step that already ran is never replayed.
import { existsSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import {
  InitialSshTimeout,
  followThePlan,
  overSsh,
  publication,
  type SshCommandResult,
  type SshCommandRunner,
  type Target,
} from './vps.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

const TARGET: Target = {
  host: '203.0.113.7',
  port: '2222',
  user: 'deploy',
  key: '/tmp/fake-key',
}

function flagValue(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}

function rsyncLogPath(ssh: string): string | undefined {
  const match = /-E\s+(?:'([^']+)'|(\S+))/.exec(ssh)
  return match ? match[1] || match[2] : undefined
}

/** Finds the `-E <logFile>` path passed to `ssh` (directly or inside
 * `rsync -e`). */
function sshLogPath(
  command: string,
  args: readonly string[],
): string | undefined {
  if (command === 'ssh') return flagValue(args, '-E')
  if (command === 'rsync') return rsyncLogPath(flagValue(args, '-e') ?? '')
  return undefined
}

type FakeCall = {
  command: string
  args: readonly string[]
  cwd?: string
  input?: string
}

type FakeOutcome = {
  status: number | null
  signal?: NodeJS.Signals | null
  stdout?: string
  stderr?: string
  /** What local `ssh` writes to its `-E` log file. */
  sshLog?: string
  error?: Error
}

function scriptedRunner(outcomes: readonly FakeOutcome[]) {
  const calls: FakeCall[] = []
  const exec: SshCommandRunner = (command, args, options) => {
    const outcome = outcomes[calls.length]
    calls.push({ command, args, cwd: options.cwd, input: options.input })
    if (!outcome) throw new Error(`unexpected ${command} call #${calls.length}`)
    const logPath = sshLogPath(command, args)
    if (logPath && outcome.sshLog !== undefined)
      writeFileSync(logPath, outcome.sshLog, 'utf8')
    return {
      status: outcome.status,
      signal: outcome.signal ?? null,
      stdout: outcome.stdout ?? '',
      stderr: outcome.stderr ?? '',
      error: outcome.error,
    } satisfies SshCommandResult
  }
  return { calls, exec }
}

function scriptedVps(
  outcomes: readonly FakeOutcome[],
  {
    target = TARGET,
    connectTimeoutSeconds,
  }: { target?: Target; connectTimeoutSeconds?: number } = {},
) {
  const { calls, exec } = scriptedRunner(outcomes)
  const waits: number[] = []
  const log: string[] = []
  const err: string[] = []
  const vps = overSsh(target, {
    connectTimeoutSeconds,
    exec,
    wait: (ms) => waits.push(ms),
    say: (line) => log.push(line),
    writeErr: (text) => err.push(text),
  })
  return { vps, calls, waits, log, err }
}

const PRE_CONNECT_LOGS: readonly [string, string][] = [
  [
    'DNS failure',
    'ssh: Could not resolve hostname vps.example.test: Temporary failure in name resolution\n',
  ],
  ['banner timeout', 'Connection timed out during banner exchange\n'],
  [
    'banner exchange reset',
    'Banner exchange: Connection to 203.0.113.7 port 2222: Connection reset by peer\n',
  ],
  [
    'banner timeout with close',
    'Connection timed out during banner exchange\nConnection closed by 203.0.113.7 port 2222\n',
  ],
  [
    'ssh_exchange_identification',
    'ssh_exchange_identification: read: Connection reset by peer\n',
  ],
]

const NON_RETRYABLE_OUTCOMES: readonly [string, FakeOutcome, string][] = [
  ['remote script exits 1', { status: 1 }, 'ssh failed (exited with 1).'],
  [
    'remote script exits 255 with empty ssh log',
    { status: 255, sshLog: '' },
    'ssh failed (exited with 255).',
  ],
  [
    'remote script prints an ssh connect error to remote stderr and exits 255',
    {
      status: 255,
      stderr: 'ssh: connect to host github.com port 22: Connection timed out\n',
      sshLog: '',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'mid-session broken pipe',
    {
      status: 255,
      sshLog: 'client_loop: send disconnect: Broken pipe\r\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'mid-session remote host closed connection',
    {
      status: 255,
      sshLog: 'Connection to 203.0.113.7 closed by remote host.\r\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'ambiguous Connection reset by peer without pre-connect prefix',
    {
      status: 255,
      sshLog: 'Connection reset by 203.0.113.7 port 2222\r\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'ambiguous Connection closed without banner prefix',
    {
      status: 255,
      sshLog: 'Connection closed by 203.0.113.7 port 2222\r\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'server alive timeout mid-session',
    {
      status: 255,
      sshLog: 'Timeout, server 203.0.113.7 not responding.\r\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'remote already wrote stdout before exiting 255',
    {
      status: 255,
      stdout: 'partial output\n',
      sshLog:
        'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'authentication failure',
    {
      status: 255,
      sshLog: 'deploy@203.0.113.7: Permission denied (publickey).\r\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'host key verification failure',
    {
      status: 255,
      sshLog: 'Host key verification failed.\r\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'mixed pre-connect and post-connect log lines',
    {
      status: 255,
      sshLog:
        'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\nclient_loop: send disconnect: Broken pipe\n',
    },
    'ssh failed (exited with 255).',
  ],
  [
    'ssh killed by signal',
    { status: null, signal: 'SIGTERM', sshLog: '' },
    'ssh failed (killed by SIGTERM).',
  ],
  [
    'ssh spawn error',
    { status: null, error: new Error('spawn ssh ENOENT') },
    'ssh failed (spawn ssh ENOENT).',
  ],
]

const SCP_RETRYABLE: readonly [string, number, string][] = [
  [
    'OpenSSH 9+ scp (status 255)',
    255,
    'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\r\nscp: Connection closed\r\n',
  ],
  [
    'legacy scp (status 1)',
    1,
    'ssh: connect to host 203.0.113.7 port 2222: Connection refused\nlost connection\n',
  ],
  ['mid-transfer close', 255, 'scp: Connection closed\n'],
  ['mid-transfer lost connection', 1, 'lost connection\n'],
  [
    'mid-transfer broken pipe',
    255,
    'client_loop: send disconnect: Broken pipe\r\nscp: Connection closed\r\n',
  ],
]

const SCP_NON_RETRYABLE: readonly [string, number, string][] = [
  [
    'a refused key',
    255,
    'root@203.0.113.7: Permission denied (publickey).\r\nscp: Connection closed\r\n',
  ],
  [
    'remote permission denied',
    1,
    'scp: /opt/filmes/upload/: Permission denied\n',
  ],
]

describe('overSsh connection retries (#1835)', () => {
  it('passes ConnectTimeout and an ssh log file, and returns stdout on success without waiting', () => {
    const { vps, calls, waits } = scriptedVps([{ status: 0, stdout: 'ok\n' }])

    expect(vps.run('echo ok')).toBe('ok\n')
    expect(calls).toHaveLength(1)
    expect(waits).toEqual([])
    expect(calls[0]?.command).toBe('ssh')
    expect(calls[0]?.args).toContain('ConnectTimeout=15')
    expect(sshLogPath('ssh', calls[0]?.args ?? [])).toBeDefined()
  })

  it('sends every command and file through one connection when it has a socket', () => {
    const { calls, exec } = scriptedRunner([{ status: 0 }, { status: 0 }])
    const vps = overSsh(TARGET, { exec, socket: '/tmp/fake/s' })

    vps.run('echo ok')
    vps.upload('.', ['file'])

    for (const { args } of calls)
      expect(args).toEqual(
        expect.arrayContaining([
          'ControlMaster=auto',
          'ControlPath=/tmp/fake/s',
        ]),
      )
  })

  it('gives a sign of life while a command says nothing', () => {
    const { vps, calls } = scriptedVps([{ status: 0, stdout: 'ok\n' }])

    vps.run('sleep 120')

    expect(calls[0]?.args).toContain('ServerAliveInterval=15')
  })

  it('retries a failed ssh connection up to 3 times with growing waits and succeeds on the 4th attempt', () => {
    const { vps, calls, waits, log, err } = scriptedVps([
      {
        status: 255,
        sshLog:
          'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\r\n',
      },
      {
        status: 255,
        sshLog:
          'ssh: connect to host 203.0.113.7 port 2222: Connection refused\r\n',
      },
      {
        status: 255,
        sshLog:
          'kex_exchange_identification: Connection closed by remote host\r\nConnection closed by 203.0.113.7 port 2222\r\n',
      },
      { status: 0, stdout: 'deployed\n' },
    ])

    expect(vps.run('echo deployed')).toBe('deployed\n')
    expect(calls).toHaveLength(4)
    expect(waits).toEqual([2_000, 4_000, 8_000])
    expect(waits[0]! < waits[1]! && waits[1]! < waits[2]!).toBe(true)
    expect(log).toEqual([
      'ssh connection failed (Connection timed out); retrying in 2.0 s (1/3).',
      'ssh connection failed (Connection refused); retrying in 4.0 s (2/3).',
      'ssh connection failed (Connection closed by remote host); retrying in 8.0 s (3/3).',
    ])
    // Retry messages never print the host or key path.
    expect(log.join('\n')).not.toContain(TARGET.host)
    expect(log.join('\n')).not.toContain(TARGET.key!)
    expect(err).toEqual([])
  })
})

describe('overSsh retry limits, pre-connect logs, and cleanup (#1835)', () => {
  it('only allows a fresh runner before the first remote step succeeds', () => {
    const timeout = {
      status: 255,
      sshLog: 'Connection timed out during banner exchange\n',
    }
    const failures = [timeout, timeout, timeout, timeout]
    expect(() => scriptedVps(failures).vps.run('first')).toThrow(
      InitialSshTimeout,
    )
    const { vps } = scriptedVps([{ status: 0 }, ...failures])
    vps.run('first')
    expect(() => vps.run('next')).not.toThrow(InitialSshTimeout)
    for (const outcome of [
      { ...timeout, stdout: 'started' },
      { status: 255, sshLog: 'Permission denied' },
    ]) {
      expect(() => scriptedVps([outcome]).vps.run('first')).not.toThrow(
        InitialSshTimeout,
      )
    }
  })

  it('stops after 3 retries (4 attempts) when every connection attempt fails', () => {
    const timedOut = {
      status: 255,
      sshLog:
        'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\r\n',
    }
    const { vps, calls, waits, err } = scriptedVps([
      timedOut,
      timedOut,
      timedOut,
      timedOut,
    ])

    expect(() => vps.run('echo hi')).toThrow(
      'ssh failed after 4 attempts (exited with 255).',
    )
    expect(calls).toHaveLength(4)
    expect(waits).toEqual([2_000, 4_000, 8_000])
    expect(err.join('')).toContain('Connection timed out')
  })

  it.each(PRE_CONNECT_LOGS)('retries pre-connect %s', (_label, sshLog) => {
    const { vps, calls, waits } = scriptedVps([
      { status: 255, sshLog },
      { status: 0, stdout: 'ok\n' },
    ])

    expect(vps.run('echo ok')).toBe('ok\n')
    expect(calls).toHaveLength(2)
    expect(waits).toEqual([2_000])
  })

  it('cleans up the temporary ssh log file after success and after failure', () => {
    const seenPaths: string[] = []
    const base = scriptedRunner([
      { status: 0, stdout: 'ok\n' },
      { status: 1, sshLog: '' },
    ])
    const vps = overSsh(TARGET, {
      exec: (command, args, options) => {
        const log = sshLogPath(command, args)
        if (log) seenPaths.push(log)
        return base.exec(command, args, options)
      },
      wait: () => {},
      writeErr: () => {},
    })

    vps.run('echo ok')
    expect(() => vps.run('exit 1')).toThrow('ssh failed (exited with 1).')
    expect(seenPaths).toHaveLength(2)
    for (const path of seenPaths) expect(existsSync(path)).toBe(false)
  })
})

describe('what a publication tells the workflow (#2953)', () => {
  const timeout = {
    status: 255,
    sshLog:
      'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\r\n',
  }
  const timeouts = [timeout, timeout, timeout, timeout]

  /** The exit code a publication leaves, without touching the test run's. */
  function exitCodeOf(publish: () => void) {
    const before = process.exitCode
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => {
      process.exitCode = before
      error.mockRestore()
    })
    process.exitCode = undefined
    publication(publish)
    return process.exitCode
  }

  it('leaves 75 when the first connection timed out on every attempt', () => {
    const { vps, calls } = scriptedVps(timeouts)

    expect(exitCodeOf(() => vps.run('first'))).toBe(75)
    expect(calls).toHaveLength(4)
  })

  it('leaves no code when it went well', () => {
    const { vps } = scriptedVps([{ status: 0 }])

    expect(exitCodeOf(() => vps.run('first'))).toBeUndefined()
  })

  it('throws any other failure, and a timeout after a step that ran', () => {
    const refused = scriptedVps([{ status: 1 }])
    expect(() => exitCodeOf(() => refused.vps.run('first'))).toThrow(
      'ssh failed (exited with 1).',
    )

    const { vps } = scriptedVps([{ status: 0 }, ...timeouts])
    expect(() =>
      exitCodeOf(() => {
        vps.run('first')
        vps.run('next')
      }),
    ).toThrow('ssh failed after 4 attempts')
    expect(process.exitCode).toBeUndefined()
  })
})

describe('never replays on ambiguous or post-connect failure (#1835)', () => {
  it.each(NON_RETRYABLE_OUTCOMES)(
    'does not retry on %s',
    (_label, outcome, expectedMessage) => {
      const { vps, calls, waits, err } = scriptedVps([outcome])

      expect(() => vps.run('docker run ...')).toThrow(expectedMessage)
      expect(calls).toHaveLength(1)
      expect(waits).toEqual([])
      expect(err.join('')).not.toContain(TARGET.host)
      expect(err.join('')).not.toContain(TARGET.key!)
      expect(err.join('')).toContain(outcome.stderr ?? '')
      expect(err).toHaveLength(
        Number(Boolean(outcome.sshLog || outcome.stderr)),
      )
    },
  )
})

describe('scp upload retries (#1835)', () => {
  it.each(SCP_RETRYABLE)(
    'retries scp when its connection falls: %s',
    (_label, status, stderr) => {
      const { vps, calls, waits } = scriptedVps([
        { status, stderr },
        { status: 0 },
      ])

      vps.upload('/tmp/nginx', ['filmes.conf'])
      expect(calls).toHaveLength(2)
      expect(waits).toEqual([2_000])
      expect(calls[0]?.args).toContain('ConnectTimeout=15')
    },
  )

  it.each(SCP_NON_RETRYABLE)(
    'does not retry scp on %s',
    (_label, status, stderr) => {
      const { vps, calls, waits } = scriptedVps([{ status, stderr }])

      expect(() => vps.upload('/tmp/nginx', ['filmes.conf'])).toThrow(
        `scp failed (exited with ${status}).`,
      )
      expect(calls).toHaveLength(1)
      expect(waits).toEqual([])
    },
  )

  it('says why each copy fell, and stops after 3 retries', () => {
    const dropped = {
      status: 255,
      stderr:
        'client_loop: send disconnect: Broken pipe\r\nscp: Connection closed\r\n',
    }
    const { vps, log, err } = scriptedVps([dropped, dropped, dropped, dropped])

    expect(() => vps.upload('/tmp/nginx', ['filmes.conf'])).toThrow(
      'scp failed after 4 attempts (exited with 255).',
    )
    expect(log[0]).toBe(
      'scp connection failed (Broken pipe); retrying in 2.0 s (1/3).',
    )
    expect(err.join('')).toContain('Broken pipe')
  })
})

it('receives a file by its name, in its own folder: rsync reads `C:` as a host', () => {
  const { calls, exec } = scriptedRunner([{ status: 0 }])
  const folder = tempFolder('receive')
  const ranIn: (string | undefined)[] = []
  const vps = overSsh(TARGET, {
    exec: (command, args, opts) => {
      ranIn.push(opts.cwd)
      return exec(command, args, opts)
    },
  })

  vps.receive('/opt/filmes/data/db/v1.sqlite', join(folder, 'local.sqlite'))

  expect(calls[0]?.args.slice(-2)).toEqual([
    `${TARGET.user}@${TARGET.host}:/opt/filmes/data/db/v1.sqlite`,
    './local.sqlite',
  ])
  expect(ranIn).toEqual([folder])
})

it('sends a file by its name too, from its own folder', () => {
  const { calls, exec } = scriptedRunner([{ status: 0 }])
  const vps = overSsh(TARGET, { exec })
  const folder = tempFolder('send')

  vps.send(join(folder, 'v1.sqlite'), '/opt/filmes/data/db/v1.sqlite.part')

  expect(calls[0]?.args.slice(-2)).toEqual([
    './v1.sqlite',
    `${TARGET.user}@${TARGET.host}:/opt/filmes/data/db/v1.sqlite.part`,
  ])
  expect(calls[0]?.cwd).toBe(folder)
})

describe('rsync transfer retries and ssh options (#1835)', () => {
  it('retries rsync send and receive on pre-connect ssh failure and never on mid-transfer drop', () => {
    const { vps, calls, waits } = scriptedVps([
      {
        status: 255,
        sshLog:
          'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\r\n',
      },
      { status: 0 },
      {
        status: 255,
        sshLog: 'client_loop: send disconnect: Broken pipe\r\n',
      },
    ])

    vps.send('/tmp/db.sqlite', '/opt/filmes/data/db/v1.sqlite.part')
    expect(calls[0]?.args).toContain('--compress-choice=zstd')
    // The VPS has one vCPU and one disk, which the site needs first (#4080).
    expect(calls[0]?.args).toContain('--bwlimit=8192')
    expect(calls[0]?.args).toContain(
      '--rsync-path=nice -n 19 ionice -c 3 rsync',
    )
    expect(calls).toHaveLength(2)
    expect(waits).toEqual([2_000])

    expect(() =>
      vps.receive('/opt/filmes/data/db/v1.sqlite', '/tmp/local.sqlite'),
    ).toThrow('rsync failed (exited with 255); the local file is as it was')
    expect(calls).toHaveLength(3)
    expect(waits).toEqual([2_000])
  })

  it('honours custom ConnectTimeout and omits -i when no key is set', () => {
    const refused = {
      status: 255,
      sshLog:
        'ssh: connect to host 203.0.113.7 port 22: Connection refused\r\n',
    }
    const { vps, calls, waits, log, err } = scriptedVps(
      [refused, refused, refused, refused],
      {
        target: { host: '203.0.113.7', port: '22', user: 'root' },
        connectTimeoutSeconds: 2,
      },
    )

    expect(() => vps.run('echo never')).toThrow(
      'ssh failed after 4 attempts (exited with 255).',
    )
    expect(calls[0]?.args).toContain('ConnectTimeout=2')
    expect(calls[0]?.args).not.toContain('-i')
    expect(waits).toEqual([2_000, 4_000, 8_000])
    expect(log).toHaveLength(3)
    expect(err.join('')).toContain('Connection refused')
  })
})

describe('multi-step plan: retries only the failed connection (#1835)', () => {
  it('retries only the step whose ssh connection failed, without repeating earlier steps', () => {
    const executed: string[] = []
    let step2Attempts = 0
    const exec: SshCommandRunner = (command, args, options) => {
      const script = options.input ?? ''
      if (script.includes('STEP=two') && step2Attempts < 2) {
        step2Attempts += 1
        const log = sshLogPath(command, args)
        if (log)
          writeFileSync(
            log,
            'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\r\n',
            'utf8',
          )
        return { status: 255, stdout: '', stderr: '' }
      }
      const match = /STEP=(\w+)/.exec(script)
      if (match?.[1]) executed.push(match[1])
      return { status: 0, stdout: `${match?.[1] ?? ''}\n`, stderr: '' }
    }
    const waits: number[] = []
    const log: string[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: (line) => log.push(line),
      writeErr: () => {},
    })

    followThePlan({
      steps: [
        { name: 'One', script: 'STEP=one' },
        { name: 'Two', script: 'STEP=two' },
        { name: 'Three', script: 'STEP=three' },
      ],
      vps,
      say: (line) => log.push(line),
      now: () => 0,
    })

    expect(executed).toEqual(['one', 'two', 'three'])
    expect(waits).toEqual([2_000, 4_000])
  })
})

describe('multi-step plan: stops on ambiguous drop (#1835)', () => {
  it('stops immediately without replaying a step that ran and then failed ambiguously', () => {
    const executed: string[] = []
    const exec: SshCommandRunner = (command, args, options) => {
      const script = options.input ?? ''
      const match = /STEP=(\w+)/.exec(script)
      if (match?.[1]) executed.push(match[1])
      if (match?.[1] === 'two') {
        // Simulates a connection drop after the remote step started running.
        const log = sshLogPath(command, args)
        if (log)
          writeFileSync(
            log,
            'client_loop: send disconnect: Broken pipe\r\n',
            'utf8',
          )
        return { status: 255, stdout: '', stderr: '' }
      }
      return { status: 0, stdout: '', stderr: '' }
    }
    const waits: number[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: () => {},
      writeErr: () => {},
    })

    expect(() =>
      followThePlan({
        steps: [
          { name: 'One', script: 'STEP=one' },
          { name: 'Two', script: 'STEP=two' },
          { name: 'Three', script: 'STEP=three' },
        ],
        vps,
        say: () => {},
        now: () => 0,
      }),
    ).toThrow('ssh failed (exited with 255).')

    expect(executed).toEqual(['one', 'two'])
    expect(waits).toEqual([])
  })
})

it('keeps transport diagnostics private while reporting remote script failures', () => {
  const secret = TARGET.host + ' ' + TARGET.key
  const warning = { status: 0, sshLog: secret, stderr: secret }
  const { vps, log, err } = scriptedVps([
    { status: 255, sshLog: 'Banner exchange: Connection to ' + secret },
    { ...warning, stdout: secret },
    warning,
    { ...warning, status: 1 },
    { ...warning, status: 255, stderr: 'Migration failed on ' + secret },
    { status: null, error: new Error(secret) },
  ])
  expect(vps.run('probe')).not.toContain(TARGET.host)
  vps.upload('.', ['file'])
  expect(() => vps.send('a', 'b')).toThrow('rsync failed')
  expect(() => vps.run('migrate')).toThrow('ssh failed')
  expect(() => vps.receive('a', 'b')).toThrow('rsync failed (command failed);')
  expect(log).toHaveLength(1)
  expect(err.join('')).toContain('Migration failed')
  for (const value of [TARGET.host, TARGET.key!])
    expect([...log, ...err].join('')).not.toContain(value)
})

it('captures stdout and stderr from the actual transport processes', () => {
  const bin = tempFolder('offline-transport')
  for (const name of ['ssh', 'scp', 'rsync'])
    writeFileSync(
      join(bin, name),
      `#!/bin/sh
while IFS= read -r line; do :; done
echo "${TARGET.host} ${TARGET.key}"
echo "diagnostic ${TARGET.host} ${TARGET.key}" >&2
`,
      { mode: 0o700 },
    )
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
      import { overSsh } from './scripts/vps.ts'
      const vps=overSsh(${JSON.stringify(TARGET)})
      console.log(vps.run('probe'))
      vps.upload('.', ['file'])
      vps.receive('a','b')
    `,
    ],
    {
      env: { PATH: bin },
      encoding: 'utf8',
      cwd: join(import.meta.dirname, '..'),
    },
  )
  expect(child.status).toBe(0)
  expect(child.stderr).toContain('diagnostic')
  expect(child.stdout + child.stderr).not.toContain(TARGET.host)
  expect(child.stdout + child.stderr).not.toContain(TARGET.key!)
})

it('does not expose arguments when spawning the transport throws', () => {
  const vps = overSsh(TARGET, {
    exec: () => {
      throw new Error(TARGET.host + ' ' + TARGET.key)
    },
  })
  expect(() => vps.run('probe')).toThrow('ssh could not start.')
})
