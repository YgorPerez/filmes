import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { portraitPhoto, portraitSrcSet } from './portrait.ts'

const PHOTO = 'https://image.tmdb.org/t/p/w185/irene.jpg'
const LARGE = 'https://image.tmdb.org/t/p/h632/irene.jpg'

await test('a portrait asks for the large photo only where the small one would look soft', () => {
  // A TV, and a phone of three pixels a dp.
  assert.equal(portraitPhoto(PHOTO, 218), PHOTO)
  assert.equal(portraitPhoto(PHOTO, 303), LARGE)
})

await test('the browser chooses between the two, and a photo from elsewhere stays as it is', () => {
  assert.equal(portraitSrcSet(PHOTO), `${PHOTO} 185w, ${LARGE} 421w`)
  assert.equal(portraitSrcSet('/rosto.svg'), undefined)
  assert.equal(portraitPhoto('/rosto.svg', 900), '/rosto.svg')
})
