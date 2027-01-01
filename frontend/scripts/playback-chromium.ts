import { chromium } from 'playwright'
import {
  isolatedOutput,
  type Request,
  type Capture,
  type Observations,
} from '../../scripts/playback-output.ts'

export type LabTrial = {
  intent?: Pick<Observations, 'requested' | 'advertised'>
  seconds: number
  prepare: (input: string) => Promise<void>
  input: string
}

// The trusted lab sets up playback. Only this harness obtains a handle and
// collects output. Never consume a handle or capture returned by setup.
export async function chromiumOutput(
  trial: LabTrial,
  request: Request,
): Promise<Capture> {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env['LAB_HEADLESS'],
    args: [
      '--mute-audio',
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  let failure: NonNullable<Capture['failure']> = 'preparation-failed'
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const page = await browser.newPage({
      serviceWorkers: 'block',
      offline: true,
    })
    await page.route('**/*', (route) => route.abort())
    await Promise.race([
      page.evaluate(trial.prepare, trial.input),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('preparation-timeout')),
          30000,
        )
      }),
    ])
    failure = 'locator-failed'
    const media = await page
      .locator('audio,video')
      .elementHandle({ timeout: 5000 })
    failure = 'capture-failed'
    return await media.evaluate(isolatedOutput, request)
  } catch {
    // Browser errors can contain media URLs or input. Report only the failed stage.
    return {
      failure,
      advertised: trial.intent?.advertised ?? [],
      requested: trial.intent?.requested ?? {
        route: null,
        file: null,
        original: '',
      },
      effective: { route: null, file: null, track: null },
      decodedBytes: null,
      startMs: 0,
      window: {
        run: request.run,
        role: request.role,
        revision: null,
        pcm: null,
      },
    }
  } finally {
    clearTimeout(timer)
    await browser.close()
  }
}
