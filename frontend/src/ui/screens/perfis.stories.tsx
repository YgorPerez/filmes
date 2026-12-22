import type { Meta, StoryObj } from '@storybook/react-vite'
import { WebProfilePicker } from '@filmes/finder/web-discovery'
import { Avatar } from '../ds/avatar'
import { buttonClass, CHOSEN_PRESSED } from '../ds/button-class'
import { onScreen } from './screen.fixture'

// `/perfis`, "Quem está assistindo?" of a Casa logged in on a shared
// screen (#1950): each profile's face, Iara's under a PIN, and who picks
// the film. The page's own frame and its picker live in the route file,
// which reads its Casa there; the story puts the same picker in the
// visitor's bar with the route's classes.

const PROFILES = [
  { person: 'bruno', name: 'Bruno', color: 1 },
  { person: 'iara', name: 'Iara', color: 2, locked: true },
  { person: 'caio', name: 'Caio', color: 3 },
]

function Picker() {
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8">
      <h1 className="text-display font-stretch-condensed">
        Quem está assistindo?
      </h1>
      <WebProfilePicker
        household="casa-do-bruno"
        profiles={PROFILES}
        choiceClass={buttonClass({
          variant: 'secondary',
          className: `mb-3 mr-3 h-auto w-32 flex-col gap-2 py-4 align-top ${CHOSEN_PRESSED}`,
        })}
        avatar={({ name, color }) => (
          <Avatar large person={{ name, color, initial: name[0]! }} />
        )}
        actorClass={buttonClass({
          variant: 'secondary',
          className: `self-start ${CHOSEN_PRESSED}`,
        })}
        secondary={buttonClass({ variant: 'quiet', className: 'self-start' })}
        primary={buttonClass({ className: 'self-start' })}
      >
        {null}
      </WebProfilePicker>
    </div>
  )
}

export default {
  title: 'Screens/Perfis',
  component: Picker,
  ...onScreen('/perfis', 'visitor'),
} satisfies Meta<typeof Picker>

export const Web: StoryObj<typeof Picker> = {}
