import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { finderClient } from './client.ts'

await test('a paired viewer opens their first populated shelf with their playback preferences', async () => {
  const film = { id: 'tt9000102', title: 'Sal e Ferrugem' }
  const profile = {
    person: 'bruno',
    name: 'Bruno',
    playbackProfile: {
      preferredAudioLanguage: 'pt-BR',
      fallbackAudioLanguage: 'en',
      subtitleLanguage: 'pt-BR',
      subtitlesOnlyWhenAudioDiffers: true,
      subtitleSize: 'small',
      subtitleStyle: 'yellow',
    },
  }
  const client = finderClient(async (path, body) => {
    if (path === 'perfis') return { profiles: [profile] }
    if (path === 'prateleiras' && body?.person === 'bruno')
      return {
        shelves: [
          { title: 'Vazia', films: [] },
          { title: 'Para você', films: [film] },
        ],
      }
    throw new Error('Unexpected device request')
  })
  const [viewer] = await client.profiles()
  assert.deepEqual(viewer, profile)
  assert.deepEqual(await client.shelf(viewer.person), {
    title: 'Para você',
    films: [film],
  })
})
