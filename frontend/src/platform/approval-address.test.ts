import { describe, expect, it } from 'vite-plus/test'
import { getRouter } from '../router'
import { loginBack } from '#/content/paths'
import { approvalRequest } from '#/ui/approval-request'
import { approvalRequestRedirect } from './approval-address'

const ORIGIN = 'https://finder.example'
const page = '/casas/casa-do-bruno'

/** The address the router is given for `address`, and what the page reads. */
function opened(address: string) {
  const redirect = approvalRequestRedirect(new Request(ORIGIN + address))
  const url = new URL(redirect?.headers.get('Location') ?? address, ORIGIN)
  // A second redirect would be a loop.
  expect(approvalRequestRedirect(new Request(url))).toBeNull()
  const { parseSearch, stringifySearch } = getRouter().options
  const search = parseSearch!(url.search)
  // The router sends an address it would write otherwise to its own.
  const written = stringifySearch!(search)
  expect(parseSearch!(written)).toEqual(search)
  expect(loginBack(url.pathname + written + '#tvs')).toBeDefined()
  return { redirect, written, url, approval: approvalRequest(search) }
}

describe('the address of an approval (#3039)', () => {
  it.each([
    ['an exponent out of range', '12e4567890123456'],
    ['an exponent in range', '1234567890123e10'],
    ['a zero with an exponent', '0e12345678901234'],
    ['digits past the largest whole number', '9999999999999999'],
    ['digits alone', '1234567890123456'],
    ['a leading zero', '0123456789012345'],
    ['a leading zero with an exponent', '00e1234567890123'],
    ['letters', '3f2a9c0d1e4b5a68'],
  ])('opens a device whose id is %s', (_, device) => {
    const code = 'ADM-0123ABCDEF'
    const { approval, url, written } = opened(
      `${page}?aparelho=${device}&aprovar=${code}`,
    )
    expect(approval).toEqual({ device, code })
    expect(new URLSearchParams(written)).toEqual(url.searchParams)
  })

  it('keeps a Pessoa whose slug reads as a number', () => {
    const { approval } = opened(
      `${page}?aparelho=12e4567890123456&aprovar=EU-0123ABCDEF&perfil=1e400`,
    )
    expect(approval).toEqual({
      device: '12e4567890123456',
      code: 'EU-0123ABCDEF',
      person: '1e400',
    })
  })

  it('stays on the site, out of caches and referrers', () => {
    const { redirect } = opened(
      `${page}?aparelho=12e4567890123456&aprovar=ADM-0123ABCDEF`,
    )
    expect(redirect?.status).toBe(302)
    expect(redirect?.headers.get('Location')).toMatch(
      /^\/casas\/casa-do-bruno\?/,
    )
    expect(redirect?.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(redirect?.headers.get('Cache-Control')).toContain('no-store')
  })

  it.each([
    `${page}?ano=2026`,
    `${page}?aparelho=3f2a9c0d1e4b5a68&aprovar=ADM-0123ABCDEF`,
    '/explorar?aparelho=12e4567890123456&aprovar=ADM-0123ABCDEF',
  ])('leaves %s alone', (address) => {
    expect(approvalRequestRedirect(new Request(ORIGIN + address))).toBeNull()
  })
})
