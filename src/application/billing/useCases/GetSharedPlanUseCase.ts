import type { BillingRepository } from '../../../domain/billing/repository/BillingRepository.js'
import type { SharedPlanRepository } from '../../../domain/billing/repository/SharedPlanRepository.js'
import { resolveActivePlan } from '../../../domain/billing/activePlan.js'
import { summarizeSharedPlan, type SharedPlanSummary } from '../../../domain/billing/sharedPlan.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

const NOT_FOUND_STATUS = 404

/** Resumen del plan compartido al que pertenece un negocio: quién paga, cupo y negocios incluidos. */
export class GetSharedPlanUseCase implements UseCase<string, SharedPlanSummary> {
  constructor(
    private readonly _billingRepo: BillingRepository,
    private readonly _sharedPlanRepo: SharedPlanRepository,
  ) {}

  async run(organizationId: string): Promise<SharedPlanSummary> {
    const payerOrganizationId = await this._sharedPlanRepo.findPayerOrganizationId(organizationId)
    if (!payerOrganizationId) throw new AppError('ORGANIZATION_NOT_FOUND', 'Negocio no encontrado', NOT_FOUND_STATUS)

    const [subscription, plans, organizations] = await Promise.all([
      this._billingRepo.findSubscriptionByOrg(payerOrganizationId),
      this._billingRepo.findAllActivePlans(),
      this._sharedPlanRepo.findPlanOrganizations(payerOrganizationId),
    ])
    const plan = resolveActivePlan(subscription, plans)

    return summarizeSharedPlan({
      currentOrganizationId: organizationId,
      payerOrganizationId,
      organizations,
      maxOrganizations: plan?.maxOrganizations ?? null,
    })
  }
}
