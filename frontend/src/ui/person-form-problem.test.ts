// What a Pessoa's form would be refused for, which the page marks before
// the post (#268), and the line under her Notas count (#1098). No DOM: the
// server's own reader (`parseAction`) and the copy.
import { personActionInput } from '#/content/people-inputs'
import { describe, expect, it } from 'vite-plus/test'
import { formProblem, parseAction } from '#/content/person-action'
import { PERSON } from './people-labels'

const formOf = (fields: Record<string, string | undefined>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields))
    if (value !== undefined) data.set(name, value)
  return personActionInput.read(data)
}

describe('formProblem', () => {
  it.each([
    [{ acao: 'declarar' }, { field: 'texto', problem: 'required' }],
    [
      { acao: 'relatar', texto: 'x', alvo: 'abc' },
      { field: 'alvo', problem: 'id' },
    ],
    [
      { acao: 'declarar', texto: 'x', reacao: 'love' },
      { field: 'alvo', problem: 'reaction' },
    ],
    [{ acao: 'visto' }, { field: 'filme', problem: 'required' }],
    [
      { acao: 'visto', filme: 'Q1' },
      { field: 'filme', problem: 'film' },
    ],
    [
      { acao: 'visto', filme: 'tt1', nota: '11/10' },
      { field: 'nota', problem: 'rating' },
    ],
    [{ acao: 'vetar' }, { field: 'alvo', problem: 'target' }],
    [
      { acao: 'vetar', texto: 'x' },
      { field: 'alvo', problem: 'target' },
    ],
    [
      { acao: 'vetar', texto: 'x', alvo: 'x1' },
      { field: 'alvo', problem: 'id' },
    ],
    [
      { acao: 'vetar', texto: 'x', alvo: 'Q1', grupo: 'slow' },
      { field: 'alvo', problem: 'both' },
    ],
    [
      { acao: 'editar', tipo: 'veto', id: 'vetos:1', texto: '' },
      { field: 'alvo', problem: 'target' },
    ],
    [
      { acao: 'editar', tipo: 'seen', id: 'vistos:1', nota: '11/10' },
      { field: 'nota', problem: 'rating' },
    ],
    [
      { acao: 'editar', tipo: 'stated', id: 'declarados:1' },
      { field: 'texto', problem: 'required' },
    ],
    [{ acao: 'responder' }, { field: 'texto', problem: 'required' }],
    [{ acao: 'dar-acesso' }, { field: 'email', problem: 'required' }],
  ])('marks %j', (fields, problem) => {
    expect(formProblem(formOf(fields))).toEqual(problem)
    expect(parseAction(formOf(fields))).toBeNull()
  })

  it.each([
    { acao: 'visto', filme: 'tt1', nota: '10/10' },
    { acao: 'visto', filme: 'tt1', nota: '4,5' },
    { acao: 'vetar', texto: 'x', grupo: 'slow' },
    { acao: 'vetar', texto: 'x', alvo: 'Q1' },
    // The phrase is optional once the target is there (#1275).
    { acao: 'vetar', alvo: 'Q1' },
    { acao: 'declarar', texto: 'x', alvo: 'tt1', reacao: 'love' },
    { acao: 'responder', texto: 'sim', pergunta: 'p' },
    { acao: 'dar-acesso', email: 'a@b.c' },
    { acao: 'nada' },
  ])('passes %j', (fields) => {
    expect(formProblem(formOf(fields))).toBeNull()
  })
})

describe('the Notas count', () => {
  it('says in one line which of her Notas the big number counts (#1098)', () => {
    expect(PERSON.notes.apart(39, 30, null)).toBe(
      '30 notas suas. Outras 9 vieram de conversas e perguntas e não entram na sua escala.',
    )
    expect(PERSON.notes.apart(2, 1, 'Iara')).toBe(
      '1 nota de Iara. Outra veio de conversas e perguntas e não entra na escala.',
    )
  })
})

describe('the Pessoa copy', () => {
  it('writes a Nota on the 1 to 10 scale', () => {
    expect(PERSON.ratingText(4.5)).toBe('nota 9 de 10')
    expect(PERSON.ratingText(3.75)).toBe('nota 7,5 de 10')
  })

  it('names the source by its service, with the stars of one that rates on 5', () => {
    // On her own page, the service alone (#274).
    expect(PERSON.ratingSource(4.5, 'Letterboxd da Iara', 'Iara')).toBe(
      'Letterboxd (4,5★)',
    )
    expect(PERSON.ratingSource(0.5, 'Trakt de Bruno', 'Bruno')).toBe('Trakt')
    expect(PERSON.ratingSource(4.5, 'Letterboxd da Iara')).toBe(
      'Letterboxd da Iara (4,5★)',
    )
    expect(PERSON.ratingSource(4, 'Feedback', 'Iara')).toBe('Feedback')
    expect(PERSON.ratingSource(4, 'notas no site')).toBe('Dar notas')
    expect(PERSON.ratingSource(4, null)).toBeNull()
  })

  it.each([
    ['nota', 'rating', 'A Nota vai de 1 a 10.'],
    ['filme', 'film', /^Falta o filme: busque pelo título/],
    ['nota', 'film', 'O filme é o tt… dele no Catálogo.'],
    ['alvo', 'id', /^Busque pelo nome/],
    ['alvo', 'target', /^Falta o alvo/],
    ['alvo', 'reaction', /^Uma reação precisa de um alvo/],
    ['texto', 'required', 'Falta o texto: o que foi dito.'],
    ['outro', 'required', 'Falta preencher este campo.'],
  ] as const)('says what %s lacks (%s)', (field, problem, text) => {
    expect(PERSON.fieldProblem({ field, problem })).toMatch(text)
  })

  it('labels the genres and the directors she likes apart', () => {
    expect(PERSON.glance.likes(['Drama', 'Crime'], ['Helena Prado'])).toBe(
      'Pelas suas Notas, você gosta dos gêneros Drama e Crime e da direção de Helena Prado.',
    )
    expect(PERSON.glance.likes(['Drama'], [])).toBe(
      'Pelas suas Notas, você gosta do gênero Drama.',
    )
  })

  it('names what she likes and her name in the Sessões', () => {
    expect(PERSON.summary.likes('Quim', ['Drama'], [])).toBe(
      'Pelas Notas, Quim gosta do gênero Drama.',
    )
    expect(
      PERSON.summary.likes('Quim', ['Drama', 'Crime'], ['Rui Tavares']),
    ).toBe(
      'Pelas Notas, Quim gosta dos gêneros Drama e Crime e da direção de Rui Tavares.',
    )
    expect(
      PERSON.summary.likes('Rosa', [], ['Clara Bastos', 'Nina Vale']),
    ).toBe('Pelas Notas, Rosa gosta da direção de Clara Bastos e Nina Vale.')
    expect(PERSON.refine(['Declarados (2)', 'Relatos'])).toBe(
      'Declarados (2) e Relatos',
    )
    expect(PERSON.savedIn.vetos.gravado).toBe('Veto salvo.')
    expect(PERSON.sessions.reaction(null)).toBe('sem reação')
    expect(PERSON.sessions.reaction(0.2)).toBe('não gostou')
    expect(PERSON.ownName('Bruno', [])).toBe('Seu nome nas Sessões: Bruno')
    expect(PERSON.glance.notes(1)).toBe('1 Nota')
    expect(PERSON.glance.notes(1200)).toBe('1.200 Notas')
    expect(PERSON.plainLabel('tag: chuva')).toBe('a tag “chuva”')
  })
})

describe('the Pessoa copy', () => {
  it('counts in the singular and the plural', () => {
    const { glance, summary } = PERSON
    expect(glance.likes([], ['Lia Couto'])).toBe(
      'Pelas suas Notas, você gosta da direção de Lia Couto.',
    )
    expect(glance.likes(['Terror', 'Drama', 'Crime'], [])).toBe(
      'Pelas suas Notas, você gosta dos gêneros Terror, Drama e Crime.',
    )
    expect(glance.steps.queue(1)).toBe('Resolver 1 filme da importação')
    expect(glance.steps.queue(3)).toBe('Resolver 3 filmes da importação')
    expect([summary.notes(1), summary.notes(1200)]).toEqual([
      '1 Nota',
      '1.200 Notas',
    ])
    expect([summary.vetoes(1), summary.vetoes(2)]).toEqual([
      '1 Veto',
      '2 Vetos',
    ])
    expect([summary.questions(1), summary.questions(2)]).toEqual([
      '1 pergunta aberta',
      '2 perguntas abertas',
    ])
    expect([summary.sessions(1), summary.sessions(4)]).toEqual([
      '1 Sessão',
      '4 Sessões',
    ])
  })
})

describe('the Pessoa copy', () => {
  it('counts the Notas and questions in the singular and the plural', () => {
    const { notes, questions } = PERSON
    expect([notes.pending(1), notes.pending(2)]).toEqual([
      '1 filme espera você',
      '2 filmes esperam você',
    ])
    expect([questions.skips(1), questions.skips(3)]).toEqual([
      'pulada 1 vez',
      'pulada 3 vezes',
    ])
    expect(PERSON.removePerson.sessions('Quim', 1)).toMatch(
      /^Quim está em 1 Sessão\./,
    )
    expect(PERSON.removePerson.sessions('Quim', 2)).toMatch(
      /^Quim está em 2 Sessões\./,
    )
  })

  it('says her Satisfação and each reaction in words', () => {
    const { satisfaction, reaction } = PERSON.sessions
    expect(satisfaction('Iara', 0.8, 1)).toBe(
      'Na última Sessão em que disse o que achou, Iara gostou.',
    )
    expect(satisfaction('Iara', 0.6, 3)).toBe(
      'Nas últimas 3 Sessões em que disse o que achou, Iara achou mais ou menos, em média.',
    )
    expect(satisfaction('Iara', 0.2, 2)).toMatch(
      /Iara não gostou muito, em média/,
    )
    expect(reaction(0.9)).toBe('gostou')
    expect(reaction(0.5)).toBe('mais ou menos')
  })
})

describe('the Pessoa copy', () => {
  it('words the Notas section for her and for another Pessoa', () => {
    const { notes, questions, access } = PERSON
    expect(notes.predictionError(1.24, 1200, null)).toBe(
      'Nas 1.200 notas que deu para testar, a previsão errou 1,2 ponto em média.',
    )
    expect(notes.predictionError(2.06, 30, 'Iara')).toBe(
      'Nas 30 notas de Iara que deu para testar, a previsão errou 2,1 pontos em média.',
    )
    expect(notes.empty(true, 'Iara')).toMatch(/você já viu/)
    expect(notes.empty(false, 'Iara')).toMatch(/histórico de Iara/)
    expect(questions.likesText(null)).toBe('curte')
    expect(questions.likesText('terror')).toBe('curte terror')
    expect(questions.dislikesText(null)).toBe('não curte')
    expect(questions.dislikesText('terror')).toBe('não curte terror')
    expect(access.owner(null)).toBe('Tem acesso.')
    expect(access.owner('iara@exemplo.com')).toBe('Entra com iara@exemplo.com.')
  })

  it('names her other names only when she has some', () => {
    expect(PERSON.aliases([])).toBeNull()
    expect(PERSON.aliases(['Quinzinho'])).toBe('também Quinzinho')
  })
})
