import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder'
import {
  closeServerStages,
  playbackStages,
  recordPlay,
  serverStages,
} from './playback-stages'
import { recordConversion } from './conversion-counts'

const day = 86_400_000
const tv = { client: 'app', device: 'tv', route: 'torrent' }

const file = () => join(tempFolder('filmes-stages'), 'stages.sqlite')

test('the median of each stage and the plays of each client are read back by whoever opens the file next', () => {
  const path = file()
  const before = playbackStages(path)
  for (const ms of [2000, 9000, 4000])
    before.record(tv, [{ stage: 'firstFrame', ms, ended: 'ok' }])
  before.record(tv, [{ stage: 'failed', ms: 30_000, ended: 'failed' }])
  before.record({ ...tv, client: 'site', device: 'desktop' }, [
    { stage: 'firstFrame', ms: 1000, ended: 'ok' },
  ])
  before.close()
  const after = playbackStages(path)
  onTestFinished(after.close)
  after.record(tv, [{ stage: 'firstFrame', ms: 4040, ended: 'ok' }])
  expect(after.report()).toEqual({
    plays: [
      { ...tv, started: 4, failed: 1, left: 0 },
      {
        ...tv,
        client: 'site',
        device: 'desktop',
        started: 1,
        failed: 0,
        left: 0,
      },
    ],
    stages: [
      { ...tv, stage: 'failed', ended: 'failed', count: 1, medianMs: 30_000 },
      { ...tv, stage: 'firstFrame', ended: 'ok', count: 4, medianMs: 4000 },
      {
        ...tv,
        client: 'site',
        device: 'desktop',
        stage: 'firstFrame',
        ended: 'ok',
        count: 1,
        medianMs: 1000,
      },
    ],
    resumes: [],
    copies: [],
    conversions: [],
  })
})

test('a report covers the days asked for, and 90 days are kept', () => {
  let now = Date.UTC(2026, 10, 20)
  const stages = playbackStages(undefined, () => now)
  const counted = (from?: string, to?: string) =>
    stages.report(from, to).plays.reduce((sum, row) => sum + row.started, 0)
  const play = () =>
    stages.record(tv, [{ stage: 'firstFrame', ms: 100, ended: 'ok' }])
  play()
  now += 10 * day
  play()
  expect(counted()).toBe(2)
  expect(counted('2026-11-21')).toBe(1)
  expect(counted('2026-11-01', '2026-11-20')).toBe(1)
  now += 80 * day
  play()
  expect(counted('2026-11-01', '2026-11-20')).toBe(0)
  expect(counted()).toBe(2)
})

test('resumes are counted beside the stages, in a file from before them too (#4962)', () => {
  let now = Date.UTC(2026, 10, 20)
  const day = 86_400_000
  const path = file()
  const old = new DatabaseSync(path)
  old.exec(`CREATE TABLE stage_counts (
    day TEXT NOT NULL, client TEXT NOT NULL, device TEXT NOT NULL,
    route TEXT NOT NULL, stage TEXT NOT NULL, ended TEXT NOT NULL,
    step INTEGER NOT NULL, count INTEGER NOT NULL,
    PRIMARY KEY (day, client, device, route, stage, ended, step)
  ) STRICT, WITHOUT ROWID`)
  old.close()
  const stages = playbackStages(path, () => now)
  onTestFinished(() => stages.close())
  const kept = { first: 'slow', reason: 'tracks-unread', opened: 'slow' }
  stages.recordResume({ mode: 'cast', ...kept }, ['tracks-unread', 'camera'])
  now += 10 * day
  stages.recordResume({ mode: 'cast', ...kept }, ['tracks-unread'])
  stages.recordResume({ mode: 'browser', ...kept }, [])
  expect(stages.report()).toEqual({
    plays: [],
    stages: [],
    resumes: [
      { mode: 'browser', ...kept, count: 1 },
      { mode: 'cast', ...kept, count: 2 },
    ],
    copies: [
      { mode: 'cast', status: 'camera', count: 1 },
      { mode: 'cast', status: 'tracks-unread', count: 2 },
    ],
    conversions: [],
  })
  expect(stages.report('2026-11-21').copies).toHaveLength(1)
  now += 80 * day
  stages.recordResume({ mode: 'browser', ...kept }, [])
  expect(stages.report().copies).toHaveLength(1)
  expect(stages.report().resumes).toMatchObject([{ count: 2 }, { count: 1 }])
})

const report = {
  client: 'app',
  context: { device: 'tv', network: 'wired' },
  route: 'debrid',
  stages: { list: 900, firstBytes: 1500, playerReady: 1900, firstFrame: 2000 },
}

test('plays that started, failed and were left are counted apart, their stages too', () => {
  onTestFinished(closeServerStages)
  for (const stages of [
    report.stages,
    { list: 800, failed: 9000 },
    { list: 700, firstPeer: 6000, left: 40_000 },
    // The browser waits for her tap: it started, and has no first frame.
    { list: 500, playerReady: 1500, awaitingTap: 1500 },
  ])
    expect(recordPlay({ ...report, stages })).toBe(true)
  const { plays, stages } = serverStages().report()
  expect(plays).toEqual([
    {
      client: 'app',
      device: 'tv',
      route: 'debrid',
      started: 2,
      failed: 1,
      left: 1,
    },
  ])
  const medians = (stage: string) =>
    stages
      .filter((s) => s.stage === stage)
      .map(({ ended, count, medianMs }) => [ended, count, medianMs])
  expect(medians('list')).toEqual([
    ['ok', 2, 500],
    ['left', 1, 700],
    ['failed', 1, 800],
  ])
  expect(medians('firstPeer')).toEqual([['left', 1, 6000]])
  expect(medians('left')).toEqual([['left', 1, 40_000]])
  expect(medians('firstFrame')).toEqual([['ok', 1, 2000]])
})

test('the stops and the changes of source of films that started are counted, and are no plays', () => {
  onTestFinished(closeServerStages)
  for (const stages of [
    report.stages,
    { switched: 31_000 },
    { switched: 90_000 },
    { stalled: 17_000 },
    { slow: 60_000 },
  ])
    expect(recordPlay({ ...report, stages })).toBe(true)
  for (const stages of [{ stalled: -1 }, { stalled: 1, switched: 1 }, {}])
    expect(recordPlay({ ...report, stages })).toBe(false)
  const { plays, stages } = serverStages().report()
  expect(plays).toMatchObject([{ started: 1, failed: 0, left: 0 }])
  expect(
    stages
      .filter((s) => ['slow', 'stalled', 'switched'].includes(s.stage))
      .map(({ stage, count, medianMs }) => [stage, count, medianMs]),
  ).toEqual([
    ['slow', 1, 60_000],
    ['stalled', 1, 17_000],
    ['switched', 2, 31_000],
  ])
})

test('nothing but the fixed categories and the times is ever written', () => {
  const path = file()
  vi.stubEnv('FILMES_PLAYBACK_STAGES', path)
  onTestFinished(() => {
    closeServerStages()
    vi.unstubAllEnvs()
  })
  const secrets = ['tt9000102', 'casa-secreta', 'bruno', 'Film.mkv', '10.0.0.7']
  const [film, household, person, release, address] = secrets
  expect(
    recordPlay({
      ...report,
      film,
      household,
      attendees: [person],
      context: { ...report.context, address },
      stages: { ...report.stages, [release!]: 5, url: 7 },
    }),
  ).toBe(true)
  for (const wrong of [
    { client: person },
    { route: release },
    { context: { device: household } },
    { stages: { list: address, firstFrame: 1 } },
    { stages: { list: 1 } },
    { stages: { firstFrame: 1, failed: 1, left: 0 } },
    { stages: { firstFrame: -1 } },
  ])
    expect(recordPlay({ ...report, ...wrong })).toBe(false)
  expect(serverStages().report().stages).toHaveLength(4)
  closeServerStages()
  const bytes = readFileSync(path, 'latin1')
  expect(bytes).toContain('firstBytes')
  for (const secret of secrets) expect(bytes).not.toContain(secret)
})

test('a file that cannot be opened does not fail the play', () => {
  vi.stubEnv('FILMES_PLAYBACK_STAGES', '/nowhere/at/all.sqlite')
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  onTestFinished(() => {
    vi.unstubAllEnvs()
    warned.mockRestore()
  })
  expect(recordPlay(report)).toBe(true)
  expect(warned).toHaveBeenCalledOnce()
})

const conversion = {
  mode: 'cast',
  ended: 'answered',
  ms: 3000,
  wait: 20,
  waiting: false,
}

test('a conversion is counted by how it ended, in the band of its time (#4758)', () => {
  onTestFinished(closeServerStages)
  for (const ms of [0, 2000, 2001, 8000, 8001, 12_000, 16_000, 16_001, 25_000])
    expect(recordConversion({ conversion: { ...conversion, ms } })).toBe(true)
  const silent = { ...conversion, mode: 'browser', ended: 'silent' }
  for (const [ms, wait] of [
    [20_004, 20],
    [8005, 8],
  ])
    expect(
      recordConversion({ conversion: { ...silent, ms, wait, waiting: true } }),
    ).toBe(true)
  const answered = { mode: 'cast', copy: 'none', wait: 20, ended: 'answered' }
  const gaveUp = { mode: 'browser', copy: 'waiting', ended: 'silent', count: 1 }
  expect(serverStages().report().conversions).toEqual([
    { ...gaveUp, wait: 8, upTo: 8 },
    { ...gaveUp, wait: 20, upTo: 20 },
    { ...answered, upTo: 2, count: 2 },
    { ...answered, upTo: 4, count: 1 },
    { ...answered, upTo: 8, count: 1 },
    { ...answered, upTo: 12, count: 2 },
    { ...answered, upTo: 16, count: 1 },
    { ...answered, upTo: 20, count: 2 },
  ])
})

test('conversions are kept 90 days, and nothing but the fixed words and the band is written', () => {
  const path = file()
  vi.useFakeTimers({ now: Date.UTC(2026, 10, 20), toFake: ['Date'] })
  vi.stubEnv('FILMES_PLAYBACK_STAGES', path)
  onTestFinished(() => {
    closeServerStages()
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })
  const secrets = ['tt9000102', 'casa-secreta', 'Film.mkv']
  const [film, household, release] = secrets
  const body = { film, household, conversion: { ...conversion, release } }
  expect(recordConversion(body)).toBe(true)
  for (const wrong of [
    { mode: household },
    { ended: release },
    { ms: -1 },
    { ms: film },
    { waiting: release },
    { wait: 9 },
  ])
    expect(recordConversion({ conversion: { ...conversion, ...wrong } })).toBe(
      false,
    )
  expect(recordConversion({ film })).toBe(false)
  expect(serverStages().report('2026-11-21').conversions).toEqual([])
  expect(serverStages().report().conversions).toMatchObject([{ count: 1 }])
  vi.setSystemTime(Date.UTC(2026, 10, 20) + 90 * day)
  recordConversion({ conversion: { ...conversion, mode: 'browser' } })
  expect(serverStages().report().conversions).toMatchObject([
    { mode: 'browser', count: 1 },
  ])
  closeServerStages()
  const bytes = readFileSync(path, 'latin1')
  expect(bytes).toContain('answered')
  for (const secret of secrets) expect(bytes).not.toContain(secret)
})
