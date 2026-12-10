import { createFileRoute } from '@tanstack/react-router'
import { isChoiceDone, isChoiceRefusal } from '#/content/choice-settings'
import {
  readChoiceSettings,
  readLinkWeightPreview,
} from '#/content/choice-settings-page'
import { ChoiceSettingsScreen } from '#/ui/choice-settings'
import {
  LinkWeightPreviewer,
  type PreviewLinkWeight,
} from '#/ui/link-weight-previewer'

// Como o app escolhe (#1000, map #985): her minimums, elos and bonuses, or
// those of a Pessoa she keeps (`?pessoa=`, #1300). Changing an elo's step
// previews her top 10 before Salvar (#544).

export const Route = createFileRoute('/_owner/meu-gosto/como-escolhe')({
  validateSearch: (search: Record<string, unknown>) => ({
    pessoa:
      typeof search.pessoa === 'string' && search.pessoa !== ''
        ? search.pessoa
        : undefined,
    feito: isChoiceDone(search.feito) ? search.feito : undefined,
    erro: isChoiceRefusal(search.erro) ? search.erro : undefined,
  }),
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
  loader: ({ deps }) => readChoiceSettings({ data: deps.pessoa }),
  component: ChoiceSettingsRoute,
})

function ChoiceSettingsRoute() {
  const { pessoa, feito, erro } = Route.useSearch()
  const settings = Route.useLoaderData()
  const person = settings?.person
  const preview: PreviewLinkWeight | undefined =
    person === undefined
      ? undefined
      : (link, weight) =>
          readLinkWeightPreview({
            data: { person, link, weight },
          })
  return (
    <LinkWeightPreviewer.Provider value={preview}>
      <ChoiceSettingsScreen
        settings={settings}
        other={pessoa !== undefined}
        done={feito}
        refusal={erro}
      />
    </LinkWeightPreviewer.Provider>
  )
}
