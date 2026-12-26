// Treinar (#2235, #2395, #2426): the vote's own screen over an example, a
// gesture or a button at a time, with nothing recorded.
import { useEffect, useState, type ReactNode } from 'react'
import { Animated, Easing, View } from 'react-native'
import { cn } from './cn'
import {
  firstPractice,
  practiceCue,
  practiceSteps,
  repeatPractice,
  sharedSides,
  sharedVoting,
  tryPractice,
  type SharedChoice,
} from './session-view'
import { Button } from './ui/button'
import { Text } from './ui/text'
import {
  Answers,
  Foot,
  margin,
  Poster,
  PosterRoom,
  PosterWords,
  ReactionDeck,
  Stage,
  StageCard,
  Stamp,
  Swiped,
  useBeside,
} from './vote-stage'
import { usePageBack } from './use-page-back'
import { useStill } from './use-still'

const EXAMPLE = { id: 'practice', title: sharedVoting.practice.card }

type GestureStep = Extract<(typeof practiceSteps)[number], { arrow: string }>

/** The card shows its gesture and comes back, until she takes it. */
function Demonstration({
  step,
  cue,
  still,
  reach,
  children,
}: {
  step: GestureStep
  cue: ReturnType<typeof practiceCue>
  still: boolean
  /** How far the card goes. */
  reach: number
  children: ReactNode
}) {
  const [offset] = useState(() => new Animated.Value(0))
  const { arrow } = step
  useEffect(() => {
    if (cue === 'still' || still) return
    const move = (toValue: number) =>
      Animated.timing(offset, {
        toValue,
        duration: toValue ? 220 : 340,
        easing: toValue
          ? Easing.out((t) => Easing.cubic(t))
          : Easing.inOut((t) => Easing.cubic(t)),
        useNativeDriver: true,
      })
    const motion = Animated.sequence([
      move(arrow === '↑' || arrow === '←' ? -reach : reach),
      Animated.delay(120),
      move(0),
    ])
    const stop = repeatPractice(cue, () => motion.start())
    return () => {
      stop?.()
      motion.stop()
      offset.setValue(0)
    }
  }, [offset, arrow, cue, still, reach])
  const horizontal = arrow === '→' || arrow === '←'
  return (
    <Animated.View
      style={{
        transform: [
          horizontal ? { translateX: offset } : { translateY: offset },
          {
            rotate: offset.interpolate({
              inputRange: [-44, 44],
              outputRange: horizontal ? ['-6deg', '6deg'] : ['-3deg', '3deg'],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  )
}

/** "Treino", a dot for each step and Pular, always in sight. */
function PracticeHeader({
  tv,
  at,
  close,
}: {
  tv: boolean
  at: number
  close: () => void
}) {
  return (
    <View
      className={cn('min-h-control flex-row items-center gap-3', margin(tv))}
    >
      <Text
        role="heading"
        maxFontSizeMultiplier={1.6}
        className={tv ? 'text-title-l' : 'text-title-s'}
      >
        {sharedVoting.practice.title}
      </Text>
      <View
        accessible
        accessibilityLabel={sharedVoting.practice.of(
          at + 1,
          practiceSteps.length,
        )}
        className="flex-1 flex-row items-center gap-1.5"
      >
        {practiceSteps.map(({ vote }, place) => (
          <View
            key={place + vote}
            className={cn(
              'size-2 rounded-full border border-fg',
              place === at && 'bg-fg',
            )}
          />
        ))}
      </View>
      <Button
        variant="quiet"
        focusable
        onPress={close}
        className="mr-[-9px] ml-0"
      >
        <Text className="text-brand-ink" maxFontSizeMultiplier={1.6}>
          {sharedVoting.practice.skip}
        </Text>
      </Button>
    </View>
  )
}

export function Practice({ tv, close }: { tv: boolean; close: () => void }) {
  const [state, setState] = useState(firstPractice)
  const [held, setHeld] = useState(false)
  const beside = useBeside(tv)
  const still = useStill()
  const step = practiceSteps[state.at]!
  const lost = state.errors >= 2

  usePageBack(true, close)
  const attempt = (value: SharedChoice | 'short') => {
    const next = tryPractice(state, value, tv ? 'remote' : 'swipe')
    if (next) setState(next)
    else close()
  }
  const header = <PracticeHeader tv={tv} at={state.at} close={close} />
  const hint =
    state.hint ||
    (tv
      ? 'Aperte OK em ' + step.title + '.'
      : 'stage' in step
        ? 'Toque em ' + step.title + '.'
        : `Arraste ${step.direction} ou toque em ${step.title}.`)
  const name = (words: string, asked: boolean) =>
    lost && asked ? 'Escolha ' + words : words
  if ('stage' in step)
    return (
      <ReactionDeck
        tv={tv}
        stage={step.stage}
        film={EXAMPLE}
        header={header}
        hint={hint}
        shown={lost ? step.vote : undefined}
        preferred={step.vote}
        name={(words, choice) => name(words, choice === step.vote)}
        press={attempt}
      />
    )
  const words = (
    <Text
      accessibilityLiveRegion="polite"
      className={beside ? undefined : 'text-center'}
      maxFontSizeMultiplier={1.5}
    >
      {hint}
    </Text>
  )
  const title = (
    <Text variant="display" maxFontSizeMultiplier={1.3}>
      {EXAMPLE.title}
    </Text>
  )
  return (
    <Swiped
      tv={tv}
      // The example comes back, whatever she answers.
      answer={(side) => {
        attempt(sharedSides.vote[side])
        return false
      }}
      short={() => attempt('short')}
      onHold={setHeld}
    >
      {(swipe) => {
        const answers = (
          <Answers
            key={step.vote}
            tv={tv}
            name={(side, said) => name(said, side === step.side)}
            preferred={step.side}
            shown={lost ? step.side : undefined}
            cue={swipe?.cue}
            press={(side) => attempt(sharedSides.vote[side])}
          />
        )
        return (
          <Stage tv={tv} cue={swipe?.cue}>
            {header}
            <PosterRoom
              tv={tv}
              beside={beside}
              poster={(size) => (
                <Demonstration
                  step={step}
                  cue={practiceCue(state, held)}
                  still={still}
                  reach={beside ? 16 : 44}
                >
                  <StageCard swipe={swipe} size={size}>
                    <Poster film={EXAMPLE}>
                      {!beside && <PosterWords>{title}</PosterWords>}
                      {!swipe?.cue.answers && (
                        <Stamp side={step.side}>
                          {still ? step.arrow + ' ' + step.title : step.title}
                        </Stamp>
                      )}
                    </Poster>
                  </StageCard>
                </Demonstration>
              )}
            >
              {title}
              {words}
              {answers}
            </PosterRoom>
            {!beside && (
              <Foot tv={tv}>
                {words}
                {answers}
              </Foot>
            )}
          </Stage>
        )
      }}
    </Swiped>
  )
}
