// Hardware-only cold launch comparison (#6234). The keeper owns the session.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { LAB_PACKAGE } from '../lab-apk-check.ts'
import { LAB_ACTIVITY } from './devq.ts'
import { planAlternatingSchedule } from './runner.ts'
import { getDeviceProfile } from './devices.ts'
import { comparePairs, measureNoise } from './verdict.ts'

const BLOCK = 65536
const roles = planAlternatingSchedule().map(({ role }) =>
  role === 'base' ? 'A' : 'B',
)

// Copy the longest aligned common extent locally on the Stick. Both complete
// signed APKs still travel to the keeper for inspection and pin verification.
function staging(a: Buffer, b: Buffer) {
  if (a.equals(b)) return 'Use the same staged APK for both roles.'
  let start = 0
  let count = 0
  let run = 0
  for (let end = BLOCK; end <= Math.min(a.length, b.length); end += BLOCK) {
    const same = a
      .subarray(end - BLOCK, end)
      .equals(b.subarray(end - BLOCK, end))
    run = same ? run + 1 : 0
    if (run > count) {
      count = run
      start = end / BLOCK - run
    }
  }
  if (!count) return 'Stage B once in the same directory.'
  const offset = start * BLOCK
  const end = offset + count * BLOCK
  return [
    'To avoid transferring shared bytes twice over Wi-Fi, split the pinned B on the host into',
    `prefix [0,${offset}) and suffix [${end},${b.length}) in bytes. Push only those two files.`,
    'In the isolated device staging directory with A.apk run',
    `(cat prefix && dd if=A.apk bs=${BLOCK} skip=${start} count=${count} && cat suffix) > B.apk`,
    'and verify B against the full host file before installation. If unsupported stage full B once.',
  ].join(' ')
}

export function buildStartupRequest(a: Buffer, b: Buffer, ticket: string) {
  const base = createHash('sha256').update(a).digest('hex')
  const candidate = createHash('sha256').update(b).digest('hex')
  const order = roles.join(' ')
  return {
    format: 1,
    emulation: false,
    suite: true,
    device: 'firestick2',
    only_this_device: true,
    ticket,
    requester: ticket,
    purpose:
      'Time six cold starts from keeper claim through restoration and request close. Informational only.',
    setup:
      'Finder lab, matched RingTiming builds, existing invented lab picker and fixed clip fixture as in 634. No playback or navigation.',
    apps: [LAB_PACKAGE],
    build: { apk_sha256: candidate },
    minutes: 10,
    min_mb_per_s: 0.2,
    quiet: true,
    steps: [
      `Reuse the 634 keeper adapter. Check host SHA-256 A=${base} B=${candidate}, same lab package, signer and version. Preserve picker data. Back up prior APK on device and record digest/version before changes.`,
      'Use one session and lab relay 5182. Stage A once, using a local copy if already installed and verified.',
      staging(a, b),
      `Finish transfers before timing. Run ${order}. Install from device storage only on digest changes. Verify installed digest and version for every slot (device SHA-1 vs pinned host bytes if needed). Stop on mismatch.`,
      `Same invented picker each time, three quick shell readiness checks, frame sampler on. Force-stop, settle 800 ms, am start -W -n ${LAB_ACTIVITY}, settle 2500 ms. No retries or extra controls.`,
      'Always restore and verify previous APK digest/version, data, test flag and HDMI-CEC, remove staging and temporary files, close session and request promptly. Report incomplete or late work honestly.',
    ],
    measure: [
      'Return model, pins {A,B} with SHA-256 values, staging method, six ordered samples [{role:"A" or "B",ms:TotalTime}], exclusions, spoiled, pinsVerified and restored booleans with verification details. No private data. Occupancy uses queue started_at to closed_at.',
    ],
  }
}

if (import.meta.main) {
  const [base, candidate, ticket] = process.argv.slice(2)
  if (base === '--report') {
    const record: StartupRecord = JSON.parse(readFileSync(0, 'utf8'))
    console.log(JSON.stringify(startupReport(record), null, 2))
  } else if (!base || !candidate || !ticket) {
    throw new Error('Expected base.apk candidate.apk filmes#ticket')
  } else {
    const request = buildStartupRequest(
      readFileSync(base),
      readFileSync(candidate),
      ticket,
    )
    console.log(JSON.stringify(request, null, 2))
  }
}

type StartupRecord = {
  build: { apk_sha256: string }
  files: readonly { sha256: string }[]
  state: string
  device: string
  emulation: boolean
  run?: { started_at: string }
  closed_at?: string
  result?: {
    model: string
    pins: { A: string; B: string }
    not_put_back: readonly unknown[]
    left_running: readonly unknown[]
    pinsVerified: boolean
    restored: boolean
    spoiled: boolean
    exclusions: readonly unknown[]
    samples: readonly { role: string; ms: number }[]
  }
}

function empty(value: unknown) {
  return Array.isArray(value) && value.length === 0
}

function matchedPins(record: StartupRecord) {
  const pins = record.result?.pins
  if (!pins || !Array.isArray(record.files)) return false
  const files = new Set(record.files.map((file) => file?.sha256))
  return (
    pins.B === record.build?.apk_sha256 &&
    [pins.A, pins.B].every(
      (pin) => /^[a-f0-9]{64}$/.test(pin) && files.has(pin),
    ) &&
    files.size === new Set([pins.A, pins.B]).size
  )
}

export function startupReport(record: StartupRecord) {
  const seconds =
    (Date.parse(record.closed_at ?? '') -
      Date.parse(record.run?.started_at ?? '')) /
    1000
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return { status: 'inconclusive', seconds: null }
  }
  const result = record.result
  if (
    record.state !== 'done' ||
    record.device !== 'firestick2' ||
    record.emulation !== false ||
    result?.model !== 'AFTMM' ||
    result.restored !== true ||
    result.pinsVerified !== true ||
    result.spoiled !== false ||
    !matchedPins(record) ||
    !empty(result.exclusions) ||
    !empty(result.not_put_back) ||
    !empty(result.left_running) ||
    !Array.isArray(result.samples) ||
    result.samples.length !== roles.length ||
    roles.some((role, i) => {
      const sample = result.samples[i]
      return (
        sample?.role !== role ||
        !Number.isSafeInteger(sample.ms) ||
        sample.ms <= 0
      )
    })
  ) {
    return { status: 'inconclusive', seconds }
  }
  const { samples } = result
  const bases = samples.filter((s) => s.role === 'A').map((s) => s.ms)
  const candidates = samples.filter((s) => s.role === 'B').map((s) => s.ms)
  const spreadMs = measureNoise(bases)
  const floor = getDeviceProfile('firestick2').provisionalNoiseFloors.find(
    (entry) => entry.metric === 'app_start_usable',
  )!
  const thresholdMs = Math.max(floor.floorMs, spreadMs)
  return {
    seconds,
    status: seconds <= 600 ? 'fits' : 'over_budget',
    spreadMs,
    thresholdMs,
    comparison: comparePairs(
      bases.map((base, i) => ({ base, candidate: candidates[i]! })),
      thresholdMs,
    ),
  }
}
