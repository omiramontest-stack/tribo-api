import type { AnalyticsRepository } from '../../../domain/analytics/repository/AnalyticsRepository.js'
import type { AnalyticsRange } from '../../../domain/analytics/AnalyticsRange.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { WalletTierRepository } from '../../../domain/wallet/repository/WalletTierRepository.js'
import { AppError } from '../../common/AppError.js'

export interface GetOrgAnalyticsDto {
  organizationId: string
  adminId: string
  range: AnalyticsRange
}

export class GetOrgAnalyticsUseCase {
  constructor(
    private readonly _analyticsRepository: AnalyticsRepository,
    private readonly _orgRepository: OrganizationRepository,
    private readonly _tierRepository: WalletTierRepository,
  ) {}

  async run(dto: GetOrgAnalyticsDto) {
    const isMember = await this._orgRepository.isMember(dto.adminId, dto.organizationId)
    if (!isMember) throw new AppError('FORBIDDEN', 'Forbidden', 403)

    const [summary, chartByDay, chart, recentActivity, topWallets, eventBreakdown, hasTiers] = await Promise.all([
      this._analyticsRepository.getOrgSummary(dto.organizationId, dto.range),
      this._analyticsRepository.getOrgChartByDay(dto.organizationId, dto.range),
      this._analyticsRepository.getOrgChart(dto.organizationId, dto.range),
      this._analyticsRepository.getOrgActivityFeed(dto.organizationId, 20),
      this._analyticsRepository.getOrgTopWallets(dto.organizationId, dto.range),
      this._analyticsRepository.getOrgEventBreakdown(dto.organizationId, dto.range),
      this._tierRepository.existsForOrganization(dto.organizationId),
    ])

    // El resumen de tiers solo se calcula si la org usa upgrades — evita queries
    // extra a la mayoría de organizaciones sin niveles configurados.
    const tiers = hasTiers
      ? await this._analyticsRepository.getOrgTierSummary(dto.organizationId, dto.range)
      : null

    // `chartByDay` se conserva por compatibilidad con versiones previas del panel.
    return { summary, chartByDay, chart, recentActivity, topWallets, eventBreakdown, tiers }
  }
}
