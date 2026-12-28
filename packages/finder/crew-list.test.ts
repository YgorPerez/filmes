import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  crewGrid,
  crewLines,
  departmentAt,
  lineOf,
  linesOf,
} from './crew-list.ts'
import { departments } from './full-crew.ts'

const who = (key: number, photo = false, jobs = 'Direção') => ({
  key,
  id: `Q${key}`,
  name: `Ana ${key}`,
  jobs,
  ...(photo && { photo: `/${key}.jpg` }),
})

const CREW = [
  { title: 'Direção', people: [who(1), who(2, true), who(3, true), who(4)] },
  { title: 'Som e música', people: [who(5), who(6)] },
]

const size = {
  fontScale: 1,
  room: 300,
  faces: 2,
  face: 100,
  names: 1,
  name: 300,
}

await test('whoever has no photo goes to the list after the portraits of her department', () => {
  const [direction, sound] = departments(CREW)
  assert.deepEqual(
    [direction!.faces, direction!.names].map((some) =>
      some.map(({ key }) => key),
    ),
    [
      [2, 3],
      [1, 4],
    ],
  )
  assert.deepEqual(sound!.faces, [])
  assert.equal(sound!.names.length, 2)
})

await test('the app draws a department as its title, lines of portraits and lines of names, each where the one before it ends', () => {
  const lines = crewLines(CREW, size)
  assert.deepEqual(
    lines.map(({ kind, people }) => [kind, ...people.map(({ key }) => key)]),
    [
      ['title'],
      ['faces', 2, 3],
      ['names', 1],
      ['names', 4],
      ['title'],
      ['names', 5],
      ['names', 6],
    ],
  )
  let end = 0
  for (const line of lines) {
    assert.equal(line.top, end)
    assert.ok(line.height > 0)
    end += line.height
  }
})

await test('a line is as tall as its longest roles, and grows with the font', () => {
  const long = 'Direção, Roteiro, Produção executiva, Montagem, Trilha sonora'
  const heights = (jobs: string, fontScale = 1) =>
    crewLines(
      [{ title: 'Direção', people: [who(1, true), who(2, true, jobs)] }],
      {
        ...size,
        fontScale,
      },
    )[1]!.height
  assert.ok(heights(long) > heights('Direção'))
  assert.ok(heights(long, 2) > heights(long))
})

await test('words break where they do on the screen, and one longer than the line is split', () => {
  assert.equal(linesOf('Direção', 100, 12.5), 1)
  assert.equal(linesOf('Direção, Roteiro, Produção', 130, 12.5), 2)
  assert.equal(linesOf('Supercalifragilistico'.repeat(2), 100, 12.5), 3)
  assert.equal(linesOf('宮崎駿宮崎駿宮崎駿宮崎駿', 100, 12.5), 2)
})

await test('the current department is the one at the top of the list, and the last one at its end', () => {
  const lines = crewLines(CREW, size)
  const sound = lines[4]!.top
  const at = (top: number, view = 50) => departmentAt(lines, top, view)
  assert.equal(at(0), 0)
  assert.equal(at(sound - 10), 0)
  assert.equal(at(sound), 1)
  // Too short to reach the top of the list.
  assert.equal(at(sound - 100, 1000), 1)
})

await test('a list that fits whole is at its first department', () => {
  assert.equal(departmentAt(crewLines(CREW, size), 0, 5000), 0)
})

await test('the line of a person is where Back finds her', () => {
  const lines = crewLines(CREW, size)
  assert.equal(lineOf(lines, 'Q3'), 1)
  assert.equal(lineOf(lines, 'Q6'), 6)
  assert.equal(lineOf(lines, 'Q99'), undefined)
})

await test('the phone sets three portraits on a line, two under a large font, and the TV seven', () => {
  const faces = (room: number, fontScale = 1, television = false) =>
    crewGrid({ room, fontScale, television }).faces
  assert.equal(faces(328), 3)
  assert.equal(faces(380), 3)
  assert.equal(faces(328, 1.5), 2)
  assert.equal(faces(856, 1, true), 7)
  // A tablet, or the phone on its side.
  assert.equal(faces(768), 7)
})
