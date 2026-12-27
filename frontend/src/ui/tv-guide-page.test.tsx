// @vitest-environment happy-dom
// Finder na sua TV (#4021): what a signed-out person reads for each TV, and
// the places on the site that lead there.
import { cleanup, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it } from 'vite-plus/test'
import { HouseholdScreen } from './household'
import { CONFIGURED_HOUSEHOLD } from './screens/household-samples.fixture'
import { onScreen, STORY_OWNER } from './screens/screen.fixture'
import { TvGuidePage } from './tv-guide-page'

afterEach(cleanup)

async function show(path: string, page: ReactNode) {
  const { loaders, decorators } = onScreen(path, 'none')
  const loaded = await loaders[0]!()
  render(decorators[0]!(() => page, { loaded }))
}
const guide = (address?: string) =>
  show('/na-tv', <TvGuidePage owner={null} address={address} />)
const linkTo = (name: RegExp) =>
  screen.getByRole('link', { name }).getAttribute('href')

it('asks which TV she has, also when the address names none it knows', async () => {
  await guide('geladeira')
  expect(linkTo(/^Fire TV/)).toBe('/na-tv?tv=fire-tv')
  expect(linkTo(/^Samsung ou LG/)).toBe('/na-tv?tv=samsung-lg')
  expect(linkTo(/^Outra TV/)).toBe('/na-tv?tv=outra')
})

it('a Fire TV asks for its system before any step', async () => {
  await guide('fire-tv')
  expect(screen.queryByText(/Downloader/)).toBeNull()
  expect(linkTo(/^Aparece “Fire OS”/)).toBe('/na-tv?tv=fire-os')
  expect(linkTo(/^Aparece só “OS”/)).toBe('/na-tv?tv=vega-os')
})

it('Fire OS shows its steps, then the TV page for a failed install', async () => {
  await guide('fire-os')
  const steps = screen.getByRole('region', { name: 'Passo a passo' })
  expect(within(steps).getAllByRole('listitem')).toHaveLength(6)
  expect(within(steps).getByText('finder.temestudo.cloud/apk')).toBeDefined()
  const failed = screen.getByRole('region', { name: 'Não conseguiu instalar?' })
  expect(within(failed).getByText('finder.temestudo.cloud/tv')).toBeDefined()
})

it('another TV shows which sticks to buy and which to avoid', async () => {
  await guide('outra')
  expect(screen.queryByRole('region', { name: 'Passo a passo' })).toBeNull()
  expect(screen.getByRole('heading', { name: 'Funcionam' })).toBeDefined()
  expect(
    screen.getByRole('heading', { name: 'Não aceitam o aplicativo' }),
  ).toBeDefined()
})

it('the TV page path leads a Dono to where her Casa asks for the Chave do Finder (#4022)', async () => {
  const casa = { household: 'casa-do-bruno', name: 'Casa do Bruno' }
  const asks = /^Pedir a Chave do Finder para Casa do Bruno/
  for (const address of ['vega-os', 'samsung-lg', 'fire-os', 'android-tv']) {
    await show(
      '/na-tv',
      <TvGuidePage owner={STORY_OWNER} address={address} mayAsk={[casa]} />,
    )
    expect(linkTo(asks)).toBe('/casas/casa-do-bruno?ajustes=debrid')
    cleanup()
  }
  for (const address of ['chromecast', 'outra']) {
    await show(
      '/na-tv',
      <TvGuidePage owner={STORY_OWNER} address={address} mayAsk={[casa]} />,
    )
    expect(screen.queryByRole('link', { name: asks })).toBeNull()
    cleanup()
  }
  await guide('vega-os')
  expect(screen.queryByText(/chave de debrid/)).toBeNull()
})

it('a kind nobody watched a title whole on is "em teste" (#4028)', async () => {
  const shown = async (address: string, proven?: ['vega-os']) => {
    await show(
      '/na-tv',
      <TvGuidePage owner={null} address={address} proven={proven} />,
    )
    const said = screen.queryByText('Em teste') !== null
    expect(screen.queryByText(/quer dizer que ninguém assistiu/) !== null).toBe(
      said,
    )
    cleanup()
    return said
  }
  // With nothing read, all that have a path are.
  expect(await shown('vega-os')).toBe(true)
  expect(await shown('outra')).toBe(false)
  expect(await shown('vega-os', ['vega-os'])).toBe(false)
  expect(await shown('samsung-lg', ['vega-os'])).toBe(true)
})

it('a Casa with no device leads to the guide', async () => {
  await show(
    '/casas/casa-do-bruno',
    <HouseholdScreen
      household={{ ...CONFIGURED_HOUSEHOLD, tvs: [] }}
      self="bruno"
      technical="tecnicos"
    />,
  )
  expect(linkTo(/^Como colocar o Finder na TV$/)).toBe('/na-tv')
})
