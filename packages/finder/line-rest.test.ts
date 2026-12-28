import { strict as assert } from 'node:assert'
import { mock, test } from 'node:test'
import { lineRest } from './line-rest.ts'

await test('only the line the remote rests on opens, 200 ms after it got there', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const opened: string[] = []
    const rest = lineRest((line: string) => opened.push(line))
    for (const line of ['Sobre', 'Elenco', 'Parecidos']) {
      rest.on(line)
      mock.timers.tick(150)
    }
    assert.deepEqual(opened, [])
    mock.timers.tick(49)
    assert.deepEqual(opened, [])
    mock.timers.tick(1)
    assert.deepEqual(opened, ['Parecidos'])
    // Back on the one that is open, or gone from the page.
    rest.on('Sobre')
    rest.stop()
    mock.timers.tick(1000)
    assert.deepEqual(opened, ['Parecidos'])
  } finally {
    mock.timers.reset()
  }
})
