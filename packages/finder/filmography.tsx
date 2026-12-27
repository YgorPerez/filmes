import { createContext, useCallback } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { TitleCard as Poster } from './cinema'
import { Image } from './image'
import { PartNotOpened } from './not-opened'
import { ReadingRow } from './page-parts'
import { useRead } from './social-parts'
import type { TitleCard } from './title-card'
import type { CreditVisit, Filmography } from './title-page'
import { Skeleton } from './ui/skeleton'
import { Dialog, DialogContent } from './ui/dialog'
import { PageFrameContext } from './use-landing'

export const Credits = createContext<{
  choose: (visit: CreditVisit) => void
  returned?: CreditVisit
} | null>(null)

type Props = {
  visit: CreditVisit
  television: boolean
  read: (credit: string, offset: number) => Promise<Filmography>
  close: () => void
  turn: (next: CreditVisit) => void
  open: (card: TitleCard, visit: CreditVisit) => void
}

/** Keep the title underneath. A new page mounts a fresh scroll and starts at the first poster. */
export function FilmographySheet(props: Props) {
  return (
    <Dialog
      open
      onOpenChange={(shown) => {
        if (!shown) props.close()
      }}
    >
      <DialogContent
        side={props.television ? 'center' : 'bottom'}
        className={props.television ? 'max-w-4xl bg-raised' : 'bg-raised'}
      >
        <PageFrameContext value={null}>
          <Page key={props.visit.offset} {...props} />
        </PageFrameContext>
      </DialogContent>
    </Dialog>
  )
}

function Page({ visit, television, read, turn, close, open }: Props) {
  const { offset, id, picked } = visit
  const load = useCallback(() => read(id, offset), [read, id, offset])
  const { value, again } = useRead(load)
  const data = typeof value === 'string' ? undefined : value
  const photo = data?.photo ?? visit.photo
  const go = (next: number) =>
    turn({ ...visit, offset: next, picked: undefined })
  return (
    <>
      <View className="flex-row items-center gap-3 px-5 py-3">
        {photo && (
          <Image source={{ uri: photo }} className="size-16 rounded-full" />
        )}
        <View className="flex-1 gap-1">
          <Text accessibilityRole="header" className="text-title-m text-fg">
            {data?.name ?? visit.name}
          </Text>
          {data && data.total > 0 && (
            <Text className="text-caption text-fg-2">
              {data.total === 1
                ? '1 título'
                : data.total + ' títulos · Mais recentes primeiro'}
            </Text>
          )}
        </View>
        <Choice quiet onPress={close}>
          <Text className={label}>Voltar</Text>
        </Choice>
      </View>
      <ScrollView
        className="shrink"
        contentContainerClassName="gap-3 px-5 pb-5"
      >
        {value === 'busy' && (
          <View
            accessible
            accessibilityLabel="Carregando filmografia"
            accessibilityState={{ busy: true }}
            className="gap-3"
          >
            <Skeleton className="h-5 w-4/5" />
            <View className="flex-row">
              {Array.from({ length: television ? 6 : 3 }, (_, index) => (
                <View key={index} className="flex-1 gap-2 p-1">
                  <Skeleton className="aspect-[2/3] w-full" />
                  <Skeleton className="h-4 w-3/4" />
                </View>
              ))}
            </View>
          </View>
        )}
        {value === 'missing' && (
          <Text className="text-body-m text-fg">Filmografia indisponível.</Text>
        )}
        {value === 'failed' && (
          <PartNotOpened again={again}>
            Não foi possível abrir a filmografia.
          </PartNotOpened>
        )}
        {data && (
          <>
            {offset === 0 && data.biography && (
              <ReadingRow television={television}>
                <Text className="text-body-m text-fg">{data.biography}</Text>
              </ReadingRow>
            )}
            {!data.titles.length && (
              <Text className="text-body-m text-fg">
                Nenhum título disponível para este perfil.
              </Text>
            )}
            <View className="flex-row flex-wrap">
              {data.titles.map((card, i) => (
                <View
                  key={card.id}
                  className={television ? 'w-1/6 p-1' : 'w-1/3 p-1'}
                >
                  <Choice
                    card
                    preferred={
                      television && (picked ? card.id === picked : i === 0)
                    }
                    accessibilityLabel={[card.title, card.year]
                      .filter(Boolean)
                      .join(', ')}
                    onPress={() => open(card, { ...visit, picked: card.id })}
                  >
                    <View className="gap-1">
                      <Poster film={card} caption={false} lettering />
                      <Text numberOfLines={2} className="text-title-s text-fg">
                        {card.title}
                      </Text>
                      {card.year != null && (
                        <Text className="text-caption text-fg-2">
                          {card.year}
                        </Text>
                      )}
                    </View>
                  </Choice>
                </View>
              ))}
            </View>
            {data.total > data.size && (
              <View className="flex-row items-center justify-center gap-3">
                {offset > 0 && (
                  <Choice onPress={() => go(Math.max(0, offset - data.size))}>
                    <Text className={label}>Anteriores</Text>
                  </Choice>
                )}
                <Text className="text-body-m text-fg-2">
                  {offset + 1}–{Math.min(offset + data.size, data.total)} de{' '}
                  {data.total}
                </Text>
                {offset + data.size < data.total && (
                  <Choice onPress={() => go(offset + data.size)}>
                    <Text className={label}>Próximos</Text>
                  </Choice>
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </>
  )
}
