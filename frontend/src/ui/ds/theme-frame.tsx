import type { ReactNode } from 'react'
import { IconGrid } from './icons'

// A frame for the design system's stories (#986): the canvas, in the light or the dark theme whatever the browser
// prefers, so each story shows both.

export function ThemeFrame({
  theme,
  children,
}: {
  theme: 'light' | 'dark'
  children: ReactNode
}) {
  return (
    <div
      data-theme={theme}
      className="min-h-full bg-canvas p-4 font-ui text-fg"
    >
      {children}
    </div>
  )
}

// The design system's tokens on one page (#986): the colours with their roles, the type scale in Archivo, the radii
// and the icons, in whichever theme the page is in. It is what the owner approves before the screens move to it;
// DESIGN.md says the same in words.

const COLOURS = [
  { name: 'canvas', role: 'O chão da tela', swatch: 'bg-canvas' },
  { name: 'raised', role: 'Cards, folhas, a barra', swatch: 'bg-raised' },
  { name: 'sunken', role: 'Campos, trilho, esqueleto', swatch: 'bg-sunken' },
  { name: 'fg', role: 'Texto', swatch: 'bg-fg' },
  { name: 'fg-2', role: 'Texto secundário', swatch: 'bg-fg-2' },
  { name: 'line', role: 'Divisórias', swatch: 'bg-line' },
  {
    name: 'line-strong',
    role: 'Contorno de controle',
    swatch: 'bg-line-strong',
  },
  {
    name: 'brand',
    role: 'Poltrona: ação principal, incluído',
    swatch: 'bg-brand',
  },
  {
    name: 'brand-tint',
    role: 'Selecionado, filtros ativos',
    swatch: 'bg-brand-tint',
  },
  {
    name: 'mark',
    role: 'Luz do corredor: Nota prevista, selo',
    swatch: 'bg-mark',
  },
  {
    name: 'excluded',
    role: 'Lugar ocupado: excluído, aviso',
    swatch: 'bg-excluded',
  },
  { name: 'error', role: 'Erro, sempre com ícone', swatch: 'bg-error' },
] as const

const TYPE = [
  {
    name: 'display · 34',
    cls: 'text-display font-stretch-condensed',
    sample: 'Ainda Estou Aqui',
  },
  {
    name: 'title-l · 26',
    cls: 'text-title-l font-stretch-condensed',
    sample: 'Explorar',
  },
  { name: 'title-m · 20', cls: 'text-title-m', sample: 'Filtros' },
  { name: 'title-s · 16', cls: 'text-title-s', sample: 'Central do Brasil' },
  {
    name: 'body-l · 17',
    cls: 'text-body-l',
    sample:
      'Rio de Janeiro, 1971. Eunice vê a família mudar quando o marido é levado.',
  },
  {
    name: 'body-m · 15',
    cls: 'text-body-m',
    sample:
      'Deu 5 estrelas a Central do Brasil (1998), também de Walter Salles.',
  },
  { name: 'control-m · 15', cls: 'text-control-m', sample: 'Ver 1.284 filmes' },
  {
    name: 'caption · 12,5',
    cls: 'text-caption',
    sample: '2024 · 2h 17 · Drama',
  },
  { name: 'overline · 11,5', cls: 'text-overline', sample: 'Escolha do app' },
] as const

const RADII = [
  { name: 'xs · 4', cls: 'rounded-xs' },
  { name: 'sm · 8', cls: 'rounded-sm' },
  { name: 'md · 12', cls: 'rounded-md' },
  { name: 'lg · 20', cls: 'rounded-lg' },
  { name: 'seat · 12/5', cls: 'rounded-t-seat-top rounded-b-seat-bottom' },
] as const

function Heading({ children }: { children: string }) {
  return <h2 className="mt-8 mb-3 text-title-m first:mt-0">{children}</h2>
}

export function Specimen() {
  return (
    <div className="bg-canvas p-4 font-ui text-fg">
      <Heading>Cores</Heading>
      <ul className="grid gap-2 min-[560px]:grid-cols-2">
        {COLOURS.map((c) => (
          <li key={c.name} className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={`size-11 shrink-0 rounded-sm border border-line ${c.swatch}`}
            />
            <span>
              <span className="block text-control-s">{c.name}</span>
              <span className="block text-caption text-fg-2">{c.role}</span>
            </span>
          </li>
        ))}
      </ul>
      <Heading>Tipo · Archivo</Heading>
      <ul className="grid gap-4">
        {TYPE.map((t) => (
          <li key={t.name}>
            <span className="block text-caption text-fg-2">{t.name}</span>
            <span className={`block ${t.cls}`}>{t.sample}</span>
          </li>
        ))}
      </ul>
      <Heading>Cantos</Heading>
      <ul className="flex flex-wrap gap-4">
        {RADII.map((r) => (
          <li key={r.name} className="flex flex-col items-center gap-1">
            <span
              aria-hidden="true"
              className={`size-14 border-(length:--border-width-stroke) border-line-strong bg-raised ${r.cls}`}
            />
            <span className="text-caption text-fg-2">{r.name}</span>
          </li>
        ))}
      </ul>
      <Heading>Ícones</Heading>
      <IconGrid />
    </div>
  )
}
