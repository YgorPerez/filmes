// The check every story passes through (`ten-scale.ts`, #2967).
import { afterEach, expect, it } from 'vite-plus/test'
import { notasOutOfTen } from './ten-scale'

afterEach(() => document.body.replaceChildren())

const said = (html: string) => {
  document.body.innerHTML = html
  return notasOutOfTen()
}

it.each([
  '<p>deu 9 de 10 a Cais (2015)</p>',
  '<p>3 pessoas de gosto parecido deram 9,6 de 10 em média</p>',
  '<p>Nota de 1 a 10</p>',
  '<button aria-label="Nota 8"></button>',
  '<p>sua <b>nota 8,3</b></p>',
])('finds a Nota out of 10: %s', (html) => {
  expect(said(html)).toHaveLength(1)
})

it.each([
  '<p>deu 4,5 estrelas a Cais (2015)</p>',
  '<p>Sua nota 4,5 de 5 estrelas</p>',
  '<p>Nota 8,3 no IMDb</p>',
  '<button>Nota 7+</button>',
  '<p>Pergunta 1 de 10</p>',
])('leaves the rest: %s', (html) => {
  expect(said(html)).toEqual([])
})
