import { describe, expect, it, mock } from 'bun:test'
import { resolveActivePlan, GRACE_PERIOD_DAYS } from '../domain/billing/activePlan.js'
import { assertCanAddOrganization, summarizeSharedPlan, SharedPlanError, DEFAULT_MAX_ORGANIZATIONS } from '../domain/billing/sharedPlan.js'
import type { Plan } from '../domain/billing/entities/Plan.js'
import type { Subscription } from '../domain/billing/entities/Subscription.js'
import type { BillingRepository } from '../domain/billing/repository/BillingRepository.js'
import type { SharedPlanRepository } from '../domain/billing/repository/SharedPlanRepository.js'
import type { OrganizationRepository } from '../domain/organization/repository/OrganizationRepository.js'
import type { Organization } from '../domain/organization/entities/Organization.js'
import { GetSharedPlanUseCase } from '../application/billing/useCases/GetSharedPlanUseCase.js'
import { CreateOrganizationUseCase } from '../application/organization/useCases/CreateOrganizationUseCase.js'
import { createPlanGuard, invalidatePlanCache } from '../http/middlewares/checkPlan.js'
import { AppError } from '../application/common/AppError.js'

const MS_PER_DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-12-07T12:00:00Z')
const BASE_MAX = 2
const PRO_MAX = 5

function plan(slug: Plan['slug'], maxOrganizations: number): Plan {
  return {
    id: `plan-${slug}`, slug, name: slug, price: 0, currency: 'USD', stripePriceId: null,
    maxWallets: 10, maxPasses: 1000, maxOrganizations, emailCampaigns: true, smsCampaigns: true,
    analyticsLevel: 'basic', removeBranding: false, isActive: true,
    createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(),
  } as Plan
}
const PLANS = [plan('trial', 1), plan('base', BASE_MAX), plan('pro', PRO_MAX)]

function sub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub', organizationId: 'payer', planId: 'plan-base', status: 'active',
    stripeCustomerId: null, stripeSubscriptionId: null, stripePriceId: null, trialEndsAt: null,
    currentPeriodStart: NOW.toISOString(), currentPeriodEnd: NOW.toISOString(), cancelledAt: null,
    createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(),
    ...overrides,
  } as Subscription
}

function org(id: string, billingOrganizationId: string | null = null): Organization {
  return { id, name: id, logoUrl: null, industry: null, country: null, phone: null, whatsappMessageTemplate: null, billingOrganizationId, createdAt: NOW.toISOString() }
}

describe('resolveActivePlan', () => {
  it('sin suscripción no hay plan', () => {
    expect(resolveActivePlan(null, PLANS, NOW)).toBeNull()
  })
  it('activa → su plan', () => {
    expect(resolveActivePlan(sub({ planId: 'plan-pro' }), PLANS, NOW)?.slug).toBe('pro')
  })
  it('prueba vencida → sin plan', () => {
    const trialEndsAt = new Date(NOW.getTime() - MS_PER_DAY).toISOString()
    expect(resolveActivePlan(sub({ status: 'trialing', planId: 'plan-trial', trialEndsAt }), PLANS, NOW)).toBeNull()
  })
  it('cancelada conserva el plan durante la gracia y luego cae a prueba', () => {
    const within = new Date(NOW.getTime() - (GRACE_PERIOD_DAYS - 1) * MS_PER_DAY).toISOString()
    const after = new Date(NOW.getTime() - (GRACE_PERIOD_DAYS + 1) * MS_PER_DAY).toISOString()
    expect(resolveActivePlan(sub({ status: 'cancelled', cancelledAt: within }), PLANS, NOW)?.slug).toBe('base')
    expect(resolveActivePlan(sub({ status: 'cancelled', cancelledAt: after }), PLANS, NOW)?.slug).toBe('trial')
  })
})

describe('summarizeSharedPlan / assertCanAddOrganization', () => {
  const orgs = [{ id: 'payer', name: 'Café' }, { id: 'b', name: 'Sucursal' }]

  it('calcula cupo usado y disponible', () => {
    const s = summarizeSharedPlan({ currentOrganizationId: 'b', payerOrganizationId: 'payer', organizations: orgs, maxOrganizations: PRO_MAX })
    expect(s).toMatchObject({ used: 2, available: 3, overLimit: false, isPayer: false, payerName: 'Café' })
    expect(s.organizations.find(o => o.id === 'payer')?.isPayer).toBe(true)
  })
  it('sin plan solo permite el negocio propio', () => {
    const s = summarizeSharedPlan({ currentOrganizationId: 'payer', payerOrganizationId: 'payer', organizations: orgs.slice(0, 1), maxOrganizations: null })
    expect(s.maxOrganizations).toBe(DEFAULT_MAX_ORGANIZATIONS)
    expect(s.available).toBe(0)
  })
  it('tras bajar de plan marca overLimit sin negar los existentes', () => {
    const s = summarizeSharedPlan({ currentOrganizationId: 'payer', payerOrganizationId: 'payer', organizations: [...orgs, { id: 'c', name: 'C' }], maxOrganizations: BASE_MAX })
    expect(s).toMatchObject({ used: 3, available: 0, overLimit: true })
  })
  it('rechaza sin cupo o si no es dueño del pagador', () => {
    const full = summarizeSharedPlan({ currentOrganizationId: 'payer', payerOrganizationId: 'payer', organizations: orgs, maxOrganizations: BASE_MAX })
    const room = summarizeSharedPlan({ currentOrganizationId: 'payer', payerOrganizationId: 'payer', organizations: orgs, maxOrganizations: PRO_MAX })
    expect(() => assertCanAddOrganization(full, true)).toThrow(SharedPlanError)
    expect(() => assertCanAddOrganization(room, false)).toThrow(SharedPlanError)
    expect(() => assertCanAddOrganization(room, true)).not.toThrow()
  })
})

describe('CreateOrganizationUseCase', () => {
  function setup(opts: { myOrgs: Organization[]; planOrgs: { id: string; name: string }[]; subscription: Subscription | null; role?: 'owner' | 'admin' }) {
    const billingRepo = {
      findPlanBySlug: mock(async (slug: string) => PLANS.find(p => p.slug === slug) ?? null),
      findAllActivePlans: mock(async () => PLANS),
      findSubscriptionByOrg: mock(async () => opts.subscription),
    } as unknown as BillingRepository
    const sharedPlanRepo: SharedPlanRepository = {
      findPayerOrganizationId: mock(async (id: string) => opts.myOrgs.find(o => o.id === id)?.billingOrganizationId ?? id),
      findPlanOrganizations: mock(async () => opts.planOrgs),
      createIncludedOrganization: mock(async p => org(p.organizationId, p.payerOrganizationId)),
    }
    const orgRepo = {
      findByAdminId: mock(async () => opts.myOrgs),
      getMemberRole: mock(async () => opts.role ?? 'owner'),
      createWithMemberAndSubscription: mock(async p => org(p.orgId)),
    } as unknown as OrganizationRepository
    const useCase = new CreateOrganizationUseCase(orgRepo, billingRepo, sharedPlanRepo, new GetSharedPlanUseCase(billingRepo, sharedPlanRepo))
    return { useCase, orgRepo, sharedPlanRepo }
  }
  const dto = { adminId: 'admin', organizationName: 'Nuevo' }

  it('primer negocio → prueba propia', async () => {
    const { useCase, orgRepo } = setup({ myOrgs: [], planOrgs: [], subscription: null })
    const created = await useCase.run(dto)
    expect(created.billingOrganizationId).toBeNull()
    expect(orgRepo.createWithMemberAndSubscription).toHaveBeenCalledTimes(1)
  })

  it('con Base y 1 negocio → se incluye en el plan del pagador', async () => {
    const { useCase } = setup({ myOrgs: [org('payer')], planOrgs: [{ id: 'payer', name: 'payer' }], subscription: sub() })
    const created = await useCase.run({ ...dto, activeOrganizationId: 'payer' })
    expect(created.billingOrganizationId).toBe('payer')
  })

  it('desde un negocio incluido también usa el plan del pagador', async () => {
    const { useCase, sharedPlanRepo } = setup({
      myOrgs: [org('payer'), org('b', 'payer')],
      planOrgs: [{ id: 'payer', name: 'payer' }, { id: 'b', name: 'b' }],
      subscription: sub({ planId: 'plan-pro' }),
    })
    const created = await useCase.run({ ...dto, activeOrganizationId: 'b' })
    expect(created.billingOrganizationId).toBe('payer')
    expect(sharedPlanRepo.createIncludedOrganization).toHaveBeenCalledTimes(1)
  })

  it('plan lleno → ORGANIZATION_LIMIT_REACHED (ya no hay pruebas infinitas)', async () => {
    const { useCase } = setup({ myOrgs: [org('payer')], planOrgs: [{ id: 'payer', name: 'payer' }], subscription: sub({ status: 'trialing', planId: 'plan-trial', trialEndsAt: new Date(Date.now() + MS_PER_DAY).toISOString() }) })
    const error = await useCase.run({ ...dto, activeOrganizationId: 'payer' }).catch(e => e)
    expect(error).toBeInstanceOf(AppError)
    expect((error as AppError).code).toBe('ORGANIZATION_LIMIT_REACHED')
  })

  it('un admin que no es dueño del pagador no puede agregar', async () => {
    const { useCase } = setup({ myOrgs: [org('payer')], planOrgs: [{ id: 'payer', name: 'payer' }], subscription: sub(), role: 'admin' })
    const error = await useCase.run({ ...dto, activeOrganizationId: 'payer' }).catch(e => e)
    expect((error as AppError).code).toBe('ONLY_OWNER_CAN_ADD_BUSINESS')
  })
})

describe('Plan guard con plan compartido', () => {
  it('un negocio incluido usa el plan del pagador', async () => {
    invalidatePlanCache()
    const billingRepo = {
      findAllActivePlans: mock(async () => PLANS),
      findSubscriptionByOrg: mock(async (id: string) => (id === 'payer' ? sub({ planId: 'plan-pro' }) : null)),
    } as unknown as BillingRepository
    const sharedPlanRepo = {
      findPayerOrganizationId: mock(async () => 'payer'),
    } as unknown as SharedPlanRepository
    const guard = createPlanGuard(billingRepo, sharedPlanRepo)
    expect(await guard.checkFeatureAllowed('included', 'emailCampaigns')).toBe(true)
    expect(billingRepo.findSubscriptionByOrg).toHaveBeenCalledWith('payer')
  })
})
