// SSH connection retries in `overSsh` (#1835): only a connection that failed
// before anything ran on the VPS is retried (3 times with growing waits); an
// ambiguous failure or a step that already ran is never replayed.
import { existsSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { describe, expect, it } from 'vite-plus/test'
import {
  followThePlan,
  overSsh,
  type SshCommandResult,
  type SshCommandRunner,
  type Target,
} from './vps.ts'
import { NO_BASH } from './vps-test-kit.ts'

const TARGET: Target = {
  host: '203.0.113.7',
  port: '2222',
  user: 'deploy',
  key: '/tmp/fake-key',
}

/** Finds the `-E <logFile>` path passed to `ssh` (directly or inside
 * `rsync -e`). */
function sshLogPath(command: string, args: readonly string[]): string | null {
  if (command === 'ssh') {
    const i = args.indexOf('-E')
    return i >= 0 ? (args[i + 1] ?? null) : null
  }
  if (command === 'rsync') {
    const i = args.indexOf('-e')
    const ssh = i >= 0 ? (args[i + 1] ?? '') : ''
    const match = /-E\s+(?:'([^']+)'|(\S+))/.exec(ssh)
    return match?.[1] ?? match?.[2] ?? null
  }
  return null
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

describe('overSsh connection retries (#1835)', () => {
  it('passes ConnectTimeout and an ssh log file, and returns stdout on success without waiting', () => {
    const { calls, exec } = scriptedRunner([{ status: 0, stdout: 'ok\n' }])
    const waits: number[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      writeErr: () => {},
    })

    expect(vps.run('echo ok')).toBe('ok\n')
    expect(calls).toHaveLength(1)
    expect(waits).toEqual([])
    expect(calls[0]?.command).toBe('ssh')
    expect(calls[0]?.args).toContain('ConnectTimeout=15')
    expect(sshLogPath('ssh', calls[0]?.args ?? [])).not.toBeNull()
  })

  it('retries a failed ssh connection up to 3 times with growing waits and succeeds on the 4th attempt', () => {
    const { calls, exec } = scriptedRunner([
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
    const waits: number[] = []
    const log: string[] = []
    const err: string[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: (line) => log.push(line),
      writeErr: (text) => err.push(text),
    })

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

  it('stops after 3 retries (4 attempts) when every connection attempt fails', () => {
    const timedOut = {
      status: 255,
      sshLog:
        'ssh: connect to host 203.0.113.7 port 2222: Connection timed out\r\n',
    }
    const { calls, exec } = scriptedRunner([
      timedOut,
      timedOut,
      timedOut,
      timedOut,
    ])
    const waits: number[] = []
    const err: string[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: () => {},
      writeErr: (text) => err.push(text),
    })

    expect(() => vps.run('echo hi')).toThrow(
      'ssh failed after 4 attempts (exited with 255).',
    )
    expect(calls).toHaveLength(4)
    expect(waits).toEqual([2_000, 4_000, 8_000])
    expect(err.join('')).toContain('Connection timed out')
  })

  it.each([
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
  ])('retries pre-connect %s', (_label, sshLog) => {
    const { calls, exec } = scriptedRunner([
      { status: 255, sshLog },
      { status: 0, stdout: 'ok\n' },
    ])
    const waits: number[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: () => {},
      writeErr: () => {},
    })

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
    const exec: SshCommandRunner = (command, args, options) => {
      const log = sshLogPath(command, args)
      if (log) seenPaths.push(log)
      return base.exec(command, args, options)
    }
    const vps = overSsh(TARGET, {
      exec,
      wait: () => {},
      writeErr: () => {},
    })

    vps.run('echo ok')
    expect(() => vps.run('exit 1')).toThrow('ssh failed (exited with 1).')
    expect(seenPaths).toHaveLength(2)
    for (const path of seenPaths) expect(existsSync(path)).toBe(false)
  })
})

describe('never replays on ambiguous or post-connect failure (#1835)', () => {
  it.each<[string, FakeOutcome, string]>([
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
        stderr:
          'ssh: connect to host github.com port 22: Connection timed out\n',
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
  ])('does not retry on %s', (_label, outcome, expectedMessage) => {
    const { calls, exec } = scriptedRunner([outcome])
    const waits: number[] = []
    const err: string[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: () => {},
      writeErr: (text) => err.push(text),
    })

    expect(() => vps.run('docker run ...')).toThrow(expectedMessage)
    expect(calls).toHaveLength(1)
    expect(waits).toEqual([])
    expect(err.join('')).toBe(outcome.sshLog ?? '')
  })
})

describe('scp upload and rsync transfer retries (#1835)', () => {
  it.each([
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
  ])('retries scp on pre-connect failure: %s', (_label, status, stderr) => {
    const { calls, exec } = scriptedRunner([{ status, stderr }, { status: 0 }])
    const waits: number[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: () => {},
      writeErr: () => {},
    })

    vps.upload('/tmp/nginx', ['filmes.conf'])
    expect(calls).toHaveLength(2)
    expect(waits).toEqual([2_000])
    expect(calls[0]?.args).toContain('ConnectTimeout=15')
  })

  it.each([
    ['mid-transfer scp close', 255, 'scp: Connection closed\n'],
    ['mid-transfer lost connection', 1, 'lost connection\n'],
    [
      'remote permission denied',
      1,
      'scp: /opt/filmes/upload/: Permission denied\n',
    ],
  ])('does not retry scp on %s', (_label, status, stderr) => {
    const { calls, exec } = scriptedRunner([{ status, stderr }])
    const waits: number[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: () => {},
      writeErr: () => {},
    })

    expect(() => vps.upload('/tmp/nginx', ['filmes.conf'])).toThrow(
      `scp failed (exited with ${status}).`,
    )
    expect(calls).toHaveLength(1)
    expect(waits).toEqual([])
  })

  it('retries rsync send and receive on pre-connect ssh failure and never on mid-transfer drop', () => {
    const { calls, exec } = scriptedRunner([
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
    const waits: number[] = []
    const vps = overSsh(TARGET, {
      exec,
      wait: (ms) => waits.push(ms),
      say: () => {},
      writeErr: () => {},
    })

    vps.send('/tmp/db.sqlite', '/opt/filmes/data/db/v1.sqlite.part')
    expect(calls).toHaveLength(2)
    expect(waits).toEqual([2_000])

    expect(() =>
      vps.receive('/opt/filmes/data/db/v1.sqlite', '/tmp/local.sqlite'),
    ).toThrow('rsync failed (exited with 255); the local database is as it was')
    expect(calls).toHaveLength(3)
    expect(waits).toEqual([2_000])
  })
})

describe('multi-step plan: never repeats a step that already ran (#1835)', () => {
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

describe.skipIf(NO_BASH)(
  'real local ssh against a closed loopback port (#1835)',
  () => {
    async function closedLoopbackPort(): Promise<string> {
      const server = createServer()
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      )
      const address = server.address()
      const port =
        address && typeof address === 'object' ? String(address.port) : '1'
      await new Promise<void>((resolve) => server.close(() => resolve()))
      return port
    }

    it('parses real OpenSSH -E output and retries 3 times with growing waits', async () => {
      const port = await closedLoopbackPort()
      const waits: number[] = []
      const log: string[] = []
      const err: string[] = []
      const vps = overSsh(
        { host: '127.0.0.1', port, user: 'root' },
        {
          connectTimeoutSeconds: 2,
          wait: (ms) => waits.push(ms),
          say: (line) => log.push(line),
          writeErr: (text) => err.push(text),
        },
      )

      expect(() => vps.run('echo never')).toThrow(
        'ssh failed after 4 attempts (exited with 255).',
      )
      expect(waits).toEqual([2_000, 4_000, 8_000])
      expect(log).toHaveLength(3)
      expect(err.join('')).toContain('Connection refused')
    })
  },
)
