import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { readNewsPhoto } from './news-photo.ts'

const PHOTO = 'https://media.guim.co.uk/invented-1/500.jpg'

/** Node has none; the phone does. */
class Reader {
  result = ''
  onload = () => {}
  readAsDataURL(picture: Blob) {
    void picture.arrayBuffer().then((bytes) => {
      const words = Buffer.from(bytes).toString('base64')
      this.result = `data:${picture.type};base64,${words}`
      this.onload()
    })
  }
}
Object.assign(globalThis, { FileReader: Reader })

afterEach(() => mock.restoreAll())

const answering = (answer: Response) =>
  mock.method(globalThis, 'fetch', async () => answer)

const never = () => new AbortController().signal

await test('the photo comes into memory, and the phone is told not to store it (#4537)', async () => {
  const asked = answering(
    new Response('a photo', { headers: { 'content-type': 'image/jpeg' } }),
  )
  assert.equal(
    await readNewsPhoto(PHOTO, never()),
    'data:image/jpeg;base64,YSBwaG90bw==',
  )
  const [address, options] = asked.mock.calls[0]!.arguments as unknown as [
    string,
    RequestInit,
  ]
  assert.equal(address, PHOTO)
  assert.equal(new Headers(options.headers).get('cache-control'), 'no-store')
})

await test('a photo that is gone is a failure, not a picture', async () => {
  answering(new Response('gone', { status: 404 }))
  await assert.rejects(readNewsPhoto(PHOTO, never()), /404/)
})
