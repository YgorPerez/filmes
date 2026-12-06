import { describe, expect, it } from 'vite-plus/test'
import { feedBefore } from '#/content/feed'
import { followNotice } from '#/content/follows'
import { Route as Feed } from '#/routes/_owner/feed'
import { Route as Profile } from '#/routes/u/$handle/index'
import { Route as Following } from '#/routes/u/$handle/seguindo'
import { Route as Followers } from '#/routes/u/$handle/seguidores'

// What the Perfil, its lists and the Feed read from the address (#599).
describe('the search of the follow and Feed pages', () => {
  it('reads the page, the follow notice and the Feed page token, and drops the rest', () => {
    const profile = Profile.options.validateSearch as (s: object) => object
    expect(profile({ pagina: '2', seguir: 'seguindo' })).toEqual({
      pagina: 2,
      seguir: 'seguindo',
    })
    expect(profile({ seguir: 'talvez' })).toEqual({
      pagina: undefined,
      seguir: undefined,
    })
    for (const route of [Followers, Following]) {
      const list = route.options.validateSearch as (s: object) => object
      expect(list({ pagina: '3' })).toEqual({ pagina: 3 })
      expect(list({ pagina: 'x' })).toEqual({ pagina: 1 })
      expect(list({})).toEqual({ pagina: undefined })
    }
    const feed = Feed.options.validateSearch as (s: object) => object
    expect(feed({ antes: '2026-11-20 d 1' })).toEqual({
      antes: '2026-11-20 d 1',
    })
    expect(feed({ antes: '' })).toEqual({ antes: undefined })
  })

  it('knows its notices and page tokens', () => {
    expect(followNotice('deixou')).toBe('deixou')
    expect(followNotice(3)).toBeUndefined()
    expect(feedBefore(['a'])).toBeUndefined()
  })
})
