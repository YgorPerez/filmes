import { expect, test } from 'vite-plus/test'
import { wantsSimilar } from './similar-titles'

const GOOGLEBOT =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/143.0.0.0 Safari/537.36'
const PHONE =
  'Mozilla/5.0 (Linux; Android 14; CUBOT NOTE 50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'

test('a crawler never asks for the Parecidos, and a visitor does', () => {
  expect(wantsSimilar(false, GOOGLEBOT)).toBe(false)
  expect(wantsSimilar(false, PHONE)).toBe(true)
})
