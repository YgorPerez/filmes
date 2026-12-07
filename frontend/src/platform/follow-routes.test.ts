import { describe, expect, it } from 'vite-plus/test'
import { feedBefore } from '#/content/feed'
import { followNotice } from '#/content/follows'
import { Route as Feed } from '#/routes/_owner/feed'
import { Route as Profile } from '#/routes/u/$handle/index'
import { Route as Following } from '#/routes/u/$handle/seguindo'
import { Route as Followers } from '#/routes/u/$handle/seguidores'

// What the Perfil, its lists and the Feed read from the address (#599).
describe('the search of the follow and Feed pages', () => {
  // An old `?pagina=` or `?antes=` is dropped: each list opens at its
  // first page and grows as it scrolls (#895).
  it('reads the follow notice, and drops the old page and the rest', () => {
    const profile = Profile.options.validateSearch as (s: object) => object
    expect(profile({ pagina: '2', seguir: 'seguindo' })).toEqual({
      seguir: 'seguindo',
    })
    expect(profile({ seguir: 'talvez' })).toEqual({ seguir: undefined })
    for (const route of [Followers, Following])
      expect(route.options.validateSearch).toBeUndefined()
    // The Feed keeps only the people search (#929).
    const feed = Feed.options.validateSearch as (s: object) => object
    expect(feed({ antes: 'x', pessoa: ' ana ' })).toEqual({
      pessoa: expect.any(String),
    })
    expect(feed({ antes: 'x' })).toEqual({})
  })

  it('knows its notices and page tokens', () => {
    expect(followNotice('deixou')).toBe('deixou')
    expect(followNotice(3)).toBeUndefined()
    expect(feedBefore(['a'])).toBeUndefined()
  })
})
