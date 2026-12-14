// @vitest-environment happy-dom
// Nova Sessão as the server sends it, before the JavaScript (#235): the
// search is a button that posts the form, "Usar" a link to the page with
// the film, and "Parecido com" a field of ids. The browser side of it,
// with the JavaScript off, is `e2e/catalog-search.e2e.ts`.
import { render, fireEvent } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vite-plus/test'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { DJ_PANEL } from './dj-panel.copy'
import { POPULARITY } from './dj-panel.fixture'
import { GALLERY_OPTIONS } from './gallery.fixture'
import { POPULAR_TAGS } from './tag-picker.fixture'
import { NewSession } from './new-session'
import { SESSIONS } from './sessions.copy'
import {
  MOOD_SEAT,
  ONLY_THESE_MOODS,
  parseSessionRequest,
} from '#/content/session-request'

const OPTIONS = {
  people: [{ person: 'bruno', name: 'Bruno', owner: true }],
  moods: [],
  noMoods: [],
  presets: [],
  today: null,
  sliders: [POPULARITY],
  popularTags: POPULAR_TAGS,
}

const SEARCH = {
  query: 'mare',
  found: {
    query: 'mare',
    films: [
      {
        id: 'tt9000102',
        title: 'Maré Baixa',
        year: 2015,
        votes: 32000,
        rating: null,
        directors: ['Helena Prado'],
        brTitle: null,
        originalTitle: null,
        exact: false,
      },
    ],
    people: [],
    genres: [],
    shows: [],
    series: [],
  },
}

const page = (html: string) =>
  new DOMParser().parseFromString(html, 'text/html')

it('posts the search and links each “Usar”, before the JavaScript', () => {
  const doc = page(
    renderToString(
      <NewSession
        options={OPTIONS}
        search={SEARCH}
        similar="tt9000101"
        note="6f1c2a90-0000-4000-8000-000000000001"
      />,
    ),
  )
  const search = doc.querySelector<HTMLButtonElement>(
    'button[name="buscar-catalogo"]',
  )
  expect(search?.textContent).toBe(CATALOG_SEARCH.submit)
  expect(
    doc
      .querySelector(
        `a[aria-label="${CATALOG_SEARCH.pickLabel('Maré Baixa (2015)')}"]`,
      )
      ?.getAttribute('href'),
  ).toBe(
    '/sessoes/nova?parecido=tt9000101%2Ctt9000102&buscar=mare&nota=6f1c2a90-0000-4000-8000-000000000001',
  )
  const similar = doc.querySelector<HTMLInputElement>(
    'input[type="text"][name="parecido"]',
  )
  expect(similar?.value).toBe('tt9000101')
  expect(doc.body.textContent).toContain(SESSIONS.form.similarHint)
})

it('“Usar” of a Sessão of séries, with no film yet nor note, keeps the kind', () => {
  const doc = page(
    renderToString(
      <NewSession options={OPTIONS} search={SEARCH} kind="show" />,
    ),
  )
  expect(
    doc
      .querySelector(
        `a[aria-label="${CATALOG_SEARCH.pickLabel('Maré Baixa (2015)')}"]`,
      )
      ?.getAttribute('href'),
  ).toBe('/sessoes/nova?parecido=tt9000102&buscar=mare&tipo=serie')
})

it('posts the Painel’s sliders, in the page, before the JavaScript', () => {
  const doc = page(renderToString(<NewSession options={OPTIONS} />))
  const range = doc.querySelector<HTMLInputElement>(
    'input[type="range"][name="painel-popularity"]',
  )
  expect(range?.value).toBe('3')
  // No sheet: the Painel is a step of its own (#1531), without Novo ↔
  // Clássico.
  expect(doc.querySelector('dialog')).toBeNull()
  expect(doc.getElementById('ajustar')).toBeNull()
  expect(doc.getElementById('passo-painel')?.contains(range)).toBe(true)
  expect(doc.body.textContent).not.toContain(DJ_PANEL.done)
})

it('has the list filters as three-way seats, a person asked among them, before the JavaScript (#1157, #1294)', () => {
  const doc = page(
    renderToString(
      <NewSession
        options={{
          ...OPTIONS,
          lists: { ...GALLERY_OPTIONS, moods: ['leve', 'tenso'] },
        }}
        withPeople="Q9000001"
      />,
    ),
  )
  // Each group in its step (#1531).
  const seat = (name: string) =>
    [
      ...(doc.querySelectorAll<HTMLInputElement>(
        `input[type="radio"][name="${name}"]`,
      ) ?? []),
    ].map((way) => [way.value, way.checked])
  // A value never touched has no way on: it sends nothing.
  expect(
    doc
      .getElementById('passo-genero')
      ?.querySelector('input[name="genero~Drama"]'),
  ).toBeTruthy()
  expect(
    doc
      .getElementById('passo-parecido')
      ?.querySelector('input[name="com~Q9000001"]'),
  ).toBeTruthy()
  expect(seat('genero~Drama')).toEqual([
    ['', false],
    ['so', false],
    ['sem', false],
  ])
  // Who the link asked for is a seat too, on "só".
  expect(seat('com~Q9000001')).toContainEqual(['so', true])
  // The seats post the filters: no hidden field repeats them.
  expect(doc.querySelector('input[type="hidden"][name="com"]')).toBeNull()
})

it('offers the popular tags as checkboxes before the JavaScript (#588)', () => {
  const doc = page(renderToString(<NewSession options={OPTIONS} />))
  const boxes = [
    ...doc.querySelectorAll<HTMLInputElement>(
      'input[type="checkbox"][name="tags"]',
    ),
  ]
  expect(boxes.map((box) => box.value)).toEqual(
    POPULAR_TAGS.map((tag) => tag.name),
  )
  expect(doc.querySelector('input[type="search"][name="tags"]')).toBeNull()
})

const TODAY = {
  id: '2026-11-20-bruno-iara',
  openedAt: '2026-11-20T23:05:00.000Z',
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
  ],
}
const WITH_IARA = {
  ...OPTIONS,
  people: [...OPTIONS.people, { person: 'iara', name: 'Iara', owner: false }],
  today: TODAY,
}
const submits = (html: string) =>
  [...page(html).querySelectorAll('button[type="submit"]')].map(
    (b) => b.textContent,
  )

it('with an open Session of today and a Presente of it checked, offers Continuar nela beside Recomendar and no empty "Abrir outra" (#933, #1117)', () => {
  const html = renderToString(
    <NewSession options={WITH_IARA} attendees={['bruno', 'iara']} />,
  )
  expect(submits(html)).toContain(SESSIONS.form.continueToday)
  expect(submits(html)).toContain(SESSIONS.form.submit)
  expect(page(html).body.textContent).not.toContain(SESSIONS.form.another)
})

it("offers no Continuar nela when the Presentes share only the Dono with today's Session, nor with nobody else checked (#1117)", () => {
  const alone = renderToString(<NewSession options={WITH_IARA} />)
  expect(submits(alone)).not.toContain(SESSIONS.form.continueToday)
  expect(submits(alone)).toContain(SESSIONS.form.submit)
  const other = renderToString(
    <NewSession
      options={{
        ...WITH_IARA,
        people: [
          ...WITH_IARA.people,
          { person: 'teo', name: 'Teo', owner: false },
        ],
      }}
      attendees={['bruno', 'teo']}
    />,
  )
  expect(submits(other)).not.toContain(SESSIONS.form.continueToday)
})

it('has the Climas as three-way seats and “Só esses climas” as a box, before the JavaScript (#1580)', () => {
  const doc = page(
    renderToString(
      <NewSession
        options={{ ...OPTIONS, moods: ['leve', 'pra rir', 'tenso'] }}
        draft={{
          fields: {
            attendees: ['bruno'],
            moods: ['leve'],
            onlyMoods: ['pra rir'],
            noMoods: ['tenso'],
          },
          reading: null,
        }}
      />,
    ),
  )
  const step = doc.getElementById('passo-clima') as HTMLElement
  const on = (mood: string) =>
    step.querySelector<HTMLInputElement>(
      `input[name="${MOOD_SEAT}${mood}"]:checked`,
    )?.value
  expect([on('leve'), on('pra rir'), on('tenso')]).toEqual(['so', 'so', 'sem'])
  const only = step.querySelector<HTMLInputElement>(
    `input[name="${ONLY_THESE_MOODS}"]`,
  )
  expect(only?.checked).toBe(true)
  const live = render(
    <NewSession
      options={{ ...OPTIONS, moods: ['leve', 'pra rir', 'tenso'] }}
      draft={{
        fields: {
          attendees: ['bruno'],
          moods: ['leve'],
          onlyMoods: ['pra rir'],
          noMoods: ['tenso'],
        },
        reading: null,
      }}
    />,
  )
  try {
    const form = live.container.querySelector('form')!
    const request = () => parseSessionRequest(new FormData(form))
    expect(request()).toMatchObject({
      ok: {
        moods: ['leve', 'pra rir'],
        onlyMoods: ['pra rir'],
        noMoods: ['tenso'],
      },
    })
    fireEvent.click(
      live.getByRole('switch', { name: 'Só esses climas', hidden: true }),
    )
    expect(request()).toMatchObject({
      ok: { moods: ['leve', 'pra rir'], noMoods: ['tenso'] },
    })
    expect(request()).not.toHaveProperty('ok.onlyMoods')
  } finally {
    live.unmount()
  }
})
