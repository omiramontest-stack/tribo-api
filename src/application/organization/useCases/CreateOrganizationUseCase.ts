import { randomUUID } from 'crypto'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { BillingRepository } from '../../../domain/billing/repository/BillingRepository.js'
import type { SharedPlanRepository } from '../../../domain/billing/repository/SharedPlanRepository.js'
import type { Organization } from '../../../domain/organization/entities/Organization.js'
import { assertCanAddOrganization, SharedPlanError } from '../../../domain/billing/sharedPlan.js'
import type { GetSharedPlanUseCase } from '../../billing/useCases/GetSharedPlanUseCase.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

export const TRIAL_DURATION_DAYS = 14
const MS_PER_DAY = 24 * 60 * 60 * 1000
const FORBIDDEN_STATUS = 403
const SERVER_ERROR_STATUS = 500

export interface CreateOrganizationDto {
  adminId: string
  /** Negocio activo en la sesión: el nuevo se agrega al plan que lo cubre. */
  activeOrganizationId?: string
  organizationName: string
  industry?: string
  country?: string
  phone?: string
  logoUrl?: string
}

/**
 * Alta de un negocio:
 * - primer negocio del usuario → prueba gratuita propia;
 * - negocios adicionales → incluidos en el plan del negocio que paga, si hay cupo
 *   (prueba 1, Base 2, Pro 5) y quien lo pide es dueño de ese negocio.
 */
export class CreateOrganizationUseCase implements UseCase<CreateOrganizationDto, Organization> {
  constructor(
    private readonly _orgRepository: OrganizationRepository,
    private readonly _billingRepository: BillingRepository,
    private readonly _sharedPlanRepository: SharedPlanRepository,
    private readonly _getSharedPlan: GetSharedPlanUseCase,
  ) {}

  async run(dto: CreateOrganizationDto): Promise<Organization> {
    const myOrganizations = await this._orgRepository.findByAdminId(dto.adminId)
    if (myOrganizations.length === 0) return this._createWithTrial(dto)

    const baseOrganizationId = myOrganizations.some(o => o.id === dto.activeOrganizationId)
      ? dto.activeOrganizationId!
      : myOrganizations[0].id
    return this._createIncluded(dto, baseOrganizationId)
  }

  private async _createIncluded(dto: CreateOrganizationDto, baseOrganizationId: string): Promise<Organization> {
    const sharedPlan = await this._getSharedPlan.run(baseOrganizationId)
    const role = await this._orgRepository.getMemberRole(dto.adminId, sharedPlan.payerOrganizationId)

    try {
      assertCanAddOrganization(sharedPlan, role === 'owner')
    } catch (error) {
      if (error instanceof SharedPlanError) throw new AppError(error.code, error.message, FORBIDDEN_STATUS)
      throw error
    }

    return this._sharedPlanRepository.createIncludedOrganization({
      organizationId: randomUUID(),
      payerOrganizationId: sharedPlan.payerOrganizationId,
      memberId: randomUUID(),
      adminId: dto.adminId,
      ...this._profile(dto),
    })
  }

  private async _createWithTrial(dto: CreateOrganizationDto): Promise<Organization> {
    const trialPlan = await this._billingRepository.findPlanBySlug('trial')
    if (!trialPlan) throw new AppError('PLAN_NOT_FOUND', 'Trial plan not configured', SERVER_ERROR_STATUS)

    const now = new Date()
    const trialEndsAt = new Date(now.getTime() + TRIAL_DURATION_DAYS * MS_PER_DAY)

    return this._orgRepository.createWithMemberAndSubscription({
      orgId: randomUUID(),
      ...this._profile(dto),
      memberId: randomUUID(),
      adminId: dto.adminId,
      subscriptionId: randomUUID(),
      planId: trialPlan.id,
      trialEndsAt,
      now,
    })
  }

  private _profile(dto: CreateOrganizationDto) {
    return {
      name: dto.organizationName,
      logoUrl: dto.logoUrl ?? null,
      industry: dto.industry ?? null,
      country: dto.country ?? null,
      phone: dto.phone ?? null,
    }
  }
}
