import type { AnalyticsLayout } from '../sections/AnalyticsLayout.js'

export interface AnalyticsLayoutRepository {
  /** `null` si el miembro no ha personalizado su analítica. */
  find(organizationId: string, adminId: string): Promise<AnalyticsLayout | null>
  save(organizationId: string, adminId: string, layout: AnalyticsLayout): Promise<void>
}
