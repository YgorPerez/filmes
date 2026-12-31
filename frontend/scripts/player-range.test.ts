import { expect, test } from 'vite-plus/test'
import { byteRange } from './player-range.ts'

test('returns inclusive fixture offsets and clamps the requested end', () => {
  expect(byteRange(10, undefined)).toEqual({ status: 200, start: 0, end: 9 })
  expect(byteRange(10, 'bytes=3-')).toEqual({ status: 206, start: 3, end: 9 })
  expect(byteRange(10, 'bytes=0-20')).toEqual({ status: 206, start: 0, end: 9 })
  expect(byteRange(3000000, 'bytes=0-2097151')).toEqual({
    status: 206,
    start: 0,
    end: 2097151,
  })
  expect(byteRange(10, 'bytes=10-')).toBeNull()
  expect(byteRange(10, 'bytes=5-4')).toBeNull()
})
