import { describe, expect, it } from 'vite-plus/test'
import { PARTICIPATION } from './session-names'
import { SESSIONS, spoken } from './session-actions'

{
  // The Link da Sessão's words that change with the Session: the preview in
  // a chat, the invitation, the lead and the Votar button.

  describe('the Link da Sessão copy', () => {
    it('previews who calls and with whom', () => {
      expect(PARTICIPATION.preview('Bruno', ['Bruno', 'Iara', 'Quim'])).toEqual(
        {
          title: 'Bruno chamou você pra escolher o filme',
          description:
            'Escolha o filme com Bruno, Iara e Quim. Sem login: é só tocar no seu nome.',
        },
      )
      expect(PARTICIPATION.preview(null, ['Iara'])).toEqual({
        title: 'Escolha o filme da noite',
        description:
          'Escolha o filme com Iara. Sem login: é só tocar no seu nome.',
      })
      expect(PARTICIPATION.preview(null, []).description).toBe(
        'Escolha o filme com . Sem login: é só tocar no seu nome.',
      )
    })

    it('counts the films and the newcomers', () => {
      expect(PARTICIPATION.lead(1)).toBe('O filme recomendado pra noite.')
      expect(PARTICIPATION.lead(5)).toMatch(/^Os 5 filmes recomendados/u)
      expect(PARTICIPATION.lead(2, 1)).toBe(
        'Os 2 filmes da noite: 1 recomendado e 1 indicado por quem está na Sessão.',
      )
      expect(PARTICIPATION.voteNew(1)).toBe('Votar no que chegou')
      expect(PARTICIPATION.voteNew(2)).toBe('Votar nos 2 que chegaram')
    })

    it('names who sent the link, or says it plainly', () => {
      expect(PARTICIPATION.who('Bruno')).toBe('Bruno')
      expect(PARTICIPATION.who(null)).toBe('quem te mandou o link')
      expect(PARTICIPATION.questionsLead(null)).toMatch(
        /Quem abriu a Sessão decide/u,
      )
      expect(PARTICIPATION.invited(null)).toBe('Escolha o filme da noite · ')
    })
  })
}

{
  // The words the Sessões pages build: how many films, a reading's item as a
  // person says it, the shelf by title, the group on the bar.

  describe('the Sessões copy', () => {
    it('counts films', () => {
      expect(SESSIONS.films(0)).toBe('nenhum filme')
      expect(SESSIONS.films(1)).toBe('1 filme')
      expect(SESSIONS.films(4)).toBe('4 filmes')
    })

    it('says a reading’s item as a person does', () => {
      expect(spoken('Presente: Bruno', 'Bruno')).toBe('você')
      expect(spoken('Presente: Iara', 'Bruno')).toBe('Iara')
      expect(spoken('Clima: leve')).toBe('leve')
    })

    it('says how many more films the shelf has', () => {
      expect(SESSIONS.list.more(2)).toBe(' e mais 2')
    })

    it('names who watched, “Você” first', () => {
      expect(SESSIONS.list.who(true, [])).toBe('Você')
      expect(SESSIONS.list.who(true, ['Iara', 'Teo'])).toBe('Você, Iara e Teo')
      expect(SESSIONS.list.who(false, ['Quim'])).toBe('Quim')
    })

    it('names the rest of a told shelf', () => {
      expect(SESSIONS.session.others(1)).toBe('O outro filme da prateleira')
      expect(SESSIONS.session.others(3)).toBe('Os outros 3 da prateleira')
    })

    it('names the group on the bar, in words up to six', () => {
      expect(SESSIONS.form.together(2)).toBe('Para vocês dois')
      expect(SESSIONS.form.together(9)).toBe('Para vocês 9')
    })
  })
}
