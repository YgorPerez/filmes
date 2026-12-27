import { calendar } from './cinemark-programming.ts'
import type { SeatMap } from '@filmes/finder/cinema-schedules'
import type { Page } from 'playwright'

export type ExpectedShowtime = {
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
// Keep DOM helpers in the page via a Playwright handle. Each snapshot
// still reads all labels, geometry and legend in one evaluation.
function mapTools() {
  class PageFailure extends Error {}
  const visible = (node: Element) =>
    node.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
    }) &&
    node.getBoundingClientRect().width > 0 &&
    node.getBoundingClientRect().height > 0
  const one = (selector: string, label: RegExp) => {
    const hits = [...document.querySelectorAll(selector)].filter(
      (e) => visible(e) && label.test(e.textContent?.trim() ?? ''),
    )
    if (hits.length !== 1) throw new PageFailure('ambiguous page')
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
      throw new PageFailure('ambiguous symbol')
    const svg = icons[0]!
    const fills = Array.from(
      svg.children,
      (child) => getComputedStyle(child).fill,
    )
    const fill = fills.length === 1 ? fills[0]! : ''
    return { symbol: svg.outerHTML + fills.join(','), fill }
  }
  const seatType = () => {
    const types = [...document.querySelectorAll('p')].filter(
      (p) => visible(p) && /^D-BOX$/i.test(p.innerText.trim()),
    )
    if (types.length !== 1) return
    const legend = types[0]!.parentElement!.parentElement!
    const icons = legend.querySelectorAll('svg')
    if (icons.length === 1 && visible(icons[0]!)) return icon(legend)
  }
  return { visible, one, box, icon, seatType, PageFailure }
}
function snapshot(tools: ReturnType<typeof mapTools>) {
  const { visible, one, box, icon, seatType, PageFailure } = tools
  try {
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
      if (!visible(cell)) throw new PageFailure('hidden cell')
      const labels = [...cell.querySelectorAll('p')]
        .filter(visible)
        .map((p) => p.innerText.trim())
      const number = labels.length === 1 ? labels[0]! : ''
      return { ...box(cell), icon: icon(cell).symbol, number, labels }
    }
    const rows = Array.from(grid.children).flatMap((row) => {
      const cells = Array.from(row.children)
      const letter = cells.pop()?.querySelector('p')
      if (!letter && !row.querySelector('svg') && !row.textContent?.trim())
        return []
      if (
        !letter ||
        !visible(letter) ||
        !/^[A-Z]$/.test(letter.innerText.trim())
      )
        throw new PageFailure('unlabeled row')
      return { name: letter.innerText.trim(), cells: cells.map(readCell) }
    })
    const free = icon(
      one('p', /^(available|disponível|livre)$/i).parentElement!,
    )
    const taken = icon(
      one('p', /^(unavailable|indisponível|ocupado)$/i).parentElement!,
    )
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
  } catch (error) {
    // Playwright adds stack traces to exceptions crossing the page boundary.
    return { failure: error instanceof PageFailure ? error.message : 'unknown' }
  }
}
async function readView(page: Page) {
  const tools = await page.evaluateHandle(mapTools)
  const view = await tools.evaluate(snapshot)
  await tools.dispose()
  if ('failure' in view) throw new Error(view.failure)
  return view
}

const checkedAt = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

type View = Awaited<ReturnType<typeof readView>>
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

function verifyNumbers(cells: Cell[]) {
  const numbers = new Set<string>()
  for (const number of cells.flatMap((cell) => cell.labels)) {
    if (!/^[1-9]\d{0,2}$/.test(number)) continue
    if (numbers.has(number)) throw new Error('duplicate')
    numbers.add(number)
  }
}

type Checks = Pick<SeatMap, 'dBoxCheck' | 'unreadableNumbers' | 'incomplete'>
function noteUnverified(
  checks: Checks,
  cell: Cell,
  numbered: Cell,
  before: View,
  dBoxIcon?: string,
) {
  if (!uncertain(cell, numbered, before.taken)) return
  checks.incomplete = true
  if (cell.icon === before.free) checks.unreadableNumbers = true
  else if (cell.icon === before.dBox)
    checks.dBoxCheck = dBoxIcon ? 'number' : 'availability'
  else if (!before.dBox && cell.icon && cell.icon !== before.taken)
    checks.dBoxCheck = 'type'
}

function normalize(before: View, after: View): SeatMap {
  verifyLegend(before, after)
  const count = before.rows.length
  if (!count || count !== after.rows.length || count > 80)
    throw new Error('legend')
  const { start, pitch, columns } = grid(before, after)
  const { free, rows, screen } = before
  const dBoxIcon = availableDBox(before, after)
  const checks: Checks = { incomplete: false }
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
    verifyNumbers(other.cells)
    const y = cells[0]!.y
    if (y >= screen.y || (r > 0 && rows[r - 1]!.cells[0]!.y >= y))
      throw new Error('orientation')
    return cells.map((cell, c) => {
      const numbered = other.cells[c]!
      verifyPosition(cell, numbered, start + c * pitch, y)
      const place = readPlace(cell, numbered, free, dBoxIcon)
      if (place) return { label: name + numbered.number, ...place }
      noteUnverified(checks, cell, numbered, before, dBoxIcon)
      return null
    })
  })
  return {
    checkedAt: checkedAt.format(new Date()),
    screenCenter: (screen.x - start) / pitch,
    screenWidth: screen.width / pitch,
    rows: physical.reverse(),
    ...checks,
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
function matchesDay(value: string, expected: ExpectedShowtime) {
  const { days, day, weekday, month } = calendar(expected)
  if (days === 0 && value === 'hoje') return true
  if (days === 1 && value === 'amanhã') return true
  return [day, String(Number(day))].some(
    (d) => value === fold(weekday + ', ' + d + ' ' + month),
  )
}

function verify(view: View, expected: ExpectedShowtime) {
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

function verifyTime(when: string, expected: ExpectedShowtime) {
  const [day, time, ...rest] = when.split(' - ')
  if (
    rest.length ||
    time !== expected.time.replace(':', 'h') ||
    !matchesDay(day!, expected)
  )
    throw new Error('identity')
}

function verifyFeatures(format: string, expected: ExpectedShowtime) {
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

export async function readSeats(page: Page, expected: ExpectedShowtime) {
  const toggle = page
    .locator('p:visible')
    .filter({ hasText: /^(show numbers|mostrar números|exibir números)$/i })
  await toggle.first().waitFor()
  await page
    .locator('h2:visible')
    .filter({ hasText: /^filme$/i })
    .first()
    .waitFor()
  const before = await readView(page)
  verify(before, expected)
  const label = toggle.locator('..').locator('label:visible')
  const input = label.locator('input[type=checkbox]')
  if (await input.isChecked()) throw new Error('already numbered')
  // A targeted checkbox activation cannot land on a seat if the grid moves.
  await input.evaluate((control: HTMLInputElement) => control.click())
  if (!(await input.isChecked())) throw new Error('toggle')
  const after = await readView(page)
  verify(after, expected)
  return normalize(before, after)
}
