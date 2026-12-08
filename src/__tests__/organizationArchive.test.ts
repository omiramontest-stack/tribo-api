/**
 * Tests — archivar y restaurar negocios (soft delete).
 *
 * - Solo el dueño archiva, confirmando con el nombre; un pagador con negocios incluidos no.
 * - La suscripción de Stripe deja de renovarse antes de archivar; si Stripe falla no se
 *   archiva y si la base falla se revierte Stripe.
 * - Restaurar: solo el dueño, dentro de la gracia, con cupo en el plan del pagador; la
 *   suscripción vuelve a renovarse si aún no terminó.
 * - Un token de un negocio archivado ya no permite operarlo.
 */
import { describe, it, expect, mock } from 'bun:test'
import {
  ARCHIVE_GRACE_DAYS, canSelfRestore, cleanArchiveReason, daysLeftToRestore, matchesConfirmationName,
  MAX_ARCHIVE_REASON_LENGTH, type OrganizationArchive,
} from '../domain/organization/archive.js'
import { renewableStripeSubscriptionId, type Subscription } from '../domain/billing/entities/Subscription.js'
import { ArchiveOrganizationUseCase } from '../application/organization/useCases/ArchiveOrganizationUseCase.js'
import { RestoreOrganizationUseCase } from '../application/organization/useCases/RestoreOrganizationUseCase.js'
import { GetArchivedOrganizationsUseCase } from '../application/organization/useCases/GetArchivedOrganizationsUseCase.js'
import { requireOrgContext } from '../http/middlewares/authenticate.js'
import type { MemberRole } from '../domain/organization/entities/OrganizationMember.js'
import type { SharedPlanSummary } from '../domain/billing/sharedPlan.js'

const DAY_MS = 86_400_000
const NOW = new Date('2026-12-08T12:00:00Z')
const ORG = { id: 'org-1', name: 'Café Luna' }
const STRIPE_SUB = 'sub_stripe_1'

function subscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 's1', organizationId: ORG.id, planId: 'plan-base', status: 'active', trialEndsAt: null,
    currentPeriodStart: null, currentPeriodEnd: null, stripeCustomerId: 'cus_1',
    stripeSubscriptionId: STRIPE_SUB, stripePriceId: 'price_1', cancelledAt: null,
    createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(),
    ...overrides,
  }
}

function archiveOf(overrides: Partial<OrganizationArchive> = {}): OrganizationArchive {
  return {
    organizationId: ORG.id, name: ORG.name, logoUrl: null, billingOrganizationId: null,
    archivedAt: new Date().toISOString(), archivedBy: 'owner-1', reason: null,
    ...overrides,
  }
}

describe('archive rules', () => {
  it('confirms with the name ignoring case and extra spaces', () => {
    expect(matchesConfirmationName('Café Luna', '  café   LUNA ')).toBe(true)
    expect(matchesConfirmationName('Café Luna', 'Cafe Luna')).toBe(false)
  })

  it('allows self-restore only during the grace period', () => {
    const archivedAt = NOW.toISOString()
    const lastDay = new Date(NOW.getTime() + ARCHIVE_GRACE_DAYS * DAY_MS)
    const afterGrace = new Date(lastDay.getTime() + 1)
    expect(canSelfRestore(archivedAt, lastDay)).toBe(true)
    expect(canSelfRestore(archivedAt, afterGrace)).toBe(false)
    expect(daysLeftToRestore(archivedAt, NOW)).toBe(ARCHIVE_GRACE_DAYS)
    expect(daysLeftToRestore(archivedAt, afterGrace)).toBe(0)
  })

  it('cleans the optional reason', () => {
    expect(cleanArchiveReason('   ')).toBeNull()
    expect(cleanArchiveReason(undefined)).toBeNull()
    expect(cleanArchiveReason(' cerramos ')).toBe('cerramos')
    expect(cleanArchiveReason('x'.repeat(MAX_ARCHIVE_REASON_LENGTH + 1))).toHaveLength(MAX_ARCHIVE_REASON_LENGTH)
  })

  it('only active or past-due Stripe subscriptions can stop renewing', () => {
    expect(renewableStripeSubscriptionId(subscription())).toBe(STRIPE_SUB)
    expect(renewableStripeSubscriptionId(subscription({ status: 'past_due' }))).toBe(STRIPE_SUB)
    expect(renewableStripeSubscriptionId(subscription({ status: 'cancelled' }))).toBeNull()
    expect(renewableStripeSubscriptionId(subscription({ status: 'trialing', stripeSubscriptionId: null }))).toBeNull()
    expect(renewableStripeSubscriptionId(null)).toBeNull()
  })
})

describe('ArchiveOrganizationUseCase', () => {
  function build({
    role = 'owner' as MemberRole | null,
    planOrganizations = [{ id: ORG.id, name: ORG.name }],
    sub = subscription() as Subscription | null,
    stripeFails = false,
    archiveFails = false,
  } = {}) {
    const calls: string[] = []
    const renewal = {
      setCancelAtPeriodEnd: mock(async (_id: string, cancel: boolean) => {
        if (stripeFails) throw new Error('stripe down')
        calls.push(cancel ? 'stripe:stop' : 'stripe:resume')
      }),
    }
    const archiveRepo = {
      archive: mock(async () => {
        if (archiveFails) throw new Error('db down')
        calls.push('db:archive')
      }),
    }
    const messaging = { disconnect: mock(async () => { calls.push('whatsapp:disconnect') }) }
    const onPlanChanged = mock(() => { calls.push('plan:invalidate') })
    const useCase = new ArchiveOrganizationUseCase(
      { findById: mock(async () => ORG), getMemberRole: mock(async () => role) } as never,
      archiveRepo as never,
      { findPlanOrganizations: mock(async () => planOrganizations) } as never,
      { findSubscriptionByOrg: mock(async () => sub) } as never,
      renewal,
      messaging,
      onPlanChanged,
    )
    return { useCase, calls, renewal, archiveRepo }
  }
  const dto = { organizationId: ORG.id, requestingAdminId: 'owner-1', confirmationName: 'café luna', reason: '  cerramos  ' }

  it('stops renewal, archives, invalidates the plan and disconnects WhatsApp — in that order', async () => {
    const { useCase, calls, archiveRepo } = build()
    await useCase.run(dto)

    expect(calls).toEqual(['stripe:stop', 'db:archive', 'plan:invalidate', 'whatsapp:disconnect'])
    expect(archiveRepo.archive).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: ORG.id, archivedBy: 'owner-1', reason: 'cerramos',
    }))
  })

  it('does not touch Stripe for trials', async () => {
    const { useCase, renewal } = build({ sub: subscription({ status: 'trialing', stripeSubscriptionId: null }) })
    await useCase.run(dto)
    expect(renewal.setCancelAtPeriodEnd).not.toHaveBeenCalled()
  })

  it('only the owner can archive', async () => {
    await expect(build({ role: 'admin' }).useCase.run(dto)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(build({ role: null }).useCase.run(dto)).rejects.toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' })
  })

  it('requires the exact business name', async () => {
    const { useCase, archiveRepo } = build()
    await expect(useCase.run({ ...dto, confirmationName: 'Café' })).rejects.toMatchObject({ code: 'CONFIRMATION_MISMATCH' })
    expect(archiveRepo.archive).not.toHaveBeenCalled()
  })

  it('blocks a payer that still covers other businesses', async () => {
    const { useCase, renewal } = build({ planOrganizations: [{ id: ORG.id, name: ORG.name }, { id: 'org-2', name: 'Sucursal Centro' }] })
    await expect(useCase.run(dto)).rejects.toMatchObject({ code: 'HAS_INCLUDED_ORGANIZATIONS', message: expect.stringContaining('Sucursal Centro') })
    expect(renewal.setCancelAtPeriodEnd).not.toHaveBeenCalled()
  })

  it('does not archive when Stripe fails', async () => {
    const { useCase, archiveRepo } = build({ stripeFails: true })
    await expect(useCase.run(dto)).rejects.toMatchObject({ code: 'BILLING_UNAVAILABLE' })
    expect(archiveRepo.archive).not.toHaveBeenCalled()
  })

  it('resumes the renewal when archiving fails in the database', async () => {
    const { useCase, calls } = build({ archiveFails: true })
    await expect(useCase.run(dto)).rejects.toThrow('db down')
    expect(calls).toEqual(['stripe:stop', 'stripe:resume'])
  })
})

describe('RestoreOrganizationUseCase', () => {
  function build({
    archive = archiveOf() as OrganizationArchive | null,
    role = 'owner' as MemberRole | null,
    payerActive = true,
    available = 1,
    sub = subscription() as Subscription | null,
  } = {}) {
    const calls: string[] = []
    const archiveRepo = {
      findArchive: mock(async () => archive),
      findRoleIncludingArchived: mock(async () => role),
      isActive: mock(async () => payerActive),
      restore: mock(async () => { calls.push('db:restore') }),
    }
    const sharedPlan = {
      run: mock(async () => ({ payerName: 'Café Central', used: 2, maxOrganizations: 2, available } as SharedPlanSummary)),
    }
    const renewal = { setCancelAtPeriodEnd: mock(async (_id: string, cancel: boolean) => { calls.push(cancel ? 'stripe:stop' : 'stripe:resume') }) }
    const useCase = new RestoreOrganizationUseCase(
      archiveRepo as never,
      { findSubscriptionByOrg: mock(async () => sub) } as never,
      sharedPlan,
      renewal,
      mock(() => { calls.push('plan:invalidate') }),
    )
    return { useCase, calls, archiveRepo }
  }
  const dto = { organizationId: ORG.id, requestingAdminId: 'owner-1' }

  it('resumes the renewal and restores', async () => {
    const { useCase, calls } = build()
    await useCase.run(dto)
    expect(calls).toEqual(['stripe:resume', 'db:restore', 'plan:invalidate'])
  })

  it('restores without Stripe when the subscription already ended', async () => {
    const { useCase, calls } = build({ sub: subscription({ status: 'cancelled' }) })
    await useCase.run(dto)
    expect(calls).toEqual(['db:restore', 'plan:invalidate'])
  })

  it('rejects non-archived businesses and non-owners', async () => {
    await expect(build({ archive: null }).useCase.run(dto)).rejects.toMatchObject({ code: 'ORGANIZATION_NOT_ARCHIVED' })
    await expect(build({ role: 'staff' }).useCase.run(dto)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('rejects after the grace period', async () => {
    const archivedAt = new Date(Date.now() - (ARCHIVE_GRACE_DAYS + 1) * DAY_MS).toISOString()
    await expect(build({ archive: archiveOf({ archivedAt }) }).useCase.run(dto)).rejects.toMatchObject({ code: 'ARCHIVE_GRACE_EXPIRED' })
  })

  it('an included business needs an active payer with room in its plan', async () => {
    const included = archiveOf({ billingOrganizationId: 'payer-1' })
    await expect(build({ archive: included, payerActive: false }).useCase.run(dto)).rejects.toMatchObject({ code: 'PAYER_ARCHIVED' })

    const full = build({ archive: included, available: 0 })
    await expect(full.useCase.run(dto)).rejects.toMatchObject({ code: 'ORGANIZATION_LIMIT_REACHED' })
    expect(full.archiveRepo.restore).not.toHaveBeenCalled()

    const { useCase, calls } = build({ archive: included, sub: null })
    await useCase.run(dto)
    expect(calls).toEqual(['db:restore', 'plan:invalidate'])
  })
})

describe('GetArchivedOrganizationsUseCase', () => {
  it('reports the days left and whether it can still be restored', async () => {
    const recent = archiveOf({ archivedAt: new Date().toISOString() })
    const old = archiveOf({ organizationId: 'org-old', archivedAt: new Date(Date.now() - (ARCHIVE_GRACE_DAYS + 1) * DAY_MS).toISOString() })
    const useCase = new GetArchivedOrganizationsUseCase({ findArchivedByOwner: mock(async () => [recent, old]) } as never)

    const [first, second] = await useCase.run('owner-1')
    expect(first).toMatchObject({ id: ORG.id, canRestore: true, daysLeftToRestore: ARCHIVE_GRACE_DAYS })
    expect(second).toMatchObject({ id: 'org-old', canRestore: false, daysLeftToRestore: 0 })
  })
})

describe('requireOrgContext', () => {
  function request(organizationId: string | undefined, active: boolean) {
    return {
      admin: { adminId: 'a1', email: 'a@b.c', emailVerified: true, organizationId },
      server: { organizationStatus: { isActive: mock(async () => active) } },
    }
  }
  function reply() {
    const r = { statusCode: 200, body: undefined as unknown, code(c: number) { r.statusCode = c; return r }, send(b: unknown) { r.body = b; return r } }
    return r
  }

  it('lets an active business through', async () => {
    const res = reply()
    await requireOrgContext(request('org-1', true) as never, res as never)
    expect(res.statusCode).toBe(200)
  })

  it('rejects a token for an archived business', async () => {
    const res = reply()
    await requireOrgContext(request('org-1', false) as never, res as never)
    expect(res.statusCode).toBe(403)
    expect(res.body).toMatchObject({ error: 'ORGANIZATION_ARCHIVED' })
  })
})

describe('VoidArchivedOrganizationPassesUseCase', () => {
  it('voids the passes of businesses past the grace period, claiming each one first', async () => {
    const { VoidArchivedOrganizationPassesUseCase } = await import('../application/organization/useCases/VoidArchivedOrganizationPassesUseCase.js')
    const { passVoidingCutoff } = await import('../domain/organization/archive.js')
    const calls: string[] = []
    const archiveRepo = {
      findDueForPassVoiding: mock(async () => ['org-a', 'org-b']),
      // org-b ya lo reclamó otra instancia.
      claimPassVoiding: mock(async (id: string) => { calls.push(`claim:${id}`); return id === 'org-a' }),
    }
    const gateway = { voidPasses: mock(async (id: string) => { calls.push(`void:${id}`) }) }

    const voided = await new VoidArchivedOrganizationPassesUseCase(archiveRepo as never, gateway).run(NOW)

    expect(voided).toBe(1)
    expect(calls).toEqual(['claim:org-a', 'void:org-a', 'claim:org-b'])
    expect(archiveRepo.findDueForPassVoiding).toHaveBeenCalledWith(passVoidingCutoff(NOW))
    expect(passVoidingCutoff(NOW).getTime()).toBe(NOW.getTime() - ARCHIVE_GRACE_DAYS * DAY_MS)
  })
})
