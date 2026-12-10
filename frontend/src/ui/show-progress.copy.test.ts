// The words of the Séries de TV (#520, #523, #529): an episode the
// Catálogo has no code or season for still gets a sentence.
import { describe, expect, it } from 'vite-plus/test'
import { FEEDBACK } from './feedback.copy'
import { SHOW_PROGRESS } from './show-progress.copy'
import { SHOW_SEASONS } from './show-seasons.copy'

describe('Continuar assistindo', () => {
  it('names the next and the last episode, with a code or without', () => {
    expect(SHOW_PROGRESS.next('T2E5')).toBe('T2E5 a seguir')
    expect(SHOW_PROGRESS.next(null)).toBe('Próximo episódio')
    expect(SHOW_PROGRESS.last('T3E1')).toBe('Terminou em T3E1')
    expect(SHOW_PROGRESS.last(null)).toBe('Terminou')
    expect(SHOW_PROGRESS.seenLabel('Vi', null, 'Vila Serena')).toBe(
      'Vi o próximo episódio de Vila Serena',
    )
  })

  it('groups the sheet by season, an episode with no number by its title', () => {
    expect(SHOW_PROGRESS.season(2)).toBe('Temporada 2')
    expect(SHOW_PROGRESS.season(null)).toBe('Sem temporada')
    expect(SHOW_PROGRESS.option(2, 5, 'O Farol')).toBe('T2E5 · O Farol')
    expect(SHOW_PROGRESS.option(null, 5, 'O Farol')).toBe('E5 · O Farol')
    expect(SHOW_PROGRESS.option(0, null, 'Especial')).toBe('Especial')
  })

  it('counts what a marking marked', () => {
    expect(SHOW_PROGRESS.marked('Vila Serena', 0)).toBe(
      'Vila Serena: esses episódios já estavam marcados.',
    )
    expect(SHOW_PROGRESS.marked('Vila Serena', 1)).toBe(
      'Vila Serena: 1 episódio marcado.',
    )
    expect(SHOW_PROGRESS.marked('Vila Serena', 3)).toBe(
      'Vila Serena: 3 episódios marcados.',
    )
  })
})

describe('the seasons of a show', () => {
  it('says what the IMDb gives of an episode, and where she is', () => {
    expect(SHOW_SEASONS.meta(2015, '29min')).toBe('2015 · 29min')
    expect(SHOW_SEASONS.meta(null, null)).toBe('')
    expect(SHOW_SEASONS.next(null, 'Chegada')).toBe(
      'A seguir: próximo episódio · Chegada',
    )
    expect(SHOW_SEASONS.finished('T3E1')).toBe('Você terminou a série em T3E1.')
    expect(SHOW_SEASONS.finished(null)).toBe('Você terminou a série.')
    expect(SHOW_SEASONS.markLabel(null, 'Vila Serena')).toBe(
      'Marcar até este episódio de Vila Serena',
    )
  })
})

describe('the Contar of a Sessão of séries', () => {
  it('talks to one Presente or to all of them', () => {
    const { show } = FEEDBACK
    expect(show.episode(true)).toBe('Até qual episódio você viu?')
    expect(show.episode(false)).toBe('Até qual episódio vocês viram?')
    expect(show.episodeLead(true)).toMatch(/você ainda não tinha visto/)
    expect(show.episodeLead(false)).toMatch(/nem todos tinham visto/)
    expect(show.episodeOption('T1E2', 'A Maré Volta')).toBe(
      'T1E2 · A Maré Volta',
    )
    expect(show.episodeOption(null, 'Especial')).toBe('Especial')
    expect(show.reactionsLead(true)).not.toMatch(/Para os outros/)
    expect(show.reactionsLead(false)).toMatch(/Para os outros/)
  })
})
