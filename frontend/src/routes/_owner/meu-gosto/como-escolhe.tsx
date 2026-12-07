import { createFileRoute } from '@tanstack/react-router'
import { isChoiceDone, isChoiceRefusal } from '#/content/choice-settings'
import { readChoiceSettings } from '#/content/choice-settings-page'
import { ChoiceSettingsScreen } from '#/ui/choice-settings'

// Como o app escolhe (#1000, map #985): her minimums, elos and bonuses.

export const Route = createFileRoute('/_owner/meu-gosto/como-escolhe')({
  validateSearch: (search: Record<string, unknown>) => ({
    feito: isChoiceDone(search.feito) ? search.feito : undefined,
    erro: isChoiceRefusal(search.erro) ? search.erro : undefined,
  }),
  loader: () => readChoiceSettings(),
  component: ChoiceSettingsRoute,
})

function ChoiceSettingsRoute() {
  const { feito, erro } = Route.useSearch()
  return (
    <ChoiceSettingsScreen
      settings={Route.useLoaderData()}
      done={feito}
      refusal={erro}
    />
  )
}
