// @vitest-environment happy-dom
import { describe, afterEach, beforeAll, expect, it, vi } from 'vite-plus/test'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Button } from './button'
import { buttonClass } from './button-class'
import { EmptyState } from './notice'
import { Select, TextField } from './field'
import {
  FilmHeader,
  FilmHeaderSkeleton,
  FilmRow,
  EvidenceText,
} from './film-header'
import { cardLabel } from '@filmes/finder/title-card'
import { Poster } from './poster'
import { FinderCard } from './finder-card'
import { FinderCardSkeleton } from './finder-card-skeleton'
import { formatNota } from './nota'
import { preloadSheet, Sheet } from './sheet'
import { scrollSheetTo } from './sheet-behaviour'
import { Specimen, ThemeFrame } from './theme-frame'
import { TabBar } from './tab-bar'
import { dark, light } from './theme-decorators'
import { Toast, ToastRegion } from './toast'

describe('pieces', () => {
  // The design system's smaller pieces (#986), each by what it shows and
  // says: the tabs, the rows, the header, the fields, the toast, the sheet.

  afterEach(cleanup)

  const HREFS = {
    today: '/',
    explore: '/explorar',
    sessions: '/sessoes',
    friends: '/amigos',
    you: '/voce',
  }

  describe('tab navigation', () => {
    it('marks the current tab, and none outside the five', () => {
      render(<TabBar current="friends" hrefs={HREFS} />)
      expect(
        screen
          .getByRole('link', { name: 'Amigos' })
          .getAttribute('aria-current'),
      ).toBe('page')
      expect(
        screen
          .getByRole('link', { name: 'Início' })
          .getAttribute('aria-current'),
      ).toBeNull()
      cleanup()
      render(<TabBar hrefs={HREFS} />)
      expect(document.querySelector('[aria-current]')).toBeNull()
    })

    it('names Você the same with the face of who watches in it', () => {
      const viewers = ['Ana', 'Iara'].map((name) => ({
        person: name.toLowerCase(),
        name,
        avatar: { initial: name[0]!, color: 1 },
      }))
      render(<TabBar hrefs={HREFS} viewers={viewers} />)
      const you = screen.getByRole('link', { name: 'Você' })
      expect(you.getAttribute('href')).toBe('/voce')
      expect(you.textContent).toBe('AIVocê')
      cleanup()
      render(<TabBar hrefs={HREFS} />)
      expect(screen.getByRole('link', { name: 'Você' }).textContent).toBe(
        'Você',
      )
    })

    it('a Casa only links to the available destinations, in the same order', () => {
      render(
        <TabBar
          shared
          current="explore"
          hrefs={{
            you: '/perfis?ajustes=perfil',
            today: '/perfis',
            explore: '/perfis?explorar=todos',
          }}
        />,
      )
      expect(
        screen.getAllByRole('link').map((link) => link.textContent),
      ).toEqual(['Início', 'Explorar', 'Você'])
      expect(
        screen
          .getByRole('link', { name: 'Explorar' })
          .getAttribute('aria-current'),
      ).toBe('page')
    })
  })

  describe('design system pieces', () => {
    it('opens a row as a link, or ends it with an action', () => {
      render(
        <FilmRow
          title="Central do Brasil"
          facts="1998"
          reason="Deu 5 estrelas."
          predicted={8.4}
          href="/f"
        />,
      )
      expect(screen.getByRole('link').textContent).toContain(
        'Nota prevista para você: 4 de 5 estrelas',
      )
      cleanup()
      render(
        <FilmRow
          title="Central do Brasil"
          href="/f"
          end={<Button>Já vi</Button>}
        />,
      )
      expect(screen.getByRole('button', { name: 'Já vi' })).toBeTruthy()
      cleanup()
      render(<FilmRow title="Central do Brasil" end={<Button>Já vi</Button>} />)
      expect(screen.queryByRole('link')).toBeNull()
    })

    it('draws a poster from its image, or the title without one', () => {
      render(<Poster src="/p.jpg" title="Parasita" priority />)
      expect(document.querySelector('img')?.getAttribute('loading')).toBe(
        'eager',
      )
      cleanup()
      render(<Poster title="Parasita" />)
      expect(screen.getByText('Parasita')).toBeTruthy()
      expect(formatNota(8)).toBe('8,0')
    })
  })

  describe('design system pieces, second part', () => {
    it('shows both chosen names in the caption and announces each once', () => {
      const film = { id: 'f', title: 'O Farol', secondTitle: 'Toudai' }
      render(
        <a href="/f" aria-label={cardLabel(film)}>
          <FinderCard film={film} />
        </a>,
      )
      expect(screen.getByText('Toudai')).toBeTruthy()
      expect(screen.getByRole('link').getAttribute('aria-label')).toBe(
        'O Farol, Toudai',
      )
    })

    it('shows a card with its seal, and its skeleton', () => {
      render(
        <FinderCard
          seal="Escolha do app"
          heading="h3"
          film={{
            id: 'f',
            title: 'Corra!',
            year: 2017,
            runtimeMinutes: 104,
            predicted: { value: 8.6, confidence: 0.7 },
            imdbRating: 7.8,
          }}
        />,
      )
      expect(screen.getByRole('heading', { name: 'Corra!' })).toBeTruthy()
      expect(screen.getByText('Escolha do app')).toBeTruthy()
      // The year and one score: the Nota prevista over the IMDb (#2940).
      expect(screen.getByText('2017')).toBeTruthy()
      expect(screen.getByText('4,5')).toBeTruthy()
      expect(screen.queryByText(/IMDb|1h44|70%/)).toBeNull()
      render(<FinderCardSkeleton />)
    })
  })

  describe('film header logos', () => {
    it('keeps the sheet title while its logo loads and when it fails', () => {
      const film = { title: 'A Ilha', facts: '2001', logo: '/island.png' }
      render(<FilmHeader as="h2" film={film} />)
      const heading = screen.getByRole('heading', {
        level: 2,
        name: film.title,
      })
      const image = heading.querySelector('img')!
      expect(image?.hidden).toBe(true)
      fireEvent.error(image)
      expect(heading.textContent).toBe(film.title)
      expect(image.hidden).toBe(true)
    })

    it('shows only readable art and keeps the Portuguese heading across titles', () => {
      const pixels = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0])
      const context = {
        drawImage: () => {},
        getImageData: () => ({ data: pixels }),
      } as unknown as CanvasRenderingContext2D
      const canvas = vi
        .spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockReturnValue(context)
      try {
        const header = (logo: string) => (
          <FilmHeader film={{ title: 'A Ilha', facts: '2001', logo }} />
        )
        const view = render(header('/dark.png'))
        const load = (width: number) => {
          const image = screen.getByRole('heading').querySelector('img')!
          Object.defineProperties(image, {
            naturalWidth: { value: width },
            naturalHeight: { value: 100 },
          })
          fireEvent.load(image)
          return image
        }
        expect(load(300).hidden).toBe(true)
        pixels.fill(255, 0, 3)
        view.rerender(header('/tall.png'))
        expect(load(90).hidden).toBe(true)
        view.rerender(header('/wide.png'))
        expect(load(300).hidden).toBe(false)
        expect(
          screen.getByRole('heading', { name: 'A Ilha' }).textContent,
        ).toBe('A Ilha')
        view.rerender(header('/next.png'))
        expect(screen.getByRole('heading').querySelector('img')?.hidden).toBe(
          true,
        )
      } finally {
        canvas.mockRestore()
      }
    })
  })

  describe('film page header', () => {
    it('heads a film page with both Notas and the original title', () => {
      render(
        <FilmHeader
          badge={<span>14</span>}
          film={{
            title: 'Amélie',
            secondTitle: 'Le Fabuleux Destin',
            facts: '2001',
            imdb: 8.3,
            imdbVotes: '800 mil votos',
            predicted: 7.9,
          }}
        >
          <Button>Assistir</Button>
        </FilmHeader>,
      )
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'Amélie',
      )
      expect(screen.getByText('IMDb · 800 mil votos')).toBeTruthy()
      expect(
        screen.getByText('Nota prevista para você: 4 de 5 estrelas'),
      ).toBeTruthy()
      cleanup()
      render(
        <FilmHeader film={{ title: 'Amélie', facts: '2001', imdb: 8.3 }} />,
      )
      expect(screen.getByText('IMDb')).toBeTruthy()
      render(<FilmHeaderSkeleton />)
    })
  })

  describe('design system pieces, third part', () => {
    it('describes a field by its hint, or by its error', () => {
      render(<TextField label="Nome" hint="Até 100 letras." />)
      const field = screen.getByRole('textbox', { name: 'Nome' })
      const hint = document.getElementById(
        field.getAttribute('aria-describedby') ?? '',
      )
      expect(hint?.textContent).toBe('Até 100 letras.')
      cleanup()
      render(<TextField label="Nome" icon="search" error="Escreva um nome." />)
      expect(screen.getByRole('textbox').getAttribute('aria-invalid')).toBe(
        'true',
      )
      cleanup()
      render(
        <Select
          label="Ordem"
          error="Escolha."
          options={[{ value: 'a', label: 'A' }]}
        />,
      )
      expect(
        screen
          .getByRole('combobox', { name: 'Ordem' })
          .getAttribute('aria-invalid'),
      ).toBe('true')
      cleanup()
      render(<Select label="Ordem" options={[{ value: 'a', label: 'A' }]} />)
      expect(
        screen.getByRole('combobox').getAttribute('aria-describedby'),
      ).toBeNull()
    })

    it('runs the toast’s action and closes it', async () => {
      const onAction = vi.fn<() => void>()
      const onClose = vi.fn<() => void>()
      render(
        <Toast
          message="Feito."
          tone="ok"
          action="Desfazer"
          onAction={onAction}
          onClose={onClose}
        />,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
      await userEvent.click(
        screen.getByRole('button', { name: 'Fechar aviso' }),
      )
      expect(onAction).toHaveBeenCalledOnce()
      expect(onClose).toHaveBeenCalledOnce()
    })
  })

  describe('design system pieces, fourth part', () => {
    it('closes the toast by itself, held while the focus is in it (#1043)', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        const onClose = vi.fn<() => void>()
        render(
          <Toast
            message="Tirei Anos 1990."
            action="Desfazer"
            onClose={onClose}
            closeAfter={6000}
          />,
        )
        fireEvent.focus(screen.getByRole('button', { name: 'Desfazer' }))
        vi.advanceTimersByTime(10_000)
        expect(onClose).not.toHaveBeenCalled()
        fireEvent.blur(screen.getByRole('button', { name: 'Desfazer' }))
        vi.advanceTimersByTime(5999)
        expect(onClose).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(onClose).toHaveBeenCalledOnce()
      } finally {
        vi.useRealTimers()
      }
    })

    it('holds the toast while the focus is parked on its region, and runs once it leaves (#1286)', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        const onClose = vi.fn<() => void>()
        render(
          <ToastRegion focusOnMount>
            <Toast message="Refeito." onClose={onClose} closeAfter={6000} />
          </ToastRegion>,
        )
        const region = screen.getByRole('status')
        expect(document.activeElement).toBe(region)
        vi.advanceTimersByTime(10_000)
        expect(onClose).not.toHaveBeenCalled()
        fireEvent.blur(region)
        vi.advanceTimersByTime(6000)
        expect(onClose).toHaveBeenCalledOnce()
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('design system pieces, fifth part', () => {
    // The open sheet's module, loaded as a press on a page would.
    beforeAll(preloadSheet)

    it('closes a sheet on Esc and on a tap in the dimmed room, not inside', () => {
      const onClose = vi.fn<() => void>()
      render(
        <Sheet open onClose={onClose} title="Ordem">
          Conteúdo
        </Sheet>,
      )
      const dialog = screen.getByRole('dialog', { hidden: true })
      fireEvent(dialog, new Event('cancel', { cancelable: true }))
      expect(onClose).toHaveBeenCalledTimes(1)
      fireEvent.click(screen.getByText('Conteúdo'))
      expect(onClose).toHaveBeenCalledTimes(1)
      fireEvent.click(dialog)
      expect(onClose).toHaveBeenCalledTimes(2)
    })

    it('scrolls only the sheet’s body to a section: the X stays on top (#1590)', () => {
      render(
        <Sheet open onClose={() => {}} title="Filme">
          <section id="alvo">Fatos de cada um</section>
        </Sheet>,
      )
      const dialog = screen.getByRole('dialog', { hidden: true })
      const target = document.getElementById('alvo')!
      const body = target.closest<HTMLElement>('[data-sheet-body]')!
      const top = (y: number) => () => ({ top: y }) as DOMRect
      body.getBoundingClientRect = top(100)
      target.getBoundingClientRect = top(700)
      scrollSheetTo(target)
      // Down by the section's distance, less the body's own padding.
      expect(body.scrollTop).toBe(584)
      expect(dialog.scrollTop).toBe(0)
      expect(
        screen.getByRole('button', { hidden: true, name: 'Fechar' }),
      ).toBeTruthy()
    })

    it('takes the focus into the sheet when it opens (#1060)', () => {
      const sheet = (open: boolean) => (
        <>
          <button type="button">Filtros</button>
          <Sheet open={open} onClose={() => {}} title="Filtros">
            <button type="button">Drama</button>
          </Sheet>
        </>
      )
      const { rerender } = render(sheet(false))
      screen.getByRole('button', { name: 'Filtros' }).focus()
      rerender(sheet(true))
      const dialog = screen.getByRole('dialog', { hidden: true })
      expect(dialog.contains(document.activeElement)).toBe(true)
    })
  })

  describe('design system pieces, sixth part', () => {
    beforeAll(preloadSheet)

    it('gives the focus back to what opened it once it closes (#1342)', () => {
      const sheet = (open: boolean) => (
        <>
          <button type="button">Filtros</button>
          <Sheet open={open} onClose={() => {}} title="Filtros">
            <button type="button">Drama</button>
          </Sheet>
        </>
      )
      const { rerender } = render(sheet(false))
      const opener = screen.getByRole('button', { name: 'Filtros' })
      opener.focus()
      rerender(sheet(true))
      expect(document.activeElement).not.toBe(opener)
      rerender(sheet(false))
      expect(document.activeElement).toBe(opener)
    })

    it('merges a caller’s class over a button’s, and lays out the rest', () => {
      expect(buttonClass({ variant: 'quiet', className: 'px-0' })).toContain(
        'px-0',
      )
      render(
        <EmptyState icon="friends" title="Ninguém ainda">
          Siga alguém.
        </EmptyState>,
      )
      render(<ThemeFrame theme="dark">Sala</ThemeFrame>)
      expect(screen.getByText('Sala').getAttribute('data-theme')).toBe('dark')
      render(
        <>
          {dark(() => 'escuro')}
          {light(() => 'claro')}
        </>,
      )
      render(<Specimen />)
      expect(screen.getByText('Cores')).toBeTruthy()
    })
  })
})

describe('evidence-line', () => {
  // A film's title inside an Evidência line is set apart from the scores
  // around it (#1088): "deu 4 estrelas a 50% (2011)" read "50%" as a score.

  afterEach(cleanup)

  const titles = (text: string) =>
    [
      ...render(<EvidenceText text={text} />).container.querySelectorAll(
        'cite',
      ),
    ].map((cite) => cite.textContent)

  describe('EvidenceText', () => {
    it('sets each film title apart, without its year', () => {
      expect(
        titles('deu 8,5 de 10 a 50% (2011), também com Anjelica Huston'),
      ).toEqual(['50%'])
      expect(
        titles(
          'deu 6 de 10 a O Farol de Areia (2012); das 50 pessoas que deram 8 ou mais a ele, 30% deram 8 ou mais a este',
        ),
      ).toEqual(['O Farol de Areia'])
      expect(
        titles(
          'disse que ama Fronteira, Parte 1 (2008), também com Davi Couto',
        ),
      ).toEqual(['Fronteira, Parte 1'])
      expect(
        titles(
          'dirigido por Helena Prado, como 3 filmes a que deu nota alta: O Farol de Areia (2012), Maré Baixa (2015) e Cidade de Vidro (2018)',
        ),
      ).toEqual(['O Farol de Areia', 'Maré Baixa', 'Cidade de Vidro'])
    })

    it('sets the first of a long list apart too (#1348)', () => {
      expect(
        titles(
          'do gênero drama, como 12 filmes a que deu nota alta, entre eles Fronteira (2008), Maré Baixa (2015) e Cais (2010)',
        ),
      ).toEqual(['Fronteira', 'Maré Baixa', 'Cais'])
    })

    it('says the Nota in stars and keeps the rest, and a line with no film as it is', () => {
      const { container } = render(
        <EvidenceText text="deu 8 de 10 a 50% (2011), também com Anjelica Huston" />,
      )
      expect(container.textContent).toBe(
        'deu 4 estrelas a 50% (2011), também com Anjelica Huston',
      )
      expect(
        titles(
          '3 pessoas de gosto parecido deram 9,6 de 10 em média a este título',
        ),
      ).toEqual([])
    })
  })
})
