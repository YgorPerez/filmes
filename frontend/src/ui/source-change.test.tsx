// @vitest-environment happy-dom
// What the player says when it changes source by itself (#3721).
import { usePlayer } from '@filmes/finder/web-player'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { film } from './film-props.fixture'

const FILES = [1, 2, 3, 4].map((next) => ({
  next,
  fileId: String(next).repeat(64),
  audio: ['pt-BR'],
}))
/** The files the debrid refuses, before any opens. */
let refused: Set<string>

beforeEach(() => {
  localStorage.clear()
  refused = new Set()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const { failedFiles, expectedFile } = JSON.parse(init!.body as string) as {
      failedFiles: string[]
      expectedFile?: string
    }
    const left = FILES.filter(
      (f) =>
        !failedFiles.includes(f.fileId) &&
        (!expectedFile || f.fileId === expectedFile),
    )
    const opened = left.find((f) => !refused.has(f.fileId))
    if (!opened) return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...opened,
      url: 'https://link.example/' + opened.next,
      sources: FILES.map((f) => f.next),
      sourceDetails: FILES,
      skipped: left.indexOf(opened),
      rejectedFiles: left.slice(0, left.indexOf(opened)).map((f) => f.fileId),
    })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function playing() {
  const { result } = renderHook(() => usePlayer(film, () => {}))
  await act(() => result.current.play(0))
  return {
    source: () => result.current.source!,
    shows: () => act(async () => result.current.recovered()),
    fails: () =>
      act(() => result.current.play(result.current.source!.next, true)),
  }
}

it('leaves out the files refused before anything opened', async () => {
  refused = new Set([FILES[0]!.fileId, FILES[1]!.fileId])
  const { source, fails } = await playing()
  expect(source()).toMatchObject({ next: 3 })
  expect(source().note).toBeUndefined()
  expect(source().previous).toBeUndefined()
  await fails()
  expect(source()).toMatchObject({
    next: 4,
    previous: 'unopened',
    note: 'Trocamos de fonte: a anterior não abriu',
  })
})

it('does not count the files refused while it looks for the next one', async () => {
  const { source, fails } = await playing()
  refused = new Set([FILES[1]!.fileId, FILES[2]!.fileId])
  await fails()
  expect(source()).toMatchObject({
    next: 4,
    note: 'Trocamos de fonte: a anterior não abriu',
  })
})

it('says that a source that played stopped loading, and counts from there', async () => {
  const { source, shows, fails } = await playing()
  await fails()
  await fails()
  expect(source().note).toBe('Trocamos de fonte: 2 fontes não abriram')
  await shows()
  await fails()
  expect(source()).toMatchObject({
    next: 4,
    previous: 'stopped',
    note: 'Trocamos de fonte: a anterior parou de carregar',
  })
})

it('says both when the one after it does not open', async () => {
  const { source, shows, fails } = await playing()
  await shows()
  await fails()
  await fails()
  expect(source().note).toBe(
    'Trocamos de fonte: a anterior parou de carregar e outra não abriu',
  )
})
