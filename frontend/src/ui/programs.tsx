import { programsSubmit } from '#/content/taste-mutations'
import { MutationForm } from '#/ui/post-form'
import type { ReactNode } from 'react'
import {
  PROGRAM_SAVE_REFUSALS,
  PROGRAMS_ACTION,
  type ProgramAnswer,
  type ProgramSaveRefusal,
} from '#/content/programs'
import type { MyPrograms } from '#/platform/programs'
import type { SessionPreset } from '#/platform/sessions'
import { PresetFieldsForm } from './preset-fields-form'
import { presetSummary } from './preset-summary'
import { formButtonClass } from './ds/button-class'
import { useMutationSubmit } from './mutation-submit'
import { InlineIcon as Icon } from './ds/icons'
import { buttonClass } from './ds/button-class'
import { Panel } from './ds/panel'
import {
  Alert,
  Item,
  Items,
  Meta,
  PlainNotice,
  Submit,
  ActionTextField,
} from './person-parts'
import { PROGRAM_ANSWERS, PROGRAM_DONE, PROGRAMS } from './programs.copy'

// A Dono's Programas (#635): "Salvar como Programa" in the session forms,
// and Meu gosto's list, where each is edited or taken out. The list has
// the ones the app comes with too (#1154): editing one makes her version
// of it, and "Restaurar padrões" brings them back as they came; only her
// own have Excluir (#1364).

const isSaveRefusal = (value: unknown): value is ProgramSaveRefusal =>
  (PROGRAM_SAVE_REFUSALS as readonly unknown[]).includes(value)

/** "Salvar como Programa", the last chip of a session form's Programas
 * and Climas (#1157): it opens its small form in place, the name and its
 * button, which posts the form with `salvar-programa=sim`. A native
 * disclosure, so it opens before the JavaScript. Open, and the name
 * marked, when the form came back refused for it (`refusal`); open with a
 * notice once `saved`. */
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
    <details
      id="salvar-programa"
      open={saved || refused !== undefined}
      className="scroll-mt-2xl open:basis-full"
    >
      <summary
        className={formButtonClass({
          variant: 'option',
          className:
            'w-fit list-none gap-sm [&::-webkit-details-marker]:hidden',
        })}
      >
        <Icon
          name="chevron"
          className="size-4 shrink-0 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
        />
        {save.summary}
      </summary>
      <div className="mt-sm flex flex-col gap-md rounded-field border border-rule p-xl">
        {saved && <PlainNotice>{save.saved}</PlainNotice>}
        <p className="text-meta text-ink-2">{save.lead}</p>
        <ActionTextField
          name="programa-nome"
          label={save.name}
          hint={save.nameHint}
          refusal={refused && PROGRAMS.refusals[refused]}
        />
        <Submit name="salvar-programa" value="sim" disabled={busy}>
          {save.submit}
        </Submit>
      </div>
    </details>
  )
}

/** A form of Meu gosto's list: a plain POST, by `fetch` once the
 * JavaScript is in. */
function ProgramForm({
  values,
  label,
  className,
  children,
}: {
  label: string
  className?: string
  values: Record<string, string>
  children: (busy: boolean) => ReactNode
}) {
  const { onSubmit, busy } = useMutationSubmit()
  return (
    <MutationForm
      submit={programsSubmit}
      values={values}

      action={PROGRAMS_ACTION}
      aria-label={label}
      onSubmit={onSubmit}
      className={className}
    >
      {children(busy !== null)}
    </MutationForm>
  )
}

/** "Editar": the name and what the Programa marks, the fields of a Casa's
 * Padrões. `id` leads the form's ids. */
function Edit({
  id,
  program,
  choices,
}: {
  id: string
  program: SessionPreset
  choices: MyPrograms['choices']
}) {
  const { list } = PROGRAMS
  return (
    // A plain button that opens the form under it (#1364): drawn as a
    // field with a chevron, it read as a select.
    <details>
      <summary
        className={buttonClass({
          variant: 'secondary',
          className: 'w-fit list-none [&::-webkit-details-marker]:hidden',
        })}
      >
        {list.edit}
      </summary>
      <div className="mt-sm rounded-field border border-rule p-xl">
        <PresetFieldsForm
          mutation={programsSubmit}
          values={{ acao: 'editar', anterior: program.name }}
          id={id}
          action={PROGRAMS_ACTION}
          label={list.editLabel(program.name)}
          defaults={program.fields}
          choices={choices}
          submit={{ idle: list.editSubmit, busy: list.editSubmitting }}
        >
          <ActionTextField
            name="nome"
            label={list.name}
            hint={PROGRAMS.save.nameHint}
            defaultValue={program.name}
            required
          />
        </PresetFieldsForm>
      </div>
    </details>
  )
}

function Remove({ name }: { name: string }) {
  const { list } = PROGRAMS
  return (
    <ProgramForm
      values={{ acao: 'tirar', nome: name }}
      label={list.removeLabel(name)}
      className="shrink-0"
    >
      {(busy) => (
        <>
          {/* The danger outline (#1364): it takes the Programa away. */}
          <button
            type="submit"
            disabled={busy}
            aria-label={list.removeLabel(name)}
            className={buttonClass({ variant: 'danger' })}
          >
            {list.remove}
          </button>
        </>
      )}
    </ProgramForm>
  )
}

/** What the last post did, over the list. */
function Answer({ answer }: { answer?: ProgramAnswer }) {
  if (answer === undefined) return null
  return PROGRAM_DONE.has(answer) ? (
    <PlainNotice>{PROGRAM_ANSWERS[answer]}</PlainNotice>
  ) : (
    <Alert>{PROGRAM_ANSWERS[answer]}</Alert>
  )
}

/** "Restaurar padrões": the fixed ones back as they came. */
function Restore() {
  const { list } = PROGRAMS
  return (
    <ProgramForm
      values={{ acao: 'restaurar' }}
      label={list.restore}
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <p className="text-meta text-ink-2">{list.restoreLead}</p>

          <Submit disabled={busy}>{list.restore}</Submit>
        </>
      )}
    </ProgramForm>
  )
}

/** Whose a Programa is: the app's, the app's as she changed it, or hers
 * (which says nothing). */
const ownerOf = (program: SessionPreset) => {
  if (!program.own) return PROGRAMS.list.fixed
  return program.overrides ? PROGRAMS.list.changed : null
}

/** Only a Programa she made has Excluir (#1364): one of the app's, changed
 * or not, goes back by "Restaurar padrões", never away. */
const removable = (program: SessionPreset) =>
  program.own && program.overrides !== true

/** Meu gosto's "Programas": the ones she sees, the app's and hers, each
 * with what it marks, "Editar" and, on hers, "Excluir", and "Restaurar padrões"
 * once she changed one of the app's. `programs` is null when the engine
 * cannot run here: no section then. `answer`: what the last post did
 * (`?programa=`). */
export function ProgramList({
  programs: mine,
  answer,
}: {
  programs: MyPrograms | null
  answer?: ProgramAnswer
}) {
  const { list } = PROGRAMS
  if (mine === null) return null
  const { programs, changed, choices } = mine
  return (
    <Panel id="programas" title={list.title} lead={list.lead}>
      <Answer answer={answer} />
      <Items empty={list.empty}>
        {programs.map((program, index) => (
          <Item
            key={program.name}
            actions={removable(program) && <Remove name={program.name} />}
          >
            <span className="font-semibold">{program.name}</span>
            <Meta
              parts={[
                ownerOf(program),
                presetSummary(program.fields, choices.sliders),
              ]}
            />
            <Edit
              id={`programa-${index}`}
              program={program}
              choices={choices}
            />
          </Item>
        ))}
      </Items>
      {changed && <Restore />}
    </Panel>
  )
}
