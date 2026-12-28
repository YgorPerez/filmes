import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Modal } from './page-modal'
import { Choice, label } from './access'
import { announce, announceTrouble } from './announce'
import type { CardMarks } from './card-marks'
import { CARD_MENU } from './card-menu-words'
import type { Profile } from './client'
import { focusedSpot } from './question'
import type { Film } from './screens'
import { StarScale } from './star-scale'
import type { SeenMark } from './title-card'
import { Button } from './ui/button'
import { BarRoom } from './viewport-root'

/** Seen, with no Nota and no date (#2841), as the site's Dar notas. */
const NO_RATING = 'Vi sem nota'
/** Its undoing (#2853), the site's Não vi. */
const NOT_SEEN = 'Não vi'

/** Vi sem nota and, once she said it, Não vi; a Já visto an import or a
 * Sessão gave says where it came from instead. */
function SeenChoices({
  film,
  give,
  close,
}: {
  film: Film
  give: (said: SeenMark | null) => void
  close: () => void
}) {
  const seen = film.seen === 'seen'
  if (film.seen != null && !seen) return null
  return (
    <>
      <Choice selected={seen} onPress={() => (seen ? close() : give('seen'))}>
        <Text className={label}>{(seen ? '✓ ' : '') + NO_RATING}</Text>
      </Choice>
      {seen &&
        (film.seenElsewhere ? (
          <Text className="text-body-m text-fg-2">{film.seenElsewhere}</Text>
        ) : (
          <Choice onPress={() => give(null)}>
            <Text className={label}>{NOT_SEEN}</Text>
          </Choice>
        ))}
    </>
  )
}

/** Her scale over the shelf, drawn from what the card knows: it asks the
 * server nothing, and each choice closes it at once (#3789). The card says her
 * new mark, and the foot of the screen what went wrong or Não vi's Desfazer.
 * The shelf stays mounted under it, including the remote's focus. */
export function GridRating({
  profile,
  film,
  marks,
  close,
}: {
  profile: Profile
  /** With her latest mark. */
  film: Film
  marks: CardMarks
  close: () => void
}) {
  // The card she opened it from, before the stars take the remote.
  const [back] = useState(focusedSpot)
  const { title, year, seen } = film
  const undo = marks.undo(film)
  function give(said: SeenMark | null) {
    close()
    const settle = (asked: ReturnType<CardMarks['see']>) =>
      void asked.then((told) => announceTrouble(title, told, back))
    if (said === null && seen != null)
      announce({
        text: `${title}: marcado como não visto.`,
        back,
        action: {
          label: CARD_MENU.undo,
          press: () => settle(marks.restore(film, seen)),
        },
      })
    settle(marks.see(film, said))
  }
  return (
    <Modal transparent onRequestClose={close}>
      <BarRoom className="bg-scrim">
        <View className="flex-1 items-center justify-center p-4">
          <View className="w-full max-w-[620px] rounded-md bg-canvas p-4">
            <ScrollView
              className="m-[-3px]"
              contentContainerClassName="p-[3px]"
            >
              <View className="gap-3">
                <Text className="text-title-m text-fg">
                  {title} {year && `(${year})`}
                </Text>
                <Text className={label}>Avaliando como {profile.name}</Text>
                <StarScale
                  centred
                  title={null}
                  rating={typeof seen === 'number' ? seen : null}
                  focus
                  choose={give}
                />
                <SeenChoices film={film} give={give} close={close} />
                {undo && (
                  <Choice
                    onPress={() => {
                      close()
                      void undo().then((told) =>
                        announceTrouble(title, told, back),
                      )
                    }}
                  >
                    <Text className={label}>{CARD_MENU.undo}</Text>
                  </Choice>
                )}
                <Button
                  variant="quiet"
                  focusable
                  className="mx-[-3px] items-center"
                  onPress={close}
                >
                  <Text className={label}>Cancelar</Text>
                </Button>
              </View>
            </ScrollView>
          </View>
        </View>
      </BarRoom>
    </Modal>
  )
}
