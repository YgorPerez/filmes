import { chromium } from 'playwright'
import { isolatedOutput, type Request } from '../../scripts/playback-output.ts'

export type LabTrial = {
  seconds: number
  prepare(input: string): Promise<void>
  input: string
}

// The trusted lab sets up playback. Only this harness obtains a handle and
// collects output. Never consume a handle or capture returned by setup.
export async function chromiumOutput(trial: LabTrial, request: Request) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env['LAB_HEADLESS'],
    args: [
      '--mute-audio',
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  try {
    const page = await browser.newPage({
      serviceWorkers: 'block',
      offline: true,
    })
    await page.route('**/*', (route) => route.abort())
    await page.evaluate(trial.prepare, trial.input)
    const media = await page
      .locator('audio,video')
      .elementHandle({ timeout: 5000 })
    return await media.evaluate(isolatedOutput, request)
  } finally {
    await browser.close()
  }
}
