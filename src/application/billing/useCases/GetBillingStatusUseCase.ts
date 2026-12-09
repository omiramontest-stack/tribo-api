import type { BillingRepository } from '../../../domain/billing/repository/BillingRepository.js'
import type { Plan } from '../../../domain/billing/entities/Plan.js'
import type { Subscription } from '../../../domain/billing/entities/Subscription.js'
import { GRACE_PERIOD_DAYS } from '../../../domain/billing/activePlan.js'
import type { SharedPlanSummary } from '../../../domain/billing/sharedPlan.js'
import type { GetSharedPlanUseCase } from './GetSharedPlanUseCase.js'
import type { GetPlanUsageUseCase, PlanUsage } from './GetPlanUsageUseCase.js'

const MS_PER_DAY = 24 * 60 * 60 * 1000

export interface GracePeriod {
  daysRemaining: number
  expiresAt: string
}

export interface TrialInfo {
  daysRemaining: number
  endsAt: string
}

export interface BillingStatus {
  subscription: Subscription | null
  plan: Plan | null
  smsCredits: number
  isActive: boolean
  gracePeriod: GracePeriod | null
  trialInfo: TrialInfo | null
  /** Plan compartido: quién paga y qué negocios incluye. */
  sharedPlan: SharedPlanSummary
  /** Uso del plan: wallets compartidas entre todos los negocios del plan. */
  usage: PlanUsage
}

export class GetBillingStatusUseCase {
  constructor(
    private readonly _billingRepo: BillingRepository,
    private readonly _getSharedPlan: GetSharedPlanUseCase,
    private readonly _getPlanUsage: GetPlanUsageUseCase,
  ) {}

  async run(organizationId: string): Promise<BillingStatus> {
    // Un negocio incluido en un plan compartido muestra la suscripción del que paga.
    const [sharedPlan, usage] = await Promise.all([
      this._getSharedPlan.run(organizationId),
      this._getPlanUsage.run(organizationId),
    ])
    const subscription = await this._billingRepo.findSubscriptionByOrg(sharedPlan.payerOrganizationId)

    if (!subscription) {
      return { subscription: null, plan: null, smsCredits: 0, isActive: false, gracePeriod: null, trialInfo: null, sharedPlan, usage }
    }

    const allPlans = await this._billingRepo.findAllActivePlans()
    const plan = allPlans.find(p => p.id === subscription.planId) ?? null
    // Los créditos SMS son de cada negocio, no del plan.
    const smsCredits = await this._billingRepo.findSmsCreditsByOrg(organizationId)
    const isActive = subscription.status === 'active'

    let trialInfo: TrialInfo | null = null
    if (subscription.status === 'trialing' && subscription.trialEndsAt) {
      const endsAt = new Date(subscription.trialEndsAt)
      const daysRemaining = Math.ceil((endsAt.getTime() - Date.now()) / MS_PER_DAY)
      if (daysRemaining > 0) {
        trialInfo = { daysRemaining, endsAt: endsAt.toISOString() }
      }
    }

    let gracePeriod: GracePeriod | null = null
    if (
      (subscription.status === 'cancelled' || subscription.status === 'past_due') &&
      subscription.cancelledAt
    ) {
      const cancelledAt = new Date(subscription.cancelledAt)
      const expiresAt = new Date(cancelledAt.getTime() + GRACE_PERIOD_DAYS * MS_PER_DAY)
      const daysRemaining = Math.ceil((expiresAt.getTime() - Date.now()) / MS_PER_DAY)
      if (daysRemaining > 0) {
        gracePeriod = { daysRemaining, expiresAt: expiresAt.toISOString() }
      }
    }

    return { subscription, plan, smsCredits, isActive, gracePeriod, trialInfo, sharedPlan, usage }
  }
}
