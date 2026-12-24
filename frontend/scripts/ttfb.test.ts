import { describe, expect, it } from 'vite-plus/test'
import { parsePhases, parseSamples, report, summarize } from './ttfb.ts'

const PHASES = [
  '1000 start',
  '1500 [vps] The host configuration goes to the VPS.',
  '2000 [vps] Upload took 1.0 s.',
  '2100 [vps] Image filmes-app:sha-aaaaaaa pulled.',
  '5000 [vps] Pull took 3.0 s.',
  '9000 [vps] Swap took 4.0 s.',
  '9001 [vps] Total: 8.0 s.',
].join('\n')

describe('the TTFB during a deploy', () => {
  it('each step runs from the line before it to its own "took" line', () => {
    expect(parsePhases(PHASES)).toEqual([
      { name: 'Upload', from: 1000, to: 2000 },
      { name: 'Pull', from: 2000, to: 5000 },
      { name: 'Swap', from: 5000, to: 9000 },
    ])
  })

  it('splits the samples by phase, with the median and the max of the answered ones', () => {
    const samples = parseSamples(
      [
        '500 120 200',
        '1200 130 200',
        '2500 200 200',
        '3500 400 200',
        '4500 300 200',
        '6000 1400 200',
        '7000 15000 0',
        '8000 9800 502',
        '9500 110 200',
        'garbage',
      ].join('\n'),
    )

    expect(summarize(samples, parsePhases(PHASES))).toEqual([
      { phase: 'Before', samples: 1, p50: 120, max: 120, failed: 0 },
      { phase: 'Upload', samples: 1, p50: 130, max: 130, failed: 0 },
      { phase: 'Pull', samples: 3, p50: 300, max: 400, failed: 0 },
      { phase: 'Swap', samples: 3, p50: 1400, max: 1400, failed: 2 },
      { phase: 'After', samples: 1, p50: 110, max: 110, failed: 0 },
    ])
  })

  it('writes a Markdown table for the job summary', () => {
    const rows = summarize(parseSamples('500 120 200'), parsePhases(PHASES))

    expect(report(rows, '/entrar')).toBe(
      [
        '### TTFB of /entrar during the deploy',
        '',
        '| Phase | Requests | p50 | Max | Failed |',
        '| --- | ---: | ---: | ---: | ---: |',
        '| Before | 1 | 120 ms | 120 ms | 0 |',
        '',
      ].join('\n'),
    )
  })

  it('says so when nothing was measured', () => {
    expect(report(summarize([], []), '/entrar')).toContain('No samples.')
  })
})
