import { expect, test } from 'vite-plus/test'
import { connectPhonePage } from './device-page'

const page = (code: string) =>
  connectPhonePage(new Request('https://finder.test/controle?codigo=' + code))

test("the page of a TV's QR offers the app, and shows the code only when asked", async () => {
  const reply = page('ABCDEFGH')
  expect(reply.status).toBe(200)
  const html = await reply.text()
  const [open, hidden] = html.split('<details>')
  expect(open).toContain('href="finder://controle?codigo=ABCDEFGH"')
  expect(open!.replace(/href="[^"]*"/, '')).not.toContain('ABCDEFGH')
  // Closed until its link is pressed, with no script.
  expect(hidden).toMatch(/^<summary>Não consigo abrir o Finder<\/summary>/)
  expect(hidden).toContain('ABCDEFGH')
  expect(hidden).toContain('Ajustes técnicos › Aparelhos')
})

test('an address with another code offers nothing', async () => {
  const reply = page('outra-coisa')
  expect(reply.status).toBe(400)
  expect(await reply.text()).not.toContain('finder://')
})
