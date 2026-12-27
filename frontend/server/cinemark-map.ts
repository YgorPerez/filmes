import type { SeatMap } from '@filmes/finder/cinema-schedules'
import type { Page } from 'playwright'

export type Screening = {
  cinema: 'guarulhos' | 'mooca'
  id: string | undefined
  title: string
  day: string
  today: string
  time: string
  room: string
  features: string[]
}

// Runs inside the rendered public page. Keep both positions and labels:
// in the same room column four can have a different number in each row.
function snapshot() {
  const visible = (node: Element) =>
    node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    node.getBoundingClientRect().width > 0 &&
    node.getBoundingClientRect().height > 0
  const one = (selector: string, label: RegExp) => {
    const hits = [...document.querySelectorAll(selector)].filter(
      (e) => visible(e) && label.test(e.textContent?.trim() ?? ''),
    )
    if (hits.length !== 1) throw new Error('ambiguous page')
    return hits[0]!
  }
  const box = (node: Element) => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return { x: x + width / 2, y: y + height / 2, width }
  }
  const icon = (node: Element) => {
    const icons = node.querySelectorAll('svg')
    if (!icons.length) return { symbol: '', fill: '' }
    if (icons.length !== 1 || !visible(icons[0]!))
      throw new Error('ambiguous symbol')
    const svg = icons[0]!
    const fills = Array.from(
      svg.children,
      (child) => getComputedStyle(child).fill,
    )
    const fill = fills.length === 1 ? fills[0]! : ''
    return { symbol: svg.outerHTML + fills.join(','), fill }
  }
  const film = one('h2', /^filme$/i)
  const where = one('h2', /^cinema, dia e horário$/i)
  let group = film.parentElement
  while (group && !group.contains(where)) group = group.parentElement
  const summary = [...group!.querySelectorAll('h2,p')]
    .filter(visible)
    .map((e) => e.textContent!.trim())
  const screen = one('p', /^(screen|tela)$/i).parentElement!
  const grid = screen.previousElementSibling!
  const readCell = (cell: Element) => {
    if (!visible(cell)) throw new Error('hidden cell')
    const labels = [...cell.querySelectorAll('p')].filter(visible)
    const number = labels.length === 1 ? labels[0]!.innerText.trim() : ''
    return { ...box(cell), icon: icon(cell).symbol, number }
  }
  const rows = Array.from(grid.children).flatMap((row) => {
    const cells = Array.from(row.children)
    const letter = cells.pop()?.querySelector('p')
    if (!letter && !row.querySelector('svg') && !row.textContent?.trim())
      return []
    if (!letter || !visible(letter) || !/^[A-Z]$/.test(letter.innerText.trim()))
      throw new Error('unlabeled row')
    return { name: letter.innerText.trim(), cells: cells.map(readCell) }
  })
  const free = icon(one('p', /^(available|disponível|livre)$/i).parentElement!)
  const taken = icon(
    one('p', /^(unavailable|indisponível|ocupado)$/i).parentElement!,
  )
  const seatType = () => {
    const types = [...document.querySelectorAll('p')].filter(
      (p) => visible(p) && /^D-BOX$/i.test(p.innerText.trim()),
    )
    if (types.length !== 1) return
    const legend = types[0]!.parentElement!.parentElement!
    const icons = legend.querySelectorAll('svg')
    if (icons.length === 1 && visible(icons[0]!)) return icon(legend)
  }
  const type = seatType()
  return {
    summary,
    screen: box(screen),
    rows,
    free: free.symbol,
    taken: taken.symbol,
    dBox: type?.symbol,
    dBoxAvailable:
      !!free.fill && free.fill !== taken.fill && type?.fill === free.fill,
  }
}

const checkedAt = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

type View = ReturnType<typeof snapshot>
function close(a: number, b: number) {
  return Math.abs(a - b) < 1
}

function verifyLegend(before: View, after: View) {
  const { free, taken } = before
  if (
    !free ||
    !taken ||
    free === taken ||
    free === before.dBox ||
    free === after.dBox ||
    free !== after.free ||
    taken !== after.taken
  )
    throw new Error('legend')
}

function grid({ rows, screen }: View, after: View) {
  const first = rows[0]!.cells
  if (first.length < 2 || first.length > 120) throw new Error('columns')
  const start = first[0]!.x
  const pitch = first[1]!.x - start
  if (
    pitch <= 0 ||
    screen.width <= 0 ||
    !close(screen.x, after.screen.x) ||
    !close(screen.width, after.screen.width)
  )
    throw new Error('screen')
  return { start, pitch, columns: first.length }
}

type Cell = View['rows'][number]['cells'][number]
function verifyPosition(cell: Cell, numbered: Cell, x: number, y: number) {
  if (
    !close(cell.x, x) ||
    !close(cell.y, y) ||
    !close(cell.x, numbered.x) ||
    !close(y, numbered.y) ||
    !close(cell.width, numbered.width)
  )
    throw new Error('geometry')
}

function availableDBox(before: View, after: View) {
  // The type symbol must also carry the availability legend's single fill.
  const { dBox } = before
  return dBox &&
    dBox === after.dBox &&
    before.dBoxAvailable &&
    after.dBoxAvailable
    ? dBox
    : undefined
}

function readPlace(
  cell: Cell,
  numbered: Cell,
  free: string,
  dBoxIcon?: string,
) {
  const dBox = cell.icon === dBoxIcon
  if (!dBox && cell.icon !== free) return null
  if (numbered.icon || !/^[1-9]\d{0,2}$/.test(numbered.number)) return null
  return { dBox, status: 'available' as const }
}

function normalize(before: View, after: View): SeatMap {
  verifyLegend(before, after)
  const count = before.rows.length
  if (!count || count !== after.rows.length || count > 80)
    throw new Error('legend')
  const { start, pitch, columns } = grid(before, after)
  const { free, taken, rows, screen } = before
  const dBoxIcon = availableDBox(before, after)
  let incomplete = false
  let dBoxCheck: SeatMap['dBoxCheck']
  const labels = new Set<string>()
  const names = new Set<string>()
  const physical = rows.map(({ name, cells }, r) => {
    const other = after.rows[r]!
    if (
      names.has(name) ||
      other.name !== name ||
      cells.length !== columns ||
      other.cells.length !== cells.length
    )
      throw new Error('row')
    names.add(name)
    const y = cells[0]!.y
    if (y >= screen.y || (r > 0 && rows[r - 1]!.cells[0]!.y >= y))
      throw new Error('orientation')
    return cells.map((cell, c) => {
      const numbered = other.cells[c]!
      verifyPosition(cell, numbered, start + c * pitch, y)
      const place = readPlace(cell, numbered, free, dBoxIcon)
      if (place) {
        const label = name + numbered.number
        if (labels.has(label)) throw new Error('duplicate')
        labels.add(label)
        return { label, ...place }
      }
      if (cell.icon === before.dBox)
        dBoxCheck = dBoxIcon ? 'number' : 'availability'
      if (uncertain(cell, numbered, taken)) incomplete = true
      return null
    })
  })
  return {
    checkedAt: checkedAt.format(new Date()),
    screenCenter: (screen.x - start) / pitch,
    screenWidth: screen.width / pitch,
    rows: physical.reverse(),
    incomplete,
    dBoxCheck: incomplete && !before.dBox ? 'type' : dBoxCheck,
  }
}

function uncertain(cell: Cell, numbered: Cell, taken: string) {
  return (
    (cell.icon && cell.icon !== taken) ||
    numbered.number ||
    cell.icon !== numbered.icon
  )
}

const fold = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
function matchesDay(value: string, expected: Screening) {
  const days =
    (Date.parse(expected.day) - Date.parse(expected.today)) / 86400000
  if (!Number.isInteger(days) || days < 0 || days >= 90) return false
  if (days === 0 && value === 'hoje') return true
  if (days === 1 && value === 'amanhã') return true
  const date = new Date(expected.day + 'T12:00:00Z')
  const weekday = [
    'domingo',
    'segunda',
    'terça',
    'quarta',
    'quinta',
    'sexta',
    'sábado',
  ][date.getUTCDay()]
  const month = 'jan fev mar abr mai jun jul ago set out nov dez'.split(' ')[
    date.getUTCMonth()
  ]
  return (
    value === weekday + ', ' + date.getUTCDate() + ' ' + month ||
    value === weekday + ', ' + expected.day.slice(8) + ' ' + month
  )
}

function verify(view: View, expected: Screening) {
  const fields = view.summary.map(fold)
  const [film, title, format, where, venue, room, when] = fields
  const cinema =
    expected.cinema === 'guarulhos'
      ? 'cinemark internacional shopping'
      : 'mooca plaza shopping'
  if (
    fields.length !== 7 ||
    film !== 'filme' ||
    where !== 'cinema, dia e horário' ||
    title !== fold(expected.title) ||
    room !== fold(expected.room) ||
    venue !== cinema
  )
    throw new Error('identity')
  verifyFeatures(format!, expected)
  verifyTime(when!, expected)
}

function verifyTime(when: string, expected: Screening) {
  const [day, time, ...rest] = when.split(' - ')
  if (
    rest.length ||
    time !== expected.time.replace(':', 'h') ||
    !matchesDay(day!, expected)
  )
    throw new Error('identity')
}

function verifyFeatures(format: string, expected: Screening) {
  const features = new Set(format.split(/, | - /))
  if (!expected.features.every((f) => features.has(fold(f))))
    throw new Error('identity')
  for (const group of [
    ['legendado', 'dublado', 'nacional'],
    ['2d', '3d'],
  ]) {
    if (group.filter((f) => features.has(f)).length > 1)
      throw new Error('identity')
  }
}

export async function readSeats(page: Page, expected: Screening) {
  const toggle = page
    .locator('p:visible')
    .filter({ hasText: /^(show numbers|mostrar números|exibir números)$/i })
  await toggle.first().waitFor()
  await page
    .locator('h2:visible')
    .filter({ hasText: /^filme$/i })
    .first()
    .waitFor()
  const before = await page.evaluate(snapshot)
  verify(before, expected)
  const label = toggle.locator('..').locator('label:visible')
  const input = label.locator('input[type=checkbox]')
  if (await input.isChecked()) throw new Error('already numbered')
  // A targeted checkbox activation cannot land on a seat if the grid moves.
  await input.evaluate((control: HTMLInputElement) => control.click())
  if (!(await input.isChecked())) throw new Error('toggle')
  const after = await page.evaluate(snapshot)
  verify(after, expected)
  return normalize(before, after)
}
