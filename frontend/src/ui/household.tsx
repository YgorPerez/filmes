import { householdActionSubmit } from '#/content/household-mutations'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { personColors } from '@filmes/engine/person-colors'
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
import { buttonClass } from './ds/button-class'
import { RemoveFold } from './remove-fold'
import { RowMenu } from './ds/row-menu'
import { Icon } from './ds/icons'
import { Screen } from './ds/screen'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { FoldRow } from './ds/fold-row'
import { OwnerTag } from './owner-tag'
import { Avatar } from './ds/avatar'
import { ValidatedForm } from './post-form'
import { Alert, PlainNotice } from './ds/status'
import { BusyLabel } from './ds/busy-label'

// A Casa's page (#487, `/casas/<slug>`): its name, who is in it, and, at the
// bottom, renaming and deleting it. The page is the anchor the next tickets
// add sections to, each a section component of its own placed between the
// members and the bottom folds (see `HouseholdScreen`): Padrões (#489),
// Serviços (#494), Coleção (#656), Lista da Casa (#502), Continuar
// assistindo (#526), Sessões (#492) and Estatísticas (#626). Serviços,
// Coleção and Estatísticas fold (#938), but start open (#1044): folded,
// each was a hidden third tap. Renomear and Excluir stay folded at the
// bottom: Excluir's fold is its confirmation.

const page = HOUSEHOLDS.page

const option = buttonClass({ variant: 'secondary', className: 'self-start' })

/** A form of the page, with its `acao`: `children` see whether it posts. */
function ActionForm({
  values,
  slug,
  action,
  label,
  className,
  children,
}: {
  values?: Record<string, string | undefined>
  slug: string
  action: 'renomear' | 'por' | 'tirar' | 'excluir'
  label: string
  className?: string
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={householdActionSubmit}
      values={{ ...values, acao: action }}
      action={householdActionPath(slug)}
      label={label}
      className={className}
    >
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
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
 * for the last Dono, who stays (the engine refuses it too). Herself:
 * "Sair da Casa", which says what it does and asks first (#1044). */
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
      {!last && self && <LeaveRow slug={slug} member={member} />}
      {!last && !self && (
        <RemoveFold label={page.remove} what={member.name}>
          <ActionForm
            values={{ pessoa: member.person }}
            slug={slug}
            action="tirar"
            label={page.removeLabel(member.name)}
          >
            {(busy) => (
              <>
                <button
                  type="submit"
                  disabled={busy}
                  // Takes her out of the Casa: the confirmation is the
                  // danger step, the row's Tirar is quiet (#1428).
                  className={buttonClass({ variant: 'danger' })}
                >
                  <BusyLabel
                    busy={busy}
                    label={page.removeLabel(member.name)}
                    pending={page.removing}
                  />
                </button>
              </>
            )}
          </ActionForm>
        </RemoveFold>
      )}
    </li>
  )
}

/** Leaving the Casa: a fold that says what leaving does, with the
 * button that leaves in it. */
function LeaveRow({ slug, member }: { slug: string; member: HouseholdPerson }) {
  return (
    <details className="w-full">
      <summary
        className={buttonClass({
          variant: 'danger',
          className: 'ml-auto w-fit cursor-pointer list-none',
        })}
      >
        {page.leave}
      </summary>
      <ActionForm
        values={{ pessoa: member.person }}
        slug={slug}
        action="tirar"
        label={page.leave}
        className="flex flex-col items-start gap-sm pt-sm"
      >
        {(busy) => (
          <>
            <p className="text-meta text-pretty text-ink-2">{page.leaveLead}</p>

            <button
              type="submit"
              disabled={busy}
              className={buttonClass({ variant: 'danger' })}
            >
              <BusyLabel
                busy={busy}
                label={page.leaveConfirm}
                pending={page.removing}
              />
            </button>
          </>
        )}
      </ActionForm>
    </details>
  )
}

type MembersProps = {
  household: HouseholdPage
  self: string
}

/** Who is in the Casa, and the form that puts one more in. */
function Members({ household, self }: MembersProps) {
  const owners = household.members.filter((m) => m.owner).length
  const colors = personColors(household.members.map((m) => m.person))
  return (
    <Section id="membros" title={page.members}>
      <ul className="flex flex-col">
        {household.members.map((member) => (
          <MemberRow
            key={member.person}
            slug={household.household}
            member={member}
            color={colors.get(member.person) ?? 1}
            self={member.person === self}
            last={member.owner && owners === 1}
          />
        ))}
      </ul>
      {household.others.length === 0 ? (
        <p className="text-meta text-ink-2">{page.everyone}</p>
      ) : (
        <AddMember household={household} />
      )}
    </Section>
  )
}

/** "Pôr na Casa": whom, among the Pessoas not in it. */
function AddMember({ household }: { household: HouseholdPage }) {
  const field = useId()
  return (
    <ActionForm
      slug={household.household}
      action="por"
      label={page.add}
      className="flex flex-wrap items-end gap-md border-t border-rule pt-lg"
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
            <BusyLabel busy={busy} label={page.add} pending={page.adding} />
          </button>
        </>
      )}
    </ActionForm>
  )
}

/** "Excluir a Casa", folded, with what it takes away. */
function DeleteRow({ household }: { household: HouseholdPage }) {
  return (
    <FoldRow id="excluir" name="casa-gerir" summary={page.delete}>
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
            // Deletes the Casa: danger and its bin (#1366).
            className={buttonClass({
              variant: 'danger',
              className: 'self-start',
            })}
          >
            <Icon name="trash" size={20} className="shrink-0" />
            <BusyLabel
              busy={busy}
              label={page.deleteConfirm(household.name)}
              pending={page.deleting}
            />
          </button>
        )}
      </ActionForm>
    </FoldRow>
  )
}

/** Renaming and deleting, in the ⋯ of the head: rare, and the delete
 * asks first. The menu and the rename fold open when its name came back
 * refused. */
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
    <RowMenu
      label={page.menu}
      open={nameRefused}
      panelClassName="w-72 max-w-[calc(100vw-2rem)] px-3"
    >
      <FoldRow
        id="renomear"
        name="casa-gerir"
        summary={page.rename}
        open={nameRefused}
        rule={false}
      >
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
                className={buttonClass({
                  variant: 'secondary',
                  className: 'self-start',
                })}
              >
                <BusyLabel
                  busy={busy}
                  label={page.renameSubmit}
                  pending={page.renaming}
                />
              </button>
            </>
          )}
        </ActionForm>
      </FoldRow>
      <DeleteRow household={household} />
    </RowMenu>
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

/** What the Casa's last form heard back (the name and the rest are the
 * screen's head). */
function HouseholdHead({
  notice,
  refusal,
}: {
  notice?: HouseholdNotice
  refusal?: HouseholdRefusal
}) {
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  return (
    <>
      {notice && <PlainNotice>{HOUSEHOLDS.notices[notice]}</PlainNotice>}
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
    <Screen
      title={household === null ? HOUSEHOLDS.title : household.name}
      lead={
        household === null
          ? undefined
          : page.meta(
              household.members.length,
              household.createdBy,
              shortDate(household.createdOn),
            )
      }
      back={{ href: '/casas', label: page.back }}
      actions={
        household === null ? undefined : (
          <Manage household={household} refusal={refusal} />
        )
      }
    >
      {household === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : (
        <>
          <HouseholdHead notice={notice} refusal={refusal} />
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
        </>
      )}
    </Screen>
  )
}
