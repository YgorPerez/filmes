import type { AddonStatus } from '#/content/operations-page'
import { Item, Items, Section } from './section-parts'
import { ServiceStatusLine } from './service-status-line'

// The Stremio addons on Operações (#3606): read-only, by name. Their
// addresses, which may carry a key, stay on the server.

const COPY = {
  title: 'Add-ons do Stremio',
  lead: 'Onde o Finder procura as fontes. Um add-on que limita os pedidos fica 1 minuto em pausa.',
  empty: 'Nenhum add-on configurado.',
  healthy: 'Saudável',
  resting: 'Em pausa',
}

export function AddonsSection({ addons }: { addons: readonly AddonStatus[] }) {
  return (
    <Section id="add-ons" title={COPY.title} lead={COPY.lead}>
      <Items empty={COPY.empty}>
        {addons.map(({ name, state }) => (
          <Item key={name}>
            <span className="font-semibold">{name}</span>
            <ServiceStatusLine
              state={state === 'healthy' ? 'active' : 'refused'}
              quiet
            >
              {COPY[state]}
            </ServiceStatusLine>
          </Item>
        ))}
      </Items>
    </Section>
  )
}
