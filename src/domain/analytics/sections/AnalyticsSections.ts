import type { ChartGranularity } from '../AnalyticsRange.js'
import type { RevenueSection } from './Revenue.js'

/**
 * Secciones opcionales de la analítica. El panel pide solo las que el usuario agregó a
 * su tablero, así que la API calcula únicamente lo necesario.
 */
export const ANALYTICS_SECTION_IDS = ['comparison', 'opportunities', 'funnel', 'heatmap', 'topCustomers', 'tiers', 'revenue'] as const
export type AnalyticsSectionId = typeof ANALYTICS_SECTION_IDS[number]

// ── Reglas de negocio ─────────────────────────────────────────────────────────

/** "A punto de ganar": le falta este número de sellos para completar la tarjeta. */
export const NEAR_REWARD_STAMPS_LEFT = 1
/** "A punto de ganar": lleva al menos esta fracción de los puntos de la meta. */
export const NEAR_REWARD_POINTS_RATIO = 0.8
/** Un cliente que ya visitó y no vuelve en estos días se considera inactivo. */
export const INACTIVE_AFTER_DAYS = 30
/** Un pase sin ninguna visita después de estos días cuenta como "nunca usado". */
export const NEVER_USED_AFTER_DAYS = 7
/** Visitas mínimas para considerar recurrente a un cliente. */
export const RETURNING_MIN_VISITS = 2
/** Clientes de ejemplo que se listan en cada oportunidad. */
export const OPPORTUNITY_SAMPLE_SIZE = 5
export const TOP_CUSTOMERS_LIMIT = 5

// ── Datos de cada sección ─────────────────────────────────────────────────────

export interface PeriodTotals {
  scans: number
  redemptions: number
  newPasses: number
  /** Clientes distintos con al menos una visita en el periodo. */
  activeCustomers: number
  /** activeCustomers / pases activos, en %. */
  retentionRate: number
}

export interface ComparisonSection {
  granularity: ChartGranularity
  current: PeriodTotals
  previous: PeriodTotals
  previousRange: { from: string; to: string }
  /** Barra por barra: el periodo anterior se alinea por posición. */
  series: { key: string; current: number; previous: number }[]
}

export interface CustomerRef {
  passToken: string
  walletId: string
  walletName: string
  name: string
}

export interface Opportunity {
  count: number
  sample: CustomerRef[]
}

export interface OpportunitiesSection {
  nearReward: Opportunity
  inactive: Opportunity
  neverUsed: Opportunity
}

/** Embudo sobre todos los pases activos (no depende del periodo). */
export interface FunnelSection {
  issued: number
  visited: number
  returning: number
  redeemed: number
}

/** Escaneos por día de la semana (0 = lunes) y hora (0–23) en el periodo. */
export interface HeatmapSection {
  cells: number[][]
  total: number
}

export interface TopCustomer extends CustomerRef {
  visits: number
  redemptions: number
  lastVisitAt: string
}

export interface TiersSection {
  distribution: { level: number; activeCount: number }[]
  upgradesInPeriod: number
}

export interface AnalyticsSectionsData {
  comparison?: ComparisonSection
  opportunities?: OpportunitiesSection
  funnel?: FunnelSection
  heatmap?: HeatmapSection
  topCustomers?: TopCustomer[]
  /** `null` si la wallet/organización no usa niveles. */
  tiers?: TiersSection | null
  revenue?: RevenueSection
}
