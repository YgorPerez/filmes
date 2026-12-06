// @vitest-environment jsdom
// The Notas de conteúdo of a film (#639): what it has, what it has not
// behind a fold, the unclear left out, Does the Dog Die's credit; and the
// section that loads them only when it opens.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { ContentNotesList, ContentNotesSection } from './content-notes'
import type { LoadContentNotes } from './content-notes-loader'
import {
  NOTES_ALL_NO,
  NOTES_NO_DATA,
  NOTES_SOME_YES,
} from './content-notes.fixture'

afterEach(cleanup)

describe('ContentNotesList', () => {
  it('lists what the film has, and what it has not behind a fold', () => {
    render(<ContentNotesList notes={NOTES_SOME_YES} />)

    const has = screen.getByRole('list', { name: 'Contém' })
    expect(has.textContent).toContain('um cachorro morre')
    expect(has.textContent).toContain('“a dog dies”')
    expect(has.textContent).toContain('12 sim, 2 não')
    expect(screen.getByText('Não tem (1)')).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Não tem' }).textContent).toContain(
      'sustos',
    )
    expect(screen.queryByText(/abuso sexual/)).toBeNull()
    expect(screen.getByText('Powered by DoesTheDogDie.com')).toBeTruthy()
  })

  it('has no Contém list when every clear theme is a no', () => {
    render(<ContentNotesList notes={NOTES_ALL_NO} />)

    expect(screen.queryByRole('list', { name: 'Contém' })).toBeNull()
    expect(screen.getByText('Não tem (2)')).toBeTruthy()
  })

  it('shows nothing at all when every theme is unclear', () => {
    const { container } = render(<ContentNotesList notes={NOTES_NO_DATA} />)

    expect(container.textContent).toBe('')
  })
})

describe('ContentNotesSection', () => {
  it('loads once, when it first opens', async () => {
    const load = vi.fn<LoadContentNotes>(() => Promise.resolve(NOTES_SOME_YES))
    const { container } = render(
      <ContentNotesSection film="tt9000104" load={load} />,
    )
    expect(load).not.toHaveBeenCalled()

    const details = container.querySelector('details')!
    details.open = true
    fireEvent(details, new Event('toggle'))
    await screen.findByRole('list', { name: 'Contém' })
    details.open = false
    fireEvent(details, new Event('toggle'))
    details.open = true
    fireEvent(details, new Event('toggle'))

    expect(load).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledWith('tt9000104')
  })

  it('says when Does the Dog Die has nothing, or the load failed', async () => {
    const open = (load: LoadContentNotes) => {
      cleanup()
      const { container } = render(
        <ContentNotesSection film="tt9000102" load={load} />,
      )
      const details = container.querySelector('details')!
      details.open = true
      fireEvent(details, new Event('toggle'))
    }

    open(() => Promise.resolve(NOTES_NO_DATA))
    expect(
      await screen.findByText('O Does the Dog Die não conhece este filme.'),
    ).toBeTruthy()
    open(() => Promise.resolve(null))
    expect(
      await screen.findByText('Não deu para carregar as notas de conteúdo.'),
    ).toBeTruthy()
    open(() => Promise.reject(new Error('down')))
    expect(
      await screen.findByText('Não deu para carregar as notas de conteúdo.'),
    ).toBeTruthy()
  })
})
