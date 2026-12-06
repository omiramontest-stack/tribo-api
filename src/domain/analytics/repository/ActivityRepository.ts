import type { ActivityEntry, ActivityFilters, ActivityPage } from '../entities/ActivityEntry.js'
import type { ActivityCursor } from '../activityCursor.js'

export interface ActivityRepository {
  /** Página de actividad más reciente primero, a partir de `cursor` (exclusivo). */
  findPage(organizationId: string, filters: ActivityFilters, cursor: ActivityCursor | null, limit: number): Promise<ActivityPage>
  /** Todos los eventos que cumplen el filtro, hasta `maxRows` (exportación). */
  findAll(organizationId: string, filters: ActivityFilters, maxRows: number): Promise<ActivityEntry[]>
}
