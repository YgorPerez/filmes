import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  connectionBack,
  isOnline,
  receiveConnection,
  whenBack,
} from './connection.ts'

void test('a page that waits for the connection opens when it returns, until she leaves', () => {
  let online = false
  receiveConnection(() => online)
  assert.equal(isOnline(), false)
  let opened = 0
  const leave = whenBack(() => void opened++)
  assert.equal(opened, 0)
  online = true
  connectionBack()
  assert.equal(opened, 1)
  leave()
  connectionBack()
  assert.equal(opened, 1)
})

void test('a connection that returned before the page began to wait opens it at once', () => {
  receiveConnection(() => true)
  let opened = 0
  whenBack(() => void opened++)()
  assert.equal(opened, 1)
})
