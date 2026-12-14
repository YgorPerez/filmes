import { describe, expect, it } from 'vite-plus/test'
import { Route as Household } from '#/routes/_owner/casas/$casa'

describe('the Lista da Casa routes (#502)', () => {
  it('keep the list’s notice in the Casa page’s query', () => {
    const page = Household.options.validateSearch as (s: object) => object
    expect(page({ lista: 'posto' })).toMatchObject({ lista: 'posto' })
    expect(page({ lista: 'filme' })).toMatchObject({ lista: 'filme' })
    expect(page({ lista: '<b>' })).toMatchObject({ lista: undefined })
    // The list has no search of its own any more (#938).
    expect(page({ buscar: 'jardim' })).not.toHaveProperty('buscar')
  })
})
