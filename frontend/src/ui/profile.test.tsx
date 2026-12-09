// @vitest-environment jsdom
// The Perfil and Meu gosto's switch: what a visitor reads, and the POST.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { DiaryEntryJson } from '@filmes/engine'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { ProfileScreen } from './profile'
import { ProfileSwitch } from './profile-switch'

afterEach(cleanup)

const ENTRY: DiaryEntryJson = {
  id: '2026-11-20-1',
  author: 'ana',
  film: 'tt9000101',
  title: 'O Farol de Areia',
  watched: null,
  rating: 7,
  rewatched: true,
  writeup: 'Um.\n\nDois.',
  spoiler: false,
  visibility: 'public',
  created: '2026-11-20',
  factId: 'diario:x',
}

const PROFILE = {
  handle: 'ana',
  name: 'Ana',
  memberSince: '2026-11-02',
  public: true,
  counts: { diary: 1, lists: 1, followers: 2, following: 3 },
  favorites: [],
}

describe('ProfileScreen', () => {
  it('on her own Perfil, says how others see it and leads to her Diário, Listas and switch', () => {
    render(
      <ProfileScreen
        profile={{
          ...PROFILE,
          counts: { diary: 0, lists: 0, followers: 0, following: 0 },
          favorites: [],
        }}
        diary={{ more: false, entries: [] }}
        own
      />,
    )
    expect(screen.getByText('Assim os outros veem você.')).toBeTruthy()
    const href = (name: RegExp) =>
      screen.getByRole('link', { name }).getAttribute('href')
    expect(href(/^Seu Diário/)).toBe('/diario')
    expect(href(/^Suas Listas/)).toBe('/listas')
    expect(href(/^Perfil público/)).toBe('/meu-gosto?aba=conta#perfil')
  })

  it('on another Perfil, none of her own links', () => {
    render(
      <ProfileScreen profile={PROFILE} diary={{ more: false, entries: [] }} />,
    )
    expect(screen.queryByText('Assim os outros veem você.')).toBeNull()
    expect(screen.queryByRole('link', { name: /^Seu Diário/ })).toBeNull()
  })

  it('reads her numbers, the entry and its paragraphs, with the slots', () => {
    const more = vi.fn<() => void>()
    render(
      <ProfileScreen
        profile={PROFILE}
        diary={{
          more: true,
          entries: [ENTRY],
          counts: { '2026-11-20-1': { hearts: 2, comments: 1 } },
        }}
        follow={<button type="button">Seguir</button>}
        lists={<section aria-label="Listas" />}
        more={{ more, loading: false, failed: false }}
      />,
    )
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      expect.arrayContaining([
        '1 no Diário',
        '1 Lista',
        '2 seguidores',
        '3 seguindo',
      ]),
    )
    expect(screen.getByText('não lembra quando')).toBeTruthy()
    expect(screen.getByLabelText('nota 7 de 10').textContent).toBe('7/10')
    expect(screen.getByText('revisto')).toBeTruthy()
    expect(screen.getByText('Dois.')).toBeTruthy()
    expect(screen.getByText('2 curtidas · 1 comentário')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Seguir' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Listas' })).toBeTruthy()
    expect(
      screen
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      // The Diário and the Listas jump to their sections.
      ['1 no Diário', '#diario'],
      ['1 Lista', '#listas'],
      ['2 seguidores', '/u/ana/seguidores'],
      ['3 seguindo', '/u/ana/seguindo'],
      // Her Estatísticas (#627).
      ['EstatísticasFilmes, horas e a Retrospectiva', '/u/ana/estatisticas'],
      // The title opens the entry's page (#602).
      ['O Farol de Areia', '/u/ana/diario/2026-11-20-1'],
    ])
    // The Diário grows as it scrolls; the button asks by hand (#895).
    fireEvent.click(screen.getByRole('button', { name: 'Mais do Diário' }))
    expect(more).toHaveBeenCalled()
  })
})

describe('ProfileSwitch', () => {
  it('posts the opposite of what it shows', () => {
    const { container, rerender } = render(<ProfileSwitch handle="ana" open />)
    const value = () =>
      container.querySelector<HTMLInputElement>('input[name=publico]')?.value
    expect(value()).toBe('nao')
    rerender(<ProfileSwitch handle="ana" open={false} notice="aberto" />)
    expect(value()).toBe('sim')
    expect(screen.getByRole('status').textContent).toContain('aberto')
  })
})
