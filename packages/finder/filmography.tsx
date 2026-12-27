import { createContext, useCallback, useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { TitleCard as Poster } from './cinema'
import { Image } from './image'
import type { ScrollNode } from './native-refs'
import { PartNotOpened } from './not-opened'
import { ReadingRow } from './page-parts'
import { useRead } from './social-parts'
import type { TitleCard } from './title-card'
import {
  filmographyPage,
  nameStatement,
  restorePoster,
  type CreditVisit,
  type Filmography,
} from './title-page'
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
  read: (
    credit: string,
    offset: number,
    roleFilter?: string,
  ) => Promise<Filmography>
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
          <Page
            key={JSON.stringify([props.visit.offset, props.visit.roleFilter])}
            {...props}
          />
        </PageFrameContext>
      </DialogContent>
    </Dialog>
  )
}

function Page({ visit, television, read, turn, close, open }: Props) {
  const { id } = visit
  const load = useCallback(
    () =>
      filmographyPage(
        (start) => read(id, start, visit.roleFilter),
        visit.offset,
      ),
    [read, id, visit.offset, visit.roleFilter],
  )
  const { value, again } = useRead(load)
  const page = typeof value === 'string' ? undefined : value
  const data = page?.data
  const offset = page?.offset ?? visit.offset
  const picked = data?.titles.some((card) => card.id === visit.picked)
    ? visit.picked
    : undefined
  const scroll = useRef<ScrollNode>(null)
  const [restore] = useState(restorePoster)
  const reveal = (y: number | undefined) => {
    if (y !== undefined) scroll.current?.scrollTo({ y, animated: false })
  }
  const returning = !television && picked
  const photo = data?.page?.person?.photo ?? data?.photo ?? visit.photo
  const biography = data?.page?.person?.biography?.text ?? data?.biography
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
            {data?.page?.name ?? data?.name ?? visit.name}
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
        ref={scroll}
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
            {offset === 0 && biography && (
              <ReadingRow television={television}>
                <Text className="text-body-m text-fg">{biography}</Text>
              </ReadingRow>
            )}
            {offset === 0 &&
              data.page?.viewer?.statements.map((s) => (
                <ReadingRow key={s.date + s.text} television={television}>
                  <Text className="text-body-m text-fg">
                    {nameStatement(s.text)}
                  </Text>
                </ReadingRow>
              ))}
            {offset === 0 &&
              data.weights?.map((line) => (
                <ReadingRow key={line} television={television}>
                  <Text className="text-body-m text-fg-2">{line}</Text>
                </ReadingRow>
              ))}
            {data.filters && data.filters.length > 1 && (
              <View className="flex-row flex-wrap gap-2">
                {data.filters.map(({ label: role, selected, next }) => (
                  <Choice
                    key={role}
                    selected={selected}
                    onPress={() =>
                      turn({
                        ...visit,
                        roleFilter: next,
                        offset: 0,
                        picked: undefined,
                      })
                    }
                  >
                    <Text className={label}>{role}</Text>
                  </Choice>
                ))}
              </View>
            )}
            {!data.titles.length && (
              <Text className="text-body-m text-fg">
                Nenhum título disponível para este perfil.
              </Text>
            )}
            <View
              className="flex-row flex-wrap"
              onLayout={
                returning
                  ? (event) => reveal(restore.grid(event.nativeEvent.layout.y))
                  : undefined
              }
            >
              {data.titles.map((card, i) => (
                <View
                  key={card.id}
                  onLayout={
                    returning === card.id
                      ? (event) =>
                          reveal(restore.poster(event.nativeEvent.layout.y))
                      : undefined
                  }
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
                    onPress={() =>
                      open(card, { ...visit, offset, picked: card.id })
                    }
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
            {data.page?.attributions.map((a) => (
              <Text key={a.source} className="text-caption text-fg-2">
                {a.text}
              </Text>
            ))}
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
