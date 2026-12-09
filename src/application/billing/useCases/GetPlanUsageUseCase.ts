import type { BillingRepository } from '../../../domain/billing/repository/BillingRepository.js'
import type { SharedPlanRepository } from '../../../domain/billing/repository/SharedPlanRepository.js'
import { resolveActivePlan } from '../../../domain/billing/activePlan.js'
import { summarizeWalletUsage, type WalletUsage } from '../../../domain/billing/planUsage.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

const NOT_FOUND_STATUS = 404

export interface PlanUsage {
  wallets: WalletUsage
  /** El cupo se reparte entre varios negocios (plan con más de un negocio). */
  sharedAcrossBusinesses: boolean
}

/** Uso del plan al que pertenece un negocio, sumando todos los negocios del plan. */
export class GetPlanUsageUseCase implements UseCase<string, PlanUsage> {
  constructor(
    private readonly _billingRepo: BillingRepository,
    private readonly _sharedPlanRepo: SharedPlanRepository,
  ) {}

  async run(organizationId: string): Promise<PlanUsage> {
    const payerOrganizationId = await this._sharedPlanRepo.findPayerOrganizationId(organizationId)
    if (!payerOrganizationId) throw new AppError('ORGANIZATION_NOT_FOUND', 'Negocio no encontrado', NOT_FOUND_STATUS)

    const [subscription, plans, byOrganization] = await Promise.all([
      this._billingRepo.findSubscriptionByOrg(payerOrganizationId),
      this._billingRepo.findAllActivePlans(),
      this._sharedPlanRepo.countWalletsByOrganization(payerOrganizationId),
    ])
    const plan = resolveActivePlan(subscription, plans)
    return {
      wallets: summarizeWalletUsage(plan?.maxWallets ?? null, byOrganization),
      sharedAcrossBusinesses: (plan?.maxOrganizations ?? 1) > 1 || byOrganization.length > 1,
    }
  }
}
