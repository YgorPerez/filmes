// @vitest-environment happy-dom
// The Pessoas list, and the form that adds a Pessoa: what it posts is what
// the server reads (`parseNewPerson`, the same reader the route uses).
import { personCreateInput } from '#/content/people-inputs'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it } from 'vite-plus/test'
import { parseNewPerson, PERSON_CREATE_REFUSALS } from '#/content/person-action'
import { PEOPLE } from './people-labels'
import { PeopleList } from './people'

afterEach(cleanup)

it('links each Pessoa to her page, the Dono marked', () => {
  const html = renderToStaticMarkup(
    <PeopleList
      people={[
        {
          person: 'bruno',
          name: 'Bruno',
          aliases: ['eu'],
          owner: true,
          ratings: 0,
          vetoes: 0,
        },
        {
          person: 'iara',
          name: 'Iara',
          aliases: [],
          owner: false,
          ratings: 0,
          vetoes: 0,
        },
      ]}
    />,
  )
  expect(html).toContain('href="/pessoas/bruno"')
  expect(html).toContain('href="/pessoas/iara"')
  expect(html).toContain(PEOPLE.aliases(['eu']))
  expect(html.match(new RegExp(`>${PEOPLE.owner}<`, 'g'))).toHaveLength(1)
  expect(html).not.toContain('role="alert"')
  // The Casas live under the Pessoas (#487).
  expect(html).toContain('href="/casas"')
})

it('lists the logged-in Dono first, linking to Meu gosto', () => {
  render(
    <PeopleList
      self="vera"
      people={[
        {
          person: 'bruno',
          name: 'Bruno',
          aliases: [],
          owner: true,
          ratings: 0,
          vetoes: 0,
        },
        {
          person: 'iara',
          name: 'Iara',
          aliases: [],
          owner: false,
          ratings: 0,
          vetoes: 0,
        },
        {
          person: 'vera',
          name: 'Vera',
          aliases: [],
          owner: true,
          ratings: 0,
          vetoes: 0,
        },
      ]}
    />,
  )
  const links = within(
    screen.getByRole('list', { name: PEOPLE.title }),
  ).getAllByRole('link')
  expect(links.map((a) => a.getAttribute('href'))).toEqual([
    '/meu-gosto',
    '/pessoas/bruno',
    '/pessoas/iara',
  ])
  expect(links[0]?.textContent).toContain(PEOPLE.myTaste)
})

it('hides "eu" on her own row, and keeps her other aliases', () => {
  render(
    <PeopleList
      self="bruno"
      people={[
        {
          person: 'bruno',
          name: 'Bruno',
          aliases: ['eu', 'Bru'],
          owner: true,
          ratings: 11,
          vetoes: 0,
        },
      ]}
    />,
  )
  const row = screen.getByRole('link', { name: /Bruno/ })
  expect(row.textContent).toContain(
    [PEOPLE.myTaste, PEOPLE.aliases(['Bru']), PEOPLE.ratings(11)].join(' · '),
  )
  expect(row.textContent).not.toMatch(/\beu\b/)
})

it('says how much the filmes knows of each one', () => {
  render(
    <PeopleList
      people={[
        { ...BRUNO, aliases: [], ratings: 11, vetoes: 1 },
        {
          ...BRUNO,
          person: 'teo',
          name: 'Teo',
          owner: false,
          aliases: [],
          childAge: 9,
        },
        {
          ...BRUNO,
          person: 'iara',
          name: 'Iara',
          owner: false,
          aliases: [],
          ratings: null,
        },
      ]}
      self="bruno"
    />,
  )
  const rows = within(
    screen.getByRole('list', { name: PEOPLE.title }),
  ).getAllByRole('link')
  expect(rows.map((row) => row.textContent)).toEqual([
    `Bruno${PEOPLE.owner}${PEOPLE.myTaste} · 11 Notas · 1 Veto`,
    // A child's row says her age (#1222).
    `Teo${PEOPLE.child(9)} · ${PEOPLE.unknown}`,
    'Iara',
  ])
})

const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  aliases: ['eu'],
  owner: true,
  ratings: 0,
  vetoes: 0,
}

/** The create form, opened, and what it posts as the server reads it. */
async function createForm() {
  const user = userEvent.setup()
  await user.click(screen.getByText(PEOPLE.create.title))
  const form = screen.getByRole('form', { name: PEOPLE.create.title })
  const posted = () => {
    const element = form as HTMLFormElement
    expect(element.method).toBe('post')
    expect(new URL(element.action).pathname).toBe('/pessoas/nova/enviar')
    return parseNewPerson(personCreateInput.read(new FormData(element)))
  }
  return { user, fields: within(form), posted }
}

it('posts a Pessoa with her name and nicknames', async () => {
  render(<PeopleList people={[BRUNO]} />)
  const { user, fields, posted } = await createForm()
  await user.type(fields.getByLabelText(PEOPLE.create.name), 'Luana Reis')
  await user.type(
    fields.getByLabelText(PEOPLE.create.aliases, { exact: false }),
    'Lu, Luana ,',
  )
  // An e-mail typed for someone who is not a Dono is dropped, not sent:
  // the engine would refuse it.
  await user.type(
    fields.getByLabelText(PEOPLE.create.email, { exact: false }),
    'lu@example.org',
  )
  expect(posted()).toEqual({
    name: 'Luana Reis',
    aliases: ['Lu', 'Luana'],
    owner: false,
  })
})

it('posts a Dono with her Google e-mail, and warns an admin about the Test users', async () => {
  render(<PeopleList people={[BRUNO]} admin />)
  const { user, fields, posted } = await createForm()
  await user.type(fields.getByLabelText(PEOPLE.create.name), 'Farias')
  await user.click(fields.getByLabelText(PEOPLE.create.owner))
  await user.type(
    fields.getByLabelText(PEOPLE.create.email, { exact: false }),
    'Farias@Example.org',
  )
  expect(posted()).toEqual({
    name: 'Farias',
    aliases: [],
    owner: true,
    email: 'Farias@Example.org',
  })
  expect(fields.getByText(PEOPLE.create.testUsers)).toBeTruthy()
})

it('posts a child with her birth year, and drops it for a Dono', async () => {
  render(<PeopleList people={[BRUNO]} />)
  const { user, fields, posted } = await createForm()
  await user.type(fields.getByLabelText(PEOPLE.create.name), 'Luna')
  const year = fields.getByLabelText(PEOPLE.create.birthYear, { exact: false })
  await user.type(year, '20')
  expect(posted()).toBe('nascimento')
  await user.type(year, '17')
  expect(posted()).toEqual({
    name: 'Luna',
    aliases: [],
    owner: false,
    birthYear: 2017,
  })
  await user.click(fields.getByLabelText(PEOPLE.create.owner))
  await user.type(
    fields.getByLabelText(PEOPLE.create.email, { exact: false }),
    'luna@example.org',
  )
  expect(posted()).toMatchObject({ owner: true })
  expect(posted()).not.toHaveProperty('birthYear')
})

it('refuses a Dono without an e-mail, and a form without a name', async () => {
  render(<PeopleList people={[BRUNO]} />)
  const { user, fields, posted } = await createForm()
  await user.click(fields.getByLabelText(PEOPLE.create.owner))
  expect(posted()).toBe('nome')
  await user.type(fields.getByLabelText(PEOPLE.create.name), 'Farias')
  expect(posted()).toBe('email')
})

it('says a name another Pessoa has apart from a taken file name', () => {
  render(
    <PeopleList
      people={[BRUNO]}
      create={{ refusal: 'nome-usado', typed: { name: 'Eu' } }}
    />,
  )
  const alert = screen.getByRole('alert').textContent
  expect(alert).toContain(PEOPLE.create.refusals['nome-usado'])
  expect(alert).not.toContain(PEOPLE.create.refusals.existe)
})

it('comes back open with the reason and what the Dono typed', () => {
  render(
    <PeopleList
      people={[BRUNO]}
      create={{
        refusal: 'email-usado',
        typed: {
          name: 'Farias',
          aliases: 'Fa',
          owner: true,
          email: 'bruno@example.org',
        },
      }}
    />,
  )
  const form = screen.getByRole('form', { name: PEOPLE.create.title })
  expect(form.closest('details')?.open).toBe(true)
  const fields = within(form)
  // Under the field it is about, marked (#347).
  const email = fields.getByRole('textbox', {
    name: new RegExp(`^${PEOPLE.create.email}`),
    description: PEOPLE.create.refusals['email-usado'],
  })
  expect(email.getAttribute('aria-invalid')).toBe('true')
  expect(document.activeElement).toBe(email)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(
    (fields.getByLabelText(PEOPLE.create.name) as HTMLInputElement).value,
  ).toBe('Farias')
  expect(
    (
      fields.getByLabelText(PEOPLE.create.aliases, {
        exact: false,
      }) as HTMLInputElement
    ).value,
  ).toBe('Fa')
  expect(
    (fields.getByLabelText(PEOPLE.create.owner) as HTMLInputElement).checked,
  ).toBe(true)
  expect(
    (
      fields.getByLabelText(PEOPLE.create.email, {
        exact: false,
      }) as HTMLInputElement
    ).value,
  ).toBe('bruno@example.org')
})

it('marks the name a taken file name is about (#347)', () => {
  render(
    <PeopleList
      people={[BRUNO]}
      create={{ refusal: 'existe', typed: { name: 'Bruno' } }}
    />,
  )
  const name = screen.getByRole('textbox', {
    name: new RegExp(`^${PEOPLE.create.name}`),
    description: PEOPLE.create.refusals.existe,
  })
  expect(name.getAttribute('aria-invalid')).toBe('true')
})

it('keeps a refusal of no one field over the form', () => {
  render(
    <PeopleList
      people={[BRUNO]}
      create={{ refusal: 'indisponivel', typed: { name: 'Farias' } }}
    />,
  )
  expect(screen.getByRole('alert').textContent).toContain(
    PEOPLE.create.refusals.indisponivel,
  )
})

it('has a sentence for every refusal', () => {
  for (const refusal of PERSON_CREATE_REFUSALS)
    expect(PEOPLE.create.refusals[refusal]).toBeTruthy()
})
