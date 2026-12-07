import { useId, type ComponentProps, type ReactNode } from 'react'
import {
  householdActionPath,
  type HouseholdNotice,
  type HouseholdRefusal,
} from '#/content/household-form'
import type { GroupStatsPage } from '#/platform/group-stats'
import type { HouseholdPage, HouseholdPerson } from '#/platform/households'
import { shortDate } from './dates'
import { HouseholdCollectionSection } from './household-collection'
import { HouseholdDefaultsSection } from './household-defaults'
import { HouseholdHistorySection } from './household-history'
import { HouseholdServicesSection } from './household-services'
import { HouseholdStatsSection } from './household-stats'
import { HouseholdShows } from './household-shows'
import { HouseholdListPanel } from './household-list'
import { HOUSEHOLDS } from './households.copy'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { FoldRow } from './kit/fold-row'
import { OwnerTag } from './kit/owner-tag'
import { Avatar } from './kit/person'
import { PostForm } from './kit/post-form'
import { Alert, Notice } from './kit/status'

// A Casa's page (#487, `/casas/<slug>`): its name, who is in it, and, at the
// bottom, renaming and deleting it. The page is the anchor the next tickets
// add sections to, each a section component of its own placed between the
// members and the bottom folds (see `HouseholdScreen`): Padrões (#489),
// Serviços (#494), Coleção (#656), Lista da Casa (#502), Continuar
// assistindo (#526), Sessões (#492) and Estatísticas (#626). On a phone the
// page was one long column (#938): Serviços, Coleção and Estatísticas,
// set once and seldom looked at, start folded; Quem está and Queremos ver
// stay open.

const page = HOUSEHOLDS.page

const option = buttonVariants({ variant: 'option', className: 'self-start' })

/** A form of the page, with its `acao`: `children` see whether it posts. */
function ActionForm({
  slug,
  action,
  label,
  className,
  children,
}: {
  slug: string
  action: 'renomear' | 'por' | 'tirar' | 'excluir'
  label: string
  className?: string
  children: (busy: boolean) => ReactNode
}) {
  return (
    <PostForm
      action={householdActionPath(slug)}
      label={label}
      className={className}
    >
      {(busy) => (
        <>
          <input type="hidden" name="acao" value={action} />
          {children(busy)}
        </>
      )}
    </PostForm>
  )
}

/** A section of the page: a card with its title. */
function Section({
  id,
  title,
  children,
}: {
  id: string
  title: string
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-lg rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id={id} className="font-display text-title">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** The initial her avatar shows. */
const initialOf = (name: string) => name.trim().charAt(0).toUpperCase()

/** A member: her avatar and name, DONO when she is one, and "Tirar", but
 * for the last Dono, who stays (the engine refuses it too). */
function MemberRow({
  slug,
  member,
  color,
  self,
  last,
}: {
  slug: string
  member: HouseholdPerson
  color: number
  self: boolean
  last: boolean
}) {
  return (
    <li className="flex min-h-touch flex-wrap items-center justify-between gap-sm border-rule py-xs not-first:border-t">
      <span className="flex min-w-0 flex-wrap items-center gap-sm">
        <Avatar
          person={{ color, initial: initialOf(member.name), name: member.name }}
        />
        <span className="font-display text-row-title">{member.name}</span>
        {member.owner && <OwnerTag />}
        {(self || last) && (
          <span className="text-meta text-ink-2">
            {[self ? page.you : null, last ? page.lastOwner : null]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </span>
      {!last && (
        <ActionForm
          slug={slug}
          action="tirar"
          label={page.removeLabel(member.name)}
        >
          {(busy) => (
            <>
              <input type="hidden" name="pessoa" value={member.person} />
              <button
                type="submit"
                disabled={busy}
                aria-label={busy ? undefined : page.removeLabel(member.name)}
                className={buttonVariants({ variant: 'option' })}
              >
                {busy ? page.removing : page.remove}
              </button>
            </>
          )}
        </ActionForm>
      )}
    </li>
  )
}

type MembersProps = {
  household: HouseholdPage
  self: string
}

/** Who is in the Casa, and the form that puts one more in. */
function Members({ household, self }: MembersProps) {
  const owners = household.members.filter((m) => m.owner).length
  const field = useId()
  return (
    <Section id="membros" title={page.members}>
      <ul className="flex flex-col">
        {household.members.map((member, i) => (
          <MemberRow
            key={member.person}
            slug={household.household}
            member={member}
            color={i + 1}
            self={member.person === self}
            last={member.owner && owners === 1}
          />
        ))}
      </ul>
      {household.others.length === 0 ? (
        <p className="text-meta text-ink-2">{page.everyone}</p>
      ) : (
        <ActionForm
          slug={household.household}
          action="por"
          label={page.add}
          className="flex flex-wrap items-end gap-md border-t border-dashed border-rule pt-lg"
        >
          {(busy) => (
            <>
              <label htmlFor={field} className="flex flex-1 flex-col gap-xs">
                <span className="font-display text-field-label">
                  {page.addLabel}
                </span>
                {/* No one by default (#938): the first was a guest a tap
                    on "Pôr na Casa" put in without a choice. */}
                <select
                  id={field}
                  name="pessoa"
                  required
                  defaultValue=""
                  className={`${FIELD} w-full`}
                >
                  <option value="" disabled>
                    {page.choose}
                  </option>
                  {household.others.map((p) => (
                    <option key={p.person} value={p.person}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy} className={option}>
                {busy ? page.adding : page.add}
              </button>
            </>
          )}
        </ActionForm>
      )}
    </Section>
  )
}

/** "Excluir a Casa", folded, with what it takes away. */
function DeleteRow({ household }: { household: HouseholdPage }) {
  return (
    <FoldRow id="excluir" summary={page.delete}>
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {page.deleteLead}
      </p>
      <ActionForm
        slug={household.household}
        action="excluir"
        label={page.delete}
      >
        {(busy) => (
          <button
            type="submit"
            disabled={busy}
            className={buttonVariants({
              variant: 'commit',
              className: 'self-start',
            })}
          >
            {busy ? page.deleting : page.deleteConfirm(household.name)}
          </button>
        )}
      </ActionForm>
    </FoldRow>
  )
}

/** Renaming and deleting, folded at the bottom: rare, and the delete asks
 * first. The rename fold opens when its name came back refused. */
function Manage({
  household,
  refusal,
}: {
  household: HouseholdPage
  refusal?: HouseholdRefusal
}) {
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  const problem = useId()
  return (
    <div className="flex flex-col">
      <FoldRow id="renomear" summary={page.rename} open={nameRefused}>
        <ActionForm
          slug={household.household}
          action="renomear"
          label={page.rename}
          className="flex flex-col gap-md"
        >
          {(busy) => (
            <>
              <FieldLabel
                label={page.renameField}
                error={
                  nameRefused
                    ? { id: problem, text: HOUSEHOLDS.refusals[refusal] }
                    : undefined
                }
              >
                <input
                  type="text"
                  name="nome"
                  required
                  maxLength={60}
                  defaultValue={household.name}
                  autoComplete="off"
                  aria-invalid={nameRefused || undefined}
                  aria-describedby={nameRefused ? problem : undefined}
                  className={`${FIELD} w-full`}
                />
              </FieldLabel>
              <button
                type="submit"
                disabled={busy}
                className={buttonVariants({
                  variant: 'commit',
                  className: 'self-start',
                })}
              >
                {busy ? page.renaming : page.renameSubmit}
              </button>
            </>
          )}
        </ActionForm>
      </FoldRow>
      <DeleteRow household={household} />
    </div>
  )
}

type HouseholdScreenProps = {
  household: HouseholdPage | null
  self: string
  notice?: HouseholdNotice
  refusal?: HouseholdRefusal
  /** The Padrões' Climas and what their form heard back (#489). */
  defaults?: Omit<
    ComponentProps<typeof HouseholdDefaultsSection>,
    'slug' | 'defaults' | 'hasServices'
  >
  /** The Coleção and what its forms heard back (#656). */
  collection?: Omit<
    ComponentProps<typeof HouseholdCollectionSection>,
    'household'
  >
  /** The Lista da Casa's section (#502), which its route reads apart. */
  list?: Omit<Parameters<typeof HouseholdListPanel>[0], 'household'>
  /** Its Estatísticas (#626), which its route reads apart; null when they
   * did not open. */
  stats?: GroupStatsPage | null
  /** Where the Casa stopped in each show (#526), which its route reads
   * apart; absent when the engine cannot say. */
  shows?: ComponentProps<typeof HouseholdShows>
}

/** The Casa's name, who made it and when, and what its last form heard
 * back. */
function HouseholdHead({
  household,
  notice,
  refusal,
}: {
  household: HouseholdPage
  notice?: HouseholdNotice
  refusal?: HouseholdRefusal
}) {
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  return (
    <>
      <div className="flex flex-col gap-xs">
        <h1 className="font-display text-page-title text-balance">
          {household.name}
        </h1>
        <p className="text-meta text-ink-2">
          {page.meta(
            household.members.length,
            household.createdBy,
            shortDate(household.createdOn),
          )}
        </p>
      </div>
      {notice && <Notice>{HOUSEHOLDS.notices[notice]}</Notice>}
      {refusal && !nameRefused && <Alert>{HOUSEHOLDS.refusals[refusal]}</Alert>}
    </>
  )
}

/** The Casa's page. `household` is null when the engine cannot run on this
 * server; `self` is the logged-in Dono's Pessoa. */
export function HouseholdScreen({
  household,
  self,
  notice,
  refusal,
  defaults,
  collection,
  list,
  stats,
  shows,
}: HouseholdScreenProps) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-2xl px-2xl py-3xl">
      <a href="/casas" className={option}>
        {page.back}
      </a>
      {household === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : (
        <>
          <HouseholdHead
            household={household}
            notice={notice}
            refusal={refusal}
          />
          <Members household={household} self={self} />
          {defaults && (
            <HouseholdDefaultsSection
              slug={household.household}
              defaults={household.defaults}
              hasServices={household.services.chosen.length > 0}
              {...defaults}
            />
          )}
          <HouseholdServicesSection
            household={household.household}
            services={household.services}
            open={
              notice === 'servicos' ||
              refusal === 'servico' ||
              refusal === 'servicos-fora'
            }
          />
          {collection && (
            <HouseholdCollectionSection
              household={household.household}
              {...collection}
            />
          )}
          {list && (
            <HouseholdListPanel household={household.household} {...list} />
          )}
          {shows && <HouseholdShows {...shows} />}
          <HouseholdHistorySection
            household={household.household}
            history={household.history}
          />
          {stats !== undefined && <HouseholdStatsSection stats={stats} />}
          <Manage household={household} refusal={refusal} />
        </>
      )}
    </main>
  )
}
