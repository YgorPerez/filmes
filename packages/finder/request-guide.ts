import type { Option } from './discovery'
import {
  LIST_GROUPS,
  GALLERY_PARAMS,
  GALLERY_AGE_RATINGS,
} from './filter-fields.ts'
import { offered, LIST_FILTERS } from './filter-options.ts'
import { SESSION_PARAMS } from './filter-query.ts'

export type RequestGuide = {
  lists: Parameters<typeof offered>[0]
  moods: string[]
  sliders: {
    name: string
    label: string
    defaultStep: number
    steps: { label: string }[]
  }[]
}
export type RequestGroup = {
  key: string
  title: string
  options: Option[]
  multiple?: boolean
  exclude?: string
  lookup?: string
  input?: boolean
}
export type Picks = Record<string, (Option & { summary?: string })[]>
const choices = (values: readonly (string | number)[]) =>
  values.map((v) => ({ value: String(v), label: String(v) }))
const group = (
  key: string,
  title: string,
  options: Option[],
  extra: Partial<RequestGroup> = {},
): RequestGroup => ({ key, title, options, ...extra })
const toggle = (key: string, title: string) =>
  group(key, title, [{ value: 'sim', label: 'Sim' }])
const number = (key: string, title: string, values: number[] = []) =>
  group(key, title, choices(values), { input: true })

export function requestGroups(
  { lists, moods, sliders }: RequestGuide,
  people: Option[],
): RequestGroup[] {
  const menu = offered(lists)
  return [
    group('tipo', 'Tipo', [
      { value: 'filme', label: 'Filme' },
      { value: 'serie', label: 'Série de TV' },
    ]),
    group('climas', 'Clima', choices(moods), { multiple: true }),
    group('parecido', 'Parecido com', [], {
      multiple: true,
      lookup: 'parecido',
    }),
    number('duracao', 'Duração máxima em minutos', [90, 120, 150, 180]),
    number('duracao-min', 'Duração mínima em minutos'),
    number('crianca', 'Idade da criança', [0, 6, 10, 12, 14, 16]),
    toggle('sem-lento', 'Nada lento'),
    toggle('sem-tristeza', 'Nada triste'),
    toggle('sem-violencia', 'Nada violento'),
    group('gatilhos', 'Gatilhos separados por vírgula', [], { input: true }),
    group('sem-ja-visto-campo', 'Já visto', [
      { value: 'sim', label: 'Aceitar filmes já vistos' },
    ]),
    toggle('so-das-listas', 'Só das Listas'),
    group('serie', 'Série na ordem', [
      { value: 'anterior', label: 'Anterior' },
      { value: 'todos', label: 'Todos os anteriores' },
      { value: 'tanto-faz', label: 'Tanto faz' },
    ]),
    group('regra', 'Regra de escolha', [
      { value: 'padrao', label: 'Padrão' },
      { value: 'media', label: 'Média' },
      ...people.map((p) => ({
        value: 'de:' + p.value,
        label: 'De ' + p.label,
      })),
    ]),
    number('quantos', 'Quantos títulos', [3, 5, 10]),
    number('desde', 'Desde o ano'),
    number('ate', 'Até o ano'),
    group('idioma', 'Idioma', [], { input: true }),
    group('nota-minima', 'Nota mínima no IMDb', choices([7.5, 8, 8.5, 9, 9.5])),
    number('votos-minimos', 'Votos no IMDb', [1000, 10000, 100000]),
    group('classificacao', 'Classificação até', choices(GALLERY_AGE_RATINGS)),
    toggle('maior-nota', 'Maior nota'),
    group('servico', 'Só o que temos', menu.services, { multiple: true }),
    group(
      'oferta',
      'Tipo de oferta',
      Object.entries({
        assinatura: 'Assinatura',
        gratis: 'Grátis',
        aluguel: 'Aluguel',
        compra: 'Compra',
      }).map(([value, label]) => ({ value, label })),
      { multiple: true },
    ),
    group('tags', 'Preferir tags', menu.tags, {
      multiple: true,
      lookup: 'tag',
    }),
    ...LIST_GROUPS.map((name) =>
      group(
        SESSION_PARAMS[name].include,
        name === 'moods'
          ? 'Só de ou nada de um Clima'
          : LIST_FILTERS.groups[name],
        menu[name],
        {
          multiple: true,
          exclude: SESSION_PARAMS[name].exclude,
          ...(['people', 'sagas', 'studios', 'composers', 'tags'].includes(
            name,
          ) && { lookup: GALLERY_PARAMS[name].include }),
        },
      ),
    ),
    ...sliders
      .filter((s) => s.name !== 'era')
      .map((slider) =>
        group(
          'painel-' + slider.name,
          slider.label,
          slider.steps.map(({ label }, i) => ({
            value: String(i + 1),
            label: label + (slider.defaultStep === i + 1 ? ' (padrão)' : ''),
          })),
        ),
      ),
  ]
}

export function guideFields(picks: Picks) {
  const fields: Record<string, string[]> = {}
  for (const [key, items] of Object.entries(picks)) {
    if (!items.length) continue
    const values = items.map((item) => item.value)
    fields[key] = key === 'parecido' ? [values.join(',')] : values
  }
  if (fields.servico) fields['so-o-que-temos'] = ['sim']
  if (fields.regra?.[0]?.startsWith('de:')) {
    fields.de = [fields.regra[0].slice(3)]
    fields.regra = ['de']
  }
  return fields
}
