import type { AnalyticsScope, AnalyticsSectionsRepository } from '../../../domain/analytics/repository/AnalyticsSectionsRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { WalletRepository } from '../../../domain/wallet/repository/WalletRepository.js'
import { chartGranularity, previousRange, type AnalyticsRange } from '../../../domain/analytics/AnalyticsRange.js'
import type { AnalyticsSectionId, AnalyticsSectionsData, ComparisonSection } from '../../../domain/analytics/sections/AnalyticsSections.js'
import { AppError } from '../../common/AppError.js'
import { computeRevenue } from '../../../domain/analytics/sections/Revenue.js'
import { DEFAULT_CURRENCY } from '../../../domain/wallet/entities/WalletSettings.js'

export interface GetAnalyticsSectionsDto {
  organizationId: string
  adminId: string
  walletId?: string
  range: AnalyticsRange
  sections: readonly AnalyticsSectionId[]
  now?: Date
}

type SectionResolver = (scope: AnalyticsScope, range: AnalyticsRange, now: Date) => Promise<unknown>

/**
 * Calcula solo las secciones opcionales que pidió el panel (las que el usuario agregó a
 * su tablero), para toda la organización o para una wallet.
 */
export class GetAnalyticsSectionsUseCase {
  private readonly _resolvers: Record<AnalyticsSectionId, SectionResolver>

  constructor(
    private readonly _sectionsRepository: AnalyticsSectionsRepository,
    private readonly _walletRepository: WalletRepository,
    private readonly _orgRepository: OrganizationRepository,
  ) {
    const repo = this._sectionsRepository
    this._resolvers = {
      comparison: (scope, range) => this._comparison(scope, range),
      opportunities: (scope, _range, now) => repo.opportunities(scope, now),
      funnel: (scope) => repo.funnel(scope),
      heatmap: (scope, range) => repo.heatmap(scope, range),
      topCustomers: (scope, range) => repo.topCustomers(scope, range),
      tiers: (scope, range) => repo.tiers(scope, range),
      revenue: async (scope, range) => {
        const [current, previous] = await Promise.all([
          repo.revenueByWallet(scope, range),
          repo.revenueByWallet(scope, previousRange(range)),
        ])
        return computeRevenue(current, previous, DEFAULT_CURRENCY)
      },
    }
  }

  async run(dto: GetAnalyticsSectionsDto): Promise<AnalyticsSectionsData> {
    if (!(await this._orgRepository.isMember(dto.adminId, dto.organizationId))) throw new AppError('FORBIDDEN', 'Forbidden', 403)
    if (dto.walletId) {
      const wallet = await this._walletRepository.findById(dto.walletId)
      if (!wallet || wallet.organizationId !== dto.organizationId) throw new AppError('WALLET_NOT_FOUND', 'Wallet not found', 404)
    }

    const scope: AnalyticsScope = { organizationId: dto.organizationId, walletId: dto.walletId }
    const now = dto.now ?? new Date()
    const ids = [...new Set(dto.sections)]
    const values = await Promise.all(ids.map(id => this._resolvers[id](scope, dto.range, now)))
    return Object.fromEntries(ids.map((id, i) => [id, values[i]])) as AnalyticsSectionsData
  }

  private async _comparison(scope: AnalyticsScope, range: AnalyticsRange): Promise<ComparisonSection> {
    const previous = previousRange(range)
    const granularity = chartGranularity(range)
    const [currentTotals, previousTotals, currentSeries, previousSeries] = await Promise.all([
      this._sectionsRepository.periodTotals(scope, range),
      this._sectionsRepository.periodTotals(scope, previous),
      this._sectionsRepository.scanSeries(scope, range, granularity),
      this._sectionsRepository.scanSeries(scope, previous, granularity),
    ])
    return {
      granularity,
      current: currentTotals,
      previous: previousTotals,
      previousRange: { from: previous.from.toISOString(), to: previous.to.toISOString() },
      series: currentSeries.map((point, i) => ({ key: point.key, current: point.count, previous: previousSeries[i]?.count ?? 0 })),
    }
  }
}
