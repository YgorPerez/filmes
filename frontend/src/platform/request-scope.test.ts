import { describe, expect, it } from 'vite-plus/test'
import { requestMemo, withRequestScope } from './request-scope'

describe('requestMemo', () => {
  it('works a key out once per request, and again in the next one', () => {
    let runs = 0
    const owner = () => requestMemo('owner', () => ++runs)
    expect(withRequestScope(() => [owner(), owner(), owner()])).toEqual([
      1, 1, 1,
    ])
    expect(withRequestScope(owner)).toBe(2)
  })

  it('computes every time outside a request', () => {
    let runs = 0
    requestMemo('owner', () => ++runs)
    requestMemo('owner', () => ++runs)
    expect(runs).toBe(2)
  })
})
