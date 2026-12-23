// Pedir filme and the last Sessão on Início (#2944), as the site draws them
// (`frontend/src/ui/last-session.tsx`).
import { useState } from 'react'
import { Image, View } from 'react-native'
import { cn } from './cn'
import { LAST_SESSION, type HomeSessions } from './home-sessions'
import { ListRow, SectionTitle } from './page-parts'
import { PosterArt } from './posters'
import { Stars } from './star-scale'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** The question and its action, on one line. */
export function AskFilm({ ask }: { ask: () => void }) {
  return (
    <View className="flex-row items-center justify-between gap-4">
      <Text variant="h1" className="shrink">
        O que vai ser hoje?
      </Text>
      <Button focusable onPress={ask}>
        <Text>+ Pedir filme</Text>
      </Button>
    </View>
  )
}

/** The one card at the end of Início: what they saw, who was there with
 * their stars, then Ver, Refazer and, while it is missing, Contar como foi.
 * The others still to tell are a row under it. */
export function LastSession({
  sessions,
  tv,
  open,
  again,
  pending,
}: {
  sessions: HomeSessions
  tv: boolean
  /** Opens the Sessão, where Contar como foi is too. */
  open: (id: string) => void
  again: (id: string) => Promise<void>
  /** To the Sessões still to tell. */
  pending?: () => void
}) {
  const [asking, ask] = useState<'busy' | 'failed'>()
  const { last, today } = sessions
  if (!last) return null
  const waiting = LAST_SESSION.waiting(sessions)
  const label = (action: string) => LAST_SESSION.label(action, last, today)
  const repeat = () => {
    if (asking === 'busy') return
    ask('busy')
    again(last.id).then(
      () => ask(undefined),
      () => ask('failed'),
    )
  }
  return (
    <View className="gap-group">
      <SectionTitle>{LAST_SESSION.title}</SectionTitle>
      <View className="gap-4 rounded-md bg-raised p-4">
        <View className={cn('gap-4', tv && 'flex-row items-center')}>
          <View className={cn('flex-row items-start gap-3', tv && 'flex-1')}>
            {last.film?.poster && (
              <PosterArt
                src={last.film.poster}
                title={last.film.title ?? ''}
                image={(uri, onError) => (
                  <Image
                    accessible={false}
                    source={{ uri }}
                    onError={onError}
                    className="aspect-[2/3] w-14 rounded-xs"
                  />
                )}
                lettering={() => null}
              />
            )}
            <View className="flex-1 gap-1">
              <Text variant="h3">{LAST_SESSION.headline(last)}</Text>
              <Text className="text-caption text-fg-2">
                {LAST_SESSION.when(last, today)}
              </Text>
              <View className="flex-row flex-wrap gap-x-4 gap-y-1">
                {last.people.map((person) => (
                  <View
                    key={person.person}
                    className="flex-row items-center gap-1"
                  >
                    <Text className="text-body-m text-fg">{person.name}</Text>
                    {person.rating !== undefined ? (
                      <Stars rating={person.rating} />
                    ) : (
                      !!person.level && (
                        <Text className="text-body-m text-fg-2">
                          {LAST_SESSION.level(person)}
                        </Text>
                      )
                    )}
                  </View>
                ))}
              </View>
            </View>
          </View>
          <View className="flex-row flex-wrap gap-2">
            <Button
              focusable
              accessibilityLabel={label(LAST_SESSION.see)}
              onPress={() => open(last.id)}
            >
              <Text>{LAST_SESSION.see}</Text>
            </Button>
            {!last.single && (
              <Button
                focusable
                accessibilityLabel={label(
                  asking === 'busy' ? LAST_SESSION.asking : LAST_SESSION.again,
                )}
                accessibilityState={{ busy: asking === 'busy' }}
                onPress={repeat}
              >
                <Text>
                  {asking === 'busy' ? LAST_SESSION.asking : LAST_SESSION.again}
                </Text>
              </Button>
            )}
            {/* The Sessão's page here tells of a film, once there is one. */}
            {last.state === 'to-tell' && last.film && (
              <Button focusable onPress={() => open(last.id)}>
                <Text>{LAST_SESSION.tell}</Text>
              </Button>
            )}
          </View>
        </View>
        {asking === 'failed' && (
          <Text role="alert" className="text-body-m text-brand-ink">
            {LAST_SESSION.failed}
          </Text>
        )}
        {waiting && pending && <ListRow title={waiting} onPress={pending} />}
      </View>
    </View>
  )
}
