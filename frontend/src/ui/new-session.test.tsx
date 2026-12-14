// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import {
  copy,
  DRAFT,
  goTo,
  night,
  onSheet,
  posted,
  show,
  showDraft,
} from './new-session.fixture'
import { REQUEST_STEPS } from './request-step-events'

afterEach(cleanup)

{
  // The "Nova Sessão" form's bar by Recomendar, a Casa, "Mais alguém?" and
  // today's open Session, apart from `new-session.test.tsx` to keep each file under its
  // time.

  describe('the bar by Recomendar (#272)', () => {
    it('says every Restrição as the Cartaz’s label does (#1103)', async () => {
      showDraft(DRAFT)
      const bar = screen
        .getAllByText(/nada lento/u)
        .find((el) => el.closest('[data-action-bar]')) as HTMLElement
      expect(bar.textContent).toBe(
        'Para Iara · leve · até 2h · parecidos com tt9001904 · nada lento · nada violento · nada triste · com criança de 7 anos · entre 1990 e 1999 · idioma original: pt · sem “aranha” · lista de 3 · pelo gosto de uma Pessoa',
      )
      const user = userEvent.setup({ delay: null })
      await onSheet(user, [
        ['pra rir', 2],
        ['tenso', 2],
      ])
      expect(bar.textContent).toContain(
        'parecidos com tt9001904 · nada pra rir nem tenso · nada lento',
      )
      // "Só filmes que ninguém viu" is the default: the bar says it off
      // (#996). It is the Limites step's first chip (#1505).
      await goTo(user, 'limites')
      await user.click(screen.getByRole('checkbox', { name: copy.unseen }))
      await goTo(user, 'resumo')
      expect(night().join(' · ')).toContain('nada triste · já vistos também')
    })

    it('says só de a Clima (#444)', async () => {
      const { user } = show()
      await onSheet(user, [['tenso', 1]])
      await user.click(
        screen.getByRole('switch', {
          name: REQUEST_STEPS.clima.only,
          hidden: true,
        }),
      )
      await goTo(user, 'resumo')
      const bar = screen
        .getAllByText(/só tenso/u)
        .find((el) => el.closest('[data-action-bar]'))
      expect(bar?.textContent).toContain('só tenso')
    })

    it('says só das listas (#504)', async () => {
      const { user } = show()
      // In the Limites step (#1531).
      await goTo(user, 'limites')
      await user.click(
        screen.getByRole('checkbox', { name: copy.watchlistOnly }),
      )
      await goTo(user, 'resumo')
      expect(night()).toContain('só das listas')
    })
  })

  describe('the bar by Recomendar (#272), the Restrições', () => {
    it('carries unseen: false with "Só filmes que ninguém viu" unchecked, and a second tap turns it back on (#1505)', async () => {
      const { user, form } = show()
      await goTo(user, 'limites')
      const chip = screen.getByRole('checkbox', { name: copy.unseen })
      expect((chip as HTMLInputElement).checked).toBe(true)
      expect(posted(form)).not.toMatchObject({ ok: { unseen: false } })
      await user.click(chip)
      expect(posted(form)).toMatchObject({ ok: { unseen: false } })
      // No "Tanto faz" on the step (#1579): a second tap.
      expect(
        within(
          document.getElementById('passo-limites') as HTMLElement,
        ).queryByRole('button', { name: REQUEST_STEPS.any }),
      ).toBeNull()
      await user.click(chip)
      expect((chip as HTMLInputElement).checked).toBe(true)
      expect(posted(form)).not.toMatchObject({ ok: { unseen: false } })
    })

    it('says the minimum duration, alone and with the maximum (#540)', async () => {
      const { user, form } = show()
      // Under the maximum, in the Tempo step (#1505).
      await goTo(user, 'tempo')
      await user.type(
        screen.getByLabelText(copy.minDuration, { exact: false }),
        '90',
      )
      await goTo(user, 'resumo')
      expect(screen.getByText(`${copy.alone} · pelo menos 1h30`)).toBeTruthy()
      await goTo(user, 'tempo')
      await user.type(
        screen.getByLabelText(copy.duration, { exact: false }),
        '120',
      )
      await goTo(user, 'resumo')
      expect(screen.getByText(`${copy.alone} · de 1h30 a 2h`)).toBeTruthy()
      expect(posted(form)).toMatchObject({
        ok: { minDuration: 90, maxDuration: 120 },
      })
    })
  })

  describe('the bar by Recomendar (#272), the Restrições, second part', () => {
    it('fills the maximum from a chip, with no typing (#1043)', async () => {
      const { user, form } = show()
      await goTo(user, 'tempo')
      const chips = screen.getByRole('group', { name: copy.time })
      await user.click(within(chips).getByRole('button', { name: '2h' }))
      expect(
        (
          screen.getByLabelText(copy.duration, {
            exact: false,
          }) as HTMLInputElement
        ).value,
      ).toBe('2h')
      expect(
        within(chips)
          .getByRole('button', { name: '2h' })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(posted(form)).toMatchObject({ ok: { maxDuration: 120 } })
      await goTo(user, 'resumo')
      expect(screen.getByText(`${copy.alone} · até 2h`)).toBeTruthy()
      await goTo(user, 'tempo')
      // No "Tanto faz" (#1579): a second tap on the chip takes the time out.
      expect(
        within(
          document.getElementById('passo-tempo') as HTMLElement,
        ).queryByRole('button', { name: /tanto faz/iu }),
      ).toBeNull()
      await user.click(within(chips).getByRole('button', { name: '2h' }))
      expect(
        within(chips)
          .getByRole('button', { name: '2h' })
          .getAttribute('aria-pressed'),
      ).toBe('false')
      await goTo(user, 'resumo')
      expect(screen.getByText(copy.alone, { exact: true })).toBeTruthy()
      // The minimum is in the Tempo step, out of Ajustar (#1505).
      const minimum = screen.getByLabelText(copy.minDuration, { exact: false })
      expect(minimum.closest('dialog')).toBeNull()
      expect(minimum.closest('#passo-tempo')).toBeTruthy()
    })
  })

  describe('the bar by Recomendar (#272), the Restrições, third part', () => {
    it('opens the minutes field in place from "outra" (#1157)', async () => {
      const { user, form } = show()
      await goTo(user, 'tempo')
      const chips = screen.getByRole('group', { name: copy.time })
      const field = () =>
        screen.getByLabelText(copy.durationOther, {
          exact: false,
        }) as HTMLInputElement
      expect(field().closest('[hidden]')).toBeTruthy()
      await user.click(
        within(chips).getByRole('button', { name: copy.durationOtherChip }),
      )
      expect(field().closest('[hidden]')).toBeNull()
      expect(document.activeElement).toBe(field())
      await user.type(field(), '1h40')
      expect(posted(form)).toMatchObject({ ok: { maxDuration: 100 } })
      // "outra" says the time as the bar does (#1353).
      expect(
        within(chips)
          .getByRole('button', { name: '1h40' })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      // The field says the time as the chips do (#1424).
      expect(field().value).toBe('1h40')
      await user.clear(field())
      await user.type(field(), '100')
      expect(posted(form)).toMatchObject({ ok: { maxDuration: 100 } })
      // A chip's time closes it again.
      await user.click(within(chips).getByRole('button', { name: '2h' }))
      expect(field().closest('[hidden]')).toBeTruthy()
      expect(posted(form)).toMatchObject({ ok: { maxDuration: 120 } })
    })

    it('comes with the field open for a time no chip says', () => {
      showDraft({
        fields: { attendees: ['bruno'], maxDuration: 110 },
        reading: null,
      })
      expect(
        screen
          .getByRole('button', { name: '1h50', hidden: true })
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(
        screen.getByLabelText(copy.durationOther, { exact: false }),
      ).toHaveProperty('value', '1h50')
    })

    it('says a child with no age, and names an included genre (#1040, #1239)', async () => {
      showDraft({ fields: { attendees: ['bruno'], child: 0 }, reading: null })
      const user = userEvent.setup({ delay: null })
      await onSheet(user, [['Drama', 1]])
      expect(
        screen.getByText(`${copy.alone} · com criança · Drama`),
      ).toBeTruthy()
    })
  })
}
