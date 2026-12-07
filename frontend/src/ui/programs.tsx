import type { ReactNode } from 'react'
import {
  PROGRAM_SAVE_REFUSALS,
  PROGRAMS_ACTION,
  type ProgramAnswer,
  type ProgramSaveRefusal,
} from '#/content/programs'
import type { SessionPreset } from '#/platform/sessions'
import { presetSummary } from './preset-summary'
import { useFetchForm } from './kit/fetch-form'
import { Panel } from './ds/panel'
import {
  Alert,
  Disclosure,
  Item,
  Items,
  Meta,
  Notice,
  Submit,
  TextField,
} from './person-parts'
import { PROGRAM_ANSWERS, PROGRAM_DONE, PROGRAMS } from './programs.copy'

// A Dono's own Programas (#635): "Salvar como Programa" in the session
// forms, and Meu gosto's list, where each is renamed or taken out.

const isSaveRefusal = (value: unknown): value is ProgramSaveRefusal =>
  (PROGRAM_SAVE_REFUSALS as readonly unknown[]).includes(value)

/** "Salvar como Programa", folded under a session form: the name and its
 * button, which posts the form with `salvar-programa=sim`. Open, and the
 * name marked, when the form came back refused for it (`refusal`); open
 * with a notice once `saved`. */
export function SaveProgram({
  refusal,
  saved = false,
  busy = false,
}: {
  refusal?: string
  saved?: boolean
  busy?: boolean
}) {
  const { save } = PROGRAMS
  const refused = isSaveRefusal(refusal) ? refusal : undefined
  return (
    <Disclosure
      id="salvar-programa"
      summary={save.summary}
      open={saved || refused !== undefined}
    >
      <div className="flex flex-col gap-md">
        {saved && <Notice>{save.saved}</Notice>}
        <p className="text-meta text-ink-2">{save.lead}</p>
        <TextField
          name="programa-nome"
          label={save.name}
          hint={save.nameHint}
          refusal={refused && PROGRAMS.refusals[refused]}
        />
        <Submit name="salvar-programa" value="sim" disabled={busy}>
          {save.submit}
        </Submit>
      </div>
    </Disclosure>
  )
}

/** A form of Meu gosto's list: a plain POST, by `fetch` once the
 * JavaScript is in. */
function ProgramForm({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: (busy: boolean) => ReactNode
}) {
  const { onSubmit, busy } = useFetchForm()
  return (
    <form
      method="post"
      action={PROGRAMS_ACTION}
      aria-label={label}
      onSubmit={onSubmit}
      className={className}
    >
      {children(busy !== null)}
    </form>
  )
}

function Rename({ name }: { name: string }) {
  const { list } = PROGRAMS
  return (
    <Disclosure summary={list.rename}>
      <ProgramForm
        label={list.renameLabel(name)}
        className="flex flex-col gap-md"
      >
        {(busy) => (
          <>
            <input type="hidden" name="acao" value="renomear" />
            <input type="hidden" name="anterior" value={name} />
            <TextField
              name="nome"
              label={list.newName}
              hint={PROGRAMS.save.nameHint}
              defaultValue={name}
              required
            />
            <Submit disabled={busy}>{list.renameSubmit}</Submit>
          </>
        )}
      </ProgramForm>
    </Disclosure>
  )
}

function Remove({ name }: { name: string }) {
  const { list } = PROGRAMS
  return (
    <ProgramForm label={list.removeLabel(name)} className="shrink-0">
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="tirar" />
          <input type="hidden" name="nome" value={name} />
          <Submit disabled={busy} aria-label={list.removeLabel(name)}>
            {list.remove}
          </Submit>
        </>
      )}
    </ProgramForm>
  )
}

/** What the last post did, over the list. */
function Answer({ answer }: { answer?: ProgramAnswer }) {
  if (answer === undefined) return null
  return PROGRAM_DONE.has(answer) ? (
    <Notice>{PROGRAM_ANSWERS[answer]}</Notice>
  ) : (
    <Alert>{PROGRAM_ANSWERS[answer]}</Alert>
  )
}

/** Meu gosto's "Programas": hers, each with what it marks, "Renomear" and
 * "Tirar". `programs` is null when the engine cannot run here: no
 * section then. `answer`: what the last post did (`?programa=`). */
export function ProgramList({
  programs,
  answer,
}: {
  programs: readonly SessionPreset[] | null
  answer?: ProgramAnswer
}) {
  const { list } = PROGRAMS
  if (programs === null) return null
  return (
    <Panel id="programas" title={list.title} lead={list.lead}>
      <Answer answer={answer} />
      <Items empty={list.empty}>
        {programs.map((program) => (
          <Item key={program.name} actions={<Remove name={program.name} />}>
            <span className="font-semibold">{program.name}</span>
            <Meta parts={[presetSummary(program.fields)]} />
            <Rename name={program.name} />
          </Item>
        ))}
      </Items>
    </Panel>
  )
}
