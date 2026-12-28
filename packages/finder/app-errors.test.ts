import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readdirSync } from 'node:fs'
import { bundleName, bundleStack, routeOf, watchErrors } from './app-errors.ts'
import { receiveFailures } from './failure-report.ts'
import { pathRoute } from './routes.ts'

/** An error as Hermes gives it, of an update's bundle. */
function hermesError(message = "Cannot read property 'Ana' of undefined") {
  const error = new TypeError(message)
  error.stack = `TypeError: ${message}
    at Film (address at /data/user/0/app/files/.expo-internal/9f8e.bundle:1:1200)
    at apply (native)
    at render (address at index.android.bundle:1:90)`
  return error
}

function anApp() {
  const said: { failure: unknown; watchers: unknown }[] = []
  const crashes: unknown[] = []
  const calls: unknown[] = []
  const order: string[] = []
  let handler: (error: unknown, fatal?: boolean) => void = () =>
    void order.push('react')
  let rejected: (id: number, error: unknown) => void = () => {}
  receiveFailures({
    leaves: () => Promise.resolve(true),
    send: (failure, watchers) => said.push({ failure, watchers }),
  })
  const look = watchErrors({
    bundle: 'finder-1107.js',
    errors: {
      getGlobalHandler: () => handler,
      setGlobalHandler: (next) => (handler = next),
    },
    hermes: {
      enablePromiseRejectionTracker: ({ onUnhandled }) =>
        void (rejected = onUnhandled),
    },
    call: (_, body) => Promise.resolve(calls.push(JSON.parse(body))),
    crashed: (failure) => {
      order.push('written')
      crashes.push(JSON.parse(failure))
    },
  })
  look({
    route: '/filme/$id',
    film: 'tt9000101',
    watchers: ['ana'],
    guest: false,
  })
  return {
    said,
    crashes,
    calls,
    order,
    look,
    fail: (error: unknown, fatal: boolean) => handler(error, fatal),
    reject: (error: unknown) => rejected(1, error),
  }
}

const FAILURE = {
  operation: 'page',
  code: 'type_error',
  reason: 'empty_value',
  stack: ['finder-1107.js:1:1201', 'finder-1107.js:1:91'],
  route: '/filme/$id',
  film: 'tt9000101',
}

void test('an error that closes the app is written before it does, with where and nothing it says', () => {
  const app = anApp()
  app.fail(hermesError(), true)
  assert.deepEqual(app.crashes, [FAILURE])
  assert.deepEqual(app.order, ['written', 'react'])
  assert.deepEqual(app.said, [])
})

void test('one the app survives leaves now, for who is there', () => {
  const app = anApp()
  app.fail(hermesError(), false)
  app.reject(hermesError())
  const sent = {
    failure: { ...FAILURE, request: undefined },
    watchers: ['ana'],
  }
  assert.deepEqual(app.said, [sent, sent])
})

void test('an answer of the device or of the server is no error of the screens', () => {
  const app = anApp()
  app.reject(
    Object.assign(new Error('Device request failed'), { code: 'offline' }),
  )
  app.reject(Object.assign(new Error('gone'), { name: 'AbortError' }))
  assert.deepEqual(app.said, [])
})

void test('the device hears who is there once per change', () => {
  const app = anApp()
  app.look({ route: '/explorar', watchers: ['ana'], guest: false })
  app.look({ route: '/explorar', watchers: [], guest: true })
  assert.deepEqual(app.calls, [
    { running: 'finder-1107.js', watchers: ['ana'], guest: false },
    { running: 'finder-1107.js', watchers: [], guest: true },
  ])
})

void test('the names of the bundle and of a route', () => {
  assert.equal(bundleName(1107), 'finder-1107.js')
  assert.equal(bundleName(1107, '0b6e'), 'finder-0b6e.js')
  assert.deepEqual(bundleStack(undefined, 'finder-1107.js'), [])
  assert.equal(routeOf(['(abas)', 'filme', '[id]']), '/filme/$id')
  assert.equal(routeOf([]), '/')
})

/** The path of every page of the app, with a value for its parameter, and its
 * route as Expo Router tells it. */
const pagesOf = () =>
  readdirSync(new URL('app', import.meta.url), { recursive: true })
    .map((file) => String(file).replaceAll('\\', '/'))
    .filter((file) => !/_layout|\+/.test(file) && file.endsWith('.tsx'))
    .map((file) => file.replace(/\.tsx$/, '').split('/'))
    .map((parts) => parts.filter((part) => part !== 'index'))
    .map((segments) => ({
      route: routeOf(segments),
      path:
        '/' +
        segments
          .filter((part) => !part.startsWith('('))
          .map((part) => (part.startsWith('[') ? 'tt9000102' : part))
          .join('/'),
    }))

void test('the TV, whose router stays put, names a page by its path as the router would', () => {
  const pages = pagesOf()
  assert.ok(pages.length > 15)
  for (const { path, route } of pages) assert.equal(pathRoute(path), route)
})
