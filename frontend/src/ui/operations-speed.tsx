import type {
  PageSpeed,
  SpeedDevice,
  SpeedPage,
  SpeedTimes,
} from '@filmes/engine'
import { shortDate } from './dates'
import { Meta } from './meta-line'
import { Disclosure } from './person-parts'
import { Item, Items, Section } from './section-parts'

// How fast each kind of page is for real people, on Operações (#3484). The numbers are of the page the browser loaded
// (`page-speed.ts`), and nothing here says whose they are.

const PAGES: Record<SpeedPage, string> = {
  home: 'Início',
  explore: 'Explorar',
  film: 'Filme',
  series: 'Série de TV',
  name: 'Nome',
  profile: 'Perfil',
  session: 'Sessão',
  other: 'Outras páginas',
}
const DEVICES: Record<SpeedDevice, string> = {
  phone: 'no celular',
  computer: 'no computador',
}

/** "120 ms", "1,8 s". */
const time = (ms: number) =>
  ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString('pt-BR')} s`

const measures = (n: number) =>
  n === 1 ? '1 medida' : `${n.toLocaleString('pt-BR')} medidas`

const COPY = {
  title: 'Velocidade das páginas',
  lead: 'Quanto a página que o navegador abriu demorou para mostrar o conteúdo principal e para responder aos primeiros toques, nos últimos 30 dias. Não diz de quem é.',
  empty: 'Nenhuma medida ainda.',
  unavailable: 'Não deu para carregar a velocidade. Recarregue a página.',
  content: 'Conteúdo',
  answer: 'Resposta',
  day: 'Dia',
  times: ({ count, median, slow }: SpeedTimes) =>
    `metade em até ${time(median)}, 1 em 10 passa de ${time(slow)} (${measures(count)})`,
  byDay: (name: string) => `${name}, por dia`,
  caption: 'Metade em até / 1 em 10 passa de',
}

/** Each day of `days`, the newest first. */
function Days({ days }: Pick<PageSpeed, 'days'>) {
  const cell = (times: SpeedTimes | null) =>
    times ? `${time(times.median)} / ${time(times.slow)}` : '—'
  return (
    <table className="w-full text-left text-caption tabular-nums">
      <caption className="text-left text-fg-2">{COPY.caption}</caption>
      <thead>
        <tr>
          <th scope="col">{COPY.day}</th>
          <th scope="col">{COPY.content}</th>
          <th scope="col">{COPY.answer}</th>
        </tr>
      </thead>
      <tbody>
        {days.map(({ day, content, answer }) => (
          <tr key={day} className="border-t border-line">
            <th scope="row" className="py-1.5">
              {shortDate(day)}
            </th>
            <td>{cell(content)}</td>
            <td>{cell(answer)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** The speed by kind of page and by day; `speeds` is null when it did not
 * load. */
export function SpeedSection({
  speeds,
}: {
  speeds: readonly PageSpeed[] | null
}) {
  return (
    <Section id="velocidade" title={COPY.title} lead={COPY.lead}>
      {speeds === null ? (
        <p className="text-fg-2">{COPY.unavailable}</p>
      ) : (
        <Items empty={COPY.empty}>
          {speeds.map(({ page, device, content, answer, days }) => {
            const name = `${PAGES[page]} ${DEVICES[device]}`
            return (
              <Item key={name}>
                <span className="font-semibold">{name}</span>
                {content && (
                  <Meta parts={[COPY.content, COPY.times(content)]} />
                )}
                {answer && <Meta parts={[COPY.answer, COPY.times(answer)]} />}
                <Disclosure summary={COPY.byDay(name)}>
                  <Days days={days} />
                </Disclosure>
              </Item>
            )
          })}
        </Items>
      )}
    </Section>
  )
}
