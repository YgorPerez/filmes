import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enterSource } from './household-enter-source.ts'

// What the phone asks for Entrar na Casa (#3206): always of her Casa and in
// her name, which the native side checks against the profile in use.

function phone(answers: Record<string, object>) {
  const asked: object[] = []
  const request = (action: string, body: Record<string, unknown>) => {
    asked.push({ action, ...body })
    return Promise.resolve(
      answers[typeof body.acao === 'string' ? body.acao : action],
    )
  }
  return { asked, source: enterSource(request, 'casa-moreira', 'ana') }
}
const said = (acao: string) => ({
  action: 'conta',
  op: 'casa',
  acao,
  casa: 'casa-moreira',
  person: 'ana',
})

void test('each secret is asked for apart, as her in her Casa', async () => {
  const link = { url: 'https://x/entrar-na-casa#k', until: '27 nov', qr: 'd' }
  const { asked, source } = phone({
    estado: { access: null },
    senha: { password: 'a senha' },
    compartilhar: link,
    cancelar: {},
    copiar: {},
  })
  assert.equal(await source.access(), null)
  assert.deepEqual(await source.password(), { password: 'a senha' })
  assert.deepEqual(await source.share(), link)
  await source.cancel()
  await source.copy('a senha')
  assert.deepEqual(asked, [
    said('estado'),
    said('senha'),
    said('compartilhar'),
    said('cancelar'),
    { action: 'copiar', text: 'a senha' },
  ])
})

void test('a refusal gives nothing, and does not say why', async () => {
  const no = { refused: 403 }
  const { source } = phone({ estado: no, senha: no, compartilhar: no })
  for (const ask of [source.access, source.password, source.share])
    await assert.rejects(ask, /refused/)
})
