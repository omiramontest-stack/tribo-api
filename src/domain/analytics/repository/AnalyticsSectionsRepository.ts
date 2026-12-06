import type { AnalyticsRange, ChartGranularity } from '../AnalyticsRange.js'
import type {
  FunnelSection, HeatmapSection, OpportunitiesSection, PeriodTotals, TiersSection, TopCustomer,
} from '../sections/AnalyticsSections.js'
import type { WalletRevenueRow } from '../sections/Revenue.js'

export interface AnalyticsScope {
  organizationId: string
  walletId?: string
}

export interface AnalyticsSectionsRepository {
  periodTotals(scope: AnalyticsScope, range: AnalyticsRange): Promise<PeriodTotals>
  scanSeries(scope: AnalyticsScope, range: AnalyticsRange, granularity: ChartGranularity): Promise<{ key: string; count: number }[]>
  opportunities(scope: AnalyticsScope, now: Date): Promise<OpportunitiesSection>
  funnel(scope: AnalyticsScope): Promise<FunnelSection>
  heatmap(scope: AnalyticsScope, range: AnalyticsRange): Promise<HeatmapSection>
  topCustomers(scope: AnalyticsScope, range: AnalyticsRange): Promise<TopCustomer[]>
  /** `null` si no hay niveles configurados en el alcance. */
  tiers(scope: AnalyticsScope, range: AnalyticsRange): Promise<TiersSection | null>
  /** Totales de dinero por wallet en el periodo (todas las wallets del alcance, aun sin actividad). */
  revenueByWallet(scope: AnalyticsScope, range: AnalyticsRange): Promise<WalletRevenueRow[]>
}
