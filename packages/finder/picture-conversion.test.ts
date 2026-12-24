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
  slow.pictureFailed('slow')
  assert.deepEqual(slow.convertedPictures(), [])
  const reloaded = await page(t, DESKTOP, 8)
  assert.deepEqual(reloaded.convertedPictures(), ['HEVC'])
})

/** A browser with WebGL in its workers. */
function withWebgl(t: TestContext) {
  const OffscreenCanvas = class {
    getContext = () => ({ getExtension: () => null })
  }
  Object.assign(globalThis, { OffscreenCanvas })
  t.after(() => Reflect.deleteProperty(globalThis, 'OffscreenCanvas'))
}

void test('a computer with WebGL draws HDR and Dolby Vision too, until it loses the graphics card', async (t) => {
  withWebgl(t)
  const computer = await page(t, DESKTOP, 8)
  assert.deepEqual(computer.convertedPictures(), ['HEVC', 'HDR', 'DV'])
  computer.pictureFailed('connection')
  assert.deepEqual(computer.convertedPictures(), ['HEVC', 'HDR', 'DV'])
  computer.pictureFailed('graphics')
  assert.deepEqual(computer.convertedPictures(), ['HEVC'])
})

void test('ordinary HEVC is converted, HDR10 and HLG are drawn, and nothing else plays', async (t) => {
  const film = {
    codec: 'hevc',
    decoded: false,
    height: 1080,
    rotation: 0,
    hdr: false,
  }
  const hdr = { ...film, hdr: true, transfer: 'pq' }
  const plain = await page(t, DESKTOP, 8)
  assert.deepEqual(plain.pictureWay(film), { way: 'converted' })
  assert.equal(plain.pictureWay(hdr), undefined)
  withWebgl(t)
  const { pictureWay } = await page(t, DESKTOP, 8)
  assert.deepEqual(pictureWay(hdr), { way: 'drawn', transfer: 'pq' })
  assert.deepEqual(pictureWay({ ...hdr, transfer: 'hlg' }), {
    way: 'drawn',
    transfer: 'hlg',
  })
  for (const other of [
    { transfer: 'bt709' },
    { rotation: 90 },
    { height: 2160 },
    { codec: 'av1' },
  ])
    assert.equal(pictureWay({ ...hdr, ...other }), undefined)
})

void test('a page that met a Dolby Vision picture it cannot show stops offering it until it loads again', async (t) => {
  withWebgl(t)
  const computer = await page(t, DESKTOP, 8)
  computer.pictureFailed('dolby-vision')
  assert.deepEqual(computer.convertedPictures(), ['HEVC', 'HDR'])
  const reloaded = await page(t, DESKTOP, 8)
  assert.deepEqual(reloaded.convertedPictures(), ['HEVC', 'HDR', 'DV'])
})

void test('Dolby Vision plays from its base layer, in the light the file names, and never without one', async (t) => {
  withWebgl(t)
  const { pictureWay } = await page(t, DESKTOP, 8)
  const film = {
    codec: 'hevc',
    decoded: false,
    height: 1080,
    rotation: 0,
    hdr: true,
    transfer: 'pq',
    dolbyVision: 'base' as const,
  }
  assert.deepEqual(pictureWay(film), { way: 'drawn', transfer: 'pq' })
  assert.deepEqual(pictureWay({ ...film, transfer: 'hlg' }), {
    way: 'drawn',
    transfer: 'hlg',
  })
  const ordinary = { ...film, hdr: false, transfer: 'bt709' }
  assert.deepEqual(pictureWay(ordinary), { way: 'converted' })
  // The base layer may be in any light when the file names none.
  assert.equal(pictureWay({ ...ordinary, transfer: null }), undefined)
  // Profile 5: some files name PQ, and its colours are still its own.
  const alone = { ...film, dolbyVision: 'metadata' as const }
  assert.equal(pictureWay(alone), undefined)
  assert.equal(pictureWay({ ...alone, hdr: false, transfer: null }), undefined)
})

void test('a picture the browser decodes is left to it, but for Dolby Vision without a base layer', async (t) => {
  const { pictureWay } = await page(t, DESKTOP, 8)
  const film = {
    codec: 'hevc',
    decoded: true,
    height: 2160,
    rotation: 0,
    hdr: true,
    transfer: 'pq',
  }
  assert.deepEqual(pictureWay(film), { way: 'copied' })
  assert.deepEqual(pictureWay({ ...film, dolbyVision: 'base' }), {
    way: 'copied',
  })
  assert.equal(pictureWay({ ...film, dolbyVision: 'metadata' }), undefined)
})
