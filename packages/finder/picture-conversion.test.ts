import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

const DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/150.0.0.0'
const DEVICE = ['VideoEncoder', 'navigator'] as const

let loads = 0
/** The module as a page just loaded has it, on this device. */
async function page(
  t: TestContext,
  userAgent: string,
  hardwareConcurrency: number,
) {
  const kept = DEVICE.map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  )
  t.after(() => {
    for (const [name, was] of kept)
      if (was) Object.defineProperty(globalThis, name, was)
      else Reflect.deleteProperty(globalThis, name)
  })
  const device = {
    VideoEncoder: class {},
    navigator: { userAgent, hardwareConcurrency },
  }
  for (const name of DEVICE)
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: device[name],
    })
  return (await import(
    `./picture-conversion.ts?page=${++loads}`
  )) as typeof import('./picture-conversion.ts')
}

void test('a computer with the threads for it converts HEVC, a phone never', async (t) => {
  const computer = await page(t, DESKTOP, 8)
  assert.deepEqual(computer.convertedPictures(), ['HEVC'])
  const small = await page(t, DESKTOP, 2)
  assert.deepEqual(small.convertedPictures(), [])
  const phone = await page(t, 'Mozilla/5.0 (Linux; Android 16) Mobile', 8)
  assert.deepEqual(phone.convertedPictures(), [])
})

void test('a page that fell behind the film stops offering it until it loads again', async (t) => {
  const slow = await page(t, DESKTOP, 8)
  slow.pictureTooSlow()
  assert.deepEqual(slow.convertedPictures(), [])
  const reloaded = await page(t, DESKTOP, 8)
  assert.deepEqual(reloaded.convertedPictures(), ['HEVC'])
})

void test('a computer that takes 10-bit frames and has WebGL converts HDR too', async (t) => {
  const browser = {
    VideoFrame: class {
      close() {}
    },
    OffscreenCanvas: class {
      getContext = () => ({ getExtension: () => null })
    },
  }
  Object.assign(globalThis, browser)
  t.after(() => {
    for (const name of Object.keys(browser))
      Reflect.deleteProperty(globalThis, name)
  })
  const computer = await page(t, DESKTOP, 8)
  assert.deepEqual(computer.convertedPictures(), ['HEVC', 'HDR'])
})
