import { describe, expect, it } from 'vite-plus/test'
import {
  DeviceResultValidationError,
  judgeDeviceRun,
  parseDeviceResult,
  RESULT_SCHEMA_VERSION,
  validateDeviceResult,
  type BuildRun,
  type DeviceMeasurementInput,
} from './index.ts'

function run(
  samples: readonly (number | null)[],
  temperatureC: number | null = 42,
): BuildRun {
  return { samples, temperatureC }
}

function validInput(
  overrides: Partial<DeviceMeasurementInput> = {},
): DeviceMeasurementInput {
  return {
    schemaVersion: RESULT_SCHEMA_VERSION,
    device: { model: 'AFTSS', os: 'Fire OS 7.6.7.1 (API 28)' },
    builds: {
      base: {
        id: 'finder-1.4.0',
        version: '1.4.0',
        commit: '62f1cd6fe7072475bebcc2a48eb5ebea27947f18',
      },
      candidate: {
        id: 'finder-1.4.1',
        version: '1.4.1',
        commit: '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b',
      },
    },
    flow: 'play_to_picture',
    metric: 'play_to_picture',
    unit: 'ms',
    status: 'completed',
    pairs: [
      {
        pair: 1,
        order: ['base', 'candidate'],
        base: run([1200]),
        candidate: run([1205]),
      },
      {
        pair: 2,
        order: ['candidate', 'base'],
        base: run([1210]),
        candidate: run([1205]),
      },
      {
        pair: 3,
        order: ['base', 'candidate'],
        base: run([1205]),
        candidate: run([1200]),
      },
    ],
    ...overrides,
  }
}

describe('schema validation and JSON round-trip', () => {
  it('validates and round-trips a judged result with full 40-char commit SHAs and 4-part OS versions', () => {
    const judged = judgeDeviceRun(validInput())
    const json = JSON.stringify(judged)
    const parsed = parseDeviceResult(json)

    expect(parsed).toEqual(judged)
    expect(validateDeviceResult(parsed)).toEqual({ ok: true, value: judged })
  })

  it('rejects wrong schemaVersion, unknown flow/metric, or mismatched unit', () => {
    expect(() =>
      judgeDeviceRun({
        ...validInput(),
        schemaVersion: 2 as typeof RESULT_SCHEMA_VERSION,
      }),
    ).toThrow(DeviceResultValidationError)

    expect(() =>
      judgeDeviceRun({
        ...validInput(),
        flow: 'custom_flow' as DeviceMeasurementInput['flow'],
      }),
    ).toThrow(DeviceResultValidationError)

    expect(() =>
      judgeDeviceRun({
        ...validInput(),
        metric: 'memory',
        unit: 'ms',
      }),
    ).toThrow(DeviceResultValidationError)
  })

  it('rejects negative or non-finite samples so missing data must be null', () => {
    expect(() =>
      judgeDeviceRun(
        validInput({
          pairs: [
            {
              pair: 1,
              order: ['base', 'candidate'],
              base: run([-1]),
              candidate: run([1200]),
            },
            {
              pair: 2,
              order: ['candidate', 'base'],
              base: run([1200]),
              candidate: run([1200]),
            },
            {
              pair: 3,
              order: ['base', 'candidate'],
              base: run([1200]),
              candidate: run([1200]),
            },
          ],
        }),
      ),
    ).toThrow(DeviceResultValidationError)

    expect(() =>
      judgeDeviceRun(
        validInput({
          pairs: [
            {
              pair: 1,
              order: ['base', 'candidate'],
              base: run([Number.NaN]),
              candidate: run([1200]),
            },
            {
              pair: 2,
              order: ['candidate', 'base'],
              base: run([1200]),
              candidate: run([1200]),
            },
            {
              pair: 3,
              order: ['base', 'candidate'],
              base: run([1200]),
              candidate: run([1200]),
            },
          ],
        }),
      ),
    ).toThrow(DeviceResultValidationError)
  })

  it('rejects a serialized result that claims passed while listing missing data', () => {
    const judged = judgeDeviceRun(validInput())
    const tampered = {
      ...judged,
      verdict: 'passed',
      missing: [
        {
          scope: 'pair',
          pair: 1,
          build: 'base',
          field: 'samples',
          reason: 'missing_sample',
        },
      ],
    }

    const check = validateDeviceResult(tampered)
    expect(check.ok).toBe(false)
  })

  it('rejects contradictory not_run input that also includes pairs', () => {
    expect(() =>
      judgeDeviceRun(
        validInput({
          status: 'not_run',
          statusReason: 'device_busy',
        }),
      ),
    ).toThrow(DeviceResultValidationError)
  })
})

describe('privacy enforcement — no titles, accounts, addresses or keys', () => {
  it('rejects unknown extra fields such as title, account, email, address or apiKey', () => {
    const base = judgeDeviceRun(validInput())
    for (const extra of [
      { title: 'The Matrix' },
      { account: 'alice' },
      { email: 'alice@example.org' },
      { address: '192.168.1.50' },
      { url: 'https://finder.temestudo.cloud' },
      { apiKey: 'secret' },
      { token: 'abc' },
    ]) {
      const check = validateDeviceResult({ ...base, ...extra })
      expect(check.ok).toBe(false)
    }
  })

  it('rejects IMDb title IDs and explicit title labels in string fields', () => {
    for (const statusReason of [
      'failed_on_tt0133093',
      'title: The Godfather',
      'movie=Inception',
    ]) {
      expect(() =>
        judgeDeviceRun(
          validInput({
            status: 'not_run',
            statusReason,
            pairs: [],
          }),
        ),
      ).toThrow(DeviceResultValidationError)
    }
  })

  it('rejects accounts and email addresses in string fields', () => {
    for (const statusReason of [
      'signed in as bruno@example.org',
      'account=ygor',
      'profile: sala',
    ]) {
      expect(() =>
        judgeDeviceRun(
          validInput({
            status: 'not_run',
            statusReason,
            pairs: [],
          }),
        ),
      ).toThrow(DeviceResultValidationError)
    }
  })

  it('rejects URLs, IPv4/IPv6/MAC addresses, hostnames and user file paths', () => {
    for (const statusReason of [
      'failed fetching https://finder.temestudo.cloud/clip.mp4',
      'clip at http://localhost:5182/video.webm',
      'adb connect 192.168.1.42:5555 failed',
      'host 10.0.0.7 unreachable',
      'dns 8.8.8.8 failed',
      'ipv6 fe80::1a2b:3c4d unreachable',
      'mac aa:bb:cc:dd:ee:ff offline',
      'file /home/alice/videos/sample.mkv missing',
      'magnet:?xt=urn:btih:0123456789abcdef',
    ]) {
      expect(() =>
        judgeDeviceRun(
          validInput({
            status: 'not_run',
            statusReason,
            pairs: [],
          }),
        ),
      ).toThrow(DeviceResultValidationError)
    }

    expect(() =>
      judgeDeviceRun(
        validInput({
          device: { model: '192.168.1.42:5555', os: 'Fire OS 7.6.7.1' },
        }),
      ),
    ).toThrow(DeviceResultValidationError)

    expect(() =>
      judgeDeviceRun(
        validInput({
          device: { model: 'AFTSS', os: 'Fire OS 7.6.7.1 on 192.168.1.42' },
        }),
      ),
    ).toThrow(DeviceResultValidationError)
  })

  it('rejects API keys, bearer tokens, JWTs and secret assignments', () => {
    for (const statusReason of [
      'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig',
      'api_key=abcd1234efgh5678',
      'token: ghp_1234567890abcdefghij',
      'failed with sk-live1234567890abcdef',
      'secret=my-super-secret',
      'key 0123456789abcdef0123456789abcdef',
    ]) {
      expect(() =>
        judgeDeviceRun(
          validInput({
            status: 'not_run',
            statusReason,
            pairs: [],
          }),
        ),
      ).toThrow(DeviceResultValidationError)
    }
  })

  it('rejects forbidden content nested inside a run missingReason', () => {
    expect(() =>
      judgeDeviceRun(
        validInput({
          pairs: [
            {
              pair: 1,
              order: ['base', 'candidate'],
              base: {
                samples: [],
                temperatureC: 42,
                missingReason: 'user alice@example.org timed out',
              },
              candidate: run([1200]),
            },
            {
              pair: 2,
              order: ['candidate', 'base'],
              base: run([1200]),
              candidate: run([1200]),
            },
            {
              pair: 3,
              order: ['base', 'candidate'],
              base: run([1200]),
              candidate: run([1200]),
            },
          ],
        }),
      ),
    ).toThrow(DeviceResultValidationError)
  })

  it('rejects malformed JSON in parseDeviceResult', () => {
    expect(() => parseDeviceResult('{not valid json')).toThrow(
      DeviceResultValidationError,
    )
  })
})

describe('multi-device identity, history key and gating invariants (#5896)', () => {
  it('validates and round-trips device.id, device.historyKey and gating', () => {
    const judged = judgeDeviceRun(
      validInput({
        device: {
          id: 'firestick',
          model: 'AFTSS',
          os: 'Fire OS 7.7.1.8 (API 28)',
          historyKey: 'firestick/AFTSS',
        },
      }),
    )
    const parsed = parseDeviceResult(JSON.stringify(judged))
    expect(parsed.device.id).toBe('firestick')
    expect(parsed.device.historyKey).toBe('firestick/AFTSS')
    expect(parsed.gating).toBe(true)
  })

  it('rejects unknown device.id, cross-labeled historyKey or forbidden content in historyKey', () => {
    expect(() =>
      judgeDeviceRun(
        validInput({
          device: {
            id: 'unknown' as 'firestick',
            model: 'AFTSS',
            os: 'Fire OS 7.7.1.8 (API 28)',
          },
        }),
      ),
    ).toThrow(DeviceResultValidationError)

    expect(() =>
      judgeDeviceRun(
        validInput({
          device: {
            id: 'firestick',
            model: 'AFTSS',
            os: 'Fire OS 7.7.1.8 (API 28)',
            historyKey: 'firestick2/AFTSS',
          },
        }),
      ),
    ).toThrow(DeviceResultValidationError)

    expect(() =>
      judgeDeviceRun(
        validInput({
          device: {
            id: 'redmi',
            model: 'Redmi Note 11 Pro',
            os: 'Android 16 (API 36)',
            historyKey: 'redmi/192.168.1.10',
          },
        }),
      ),
    ).toThrow(DeviceResultValidationError)
  })

  it('rejects a tampered result that marks gating: false while claiming regressed', () => {
    const judged = judgeDeviceRun(validInput())
    const tampered = {
      ...judged,
      gating: false,
      verdict: 'regressed',
    }
    const check = validateDeviceResult(tampered)
    expect(check.ok).toBe(false)
  })
})
