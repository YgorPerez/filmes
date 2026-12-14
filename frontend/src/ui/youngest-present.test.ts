// "Por causa de" (#1116): which child names the Restrição. The stories play
// the box on the form (`present-child.stories.tsx`).
import { expect, it } from 'vite-plus/test'
import { youngestPresent } from './new-session-draft'

it('a tie goes to the first offered', () => {
  expect(
    youngestPresent(
      [
        { person: 'a', name: 'A', childAge: 5 },
        { person: 'b', name: 'B', childAge: 5 },
      ],
      ['b', 'a'],
    ),
  ).toEqual({ age: 5, name: 'A' })
})
