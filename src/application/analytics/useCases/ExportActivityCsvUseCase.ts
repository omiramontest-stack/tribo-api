import type { ActivityRepository } from '../../../domain/analytics/repository/ActivityRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { ActivityFilters } from '../../../domain/analytics/entities/ActivityEntry.js'
import { AppError } from '../../common/AppError.js'
import { ACTIVITY_EXPORT_MAX_ROWS } from '../activityQuery.js'
import { activityToCsv } from '../activityCsv.js'

export interface ExportActivityCsvDto {
  organizationId: string
  adminId: string
  filters: ActivityFilters
}

export interface ActivityCsvExport {
  csv: string
  rows: number
  /** true si se alcanzó el tope y hay más eventos que no se incluyeron. */
  truncated: boolean
}

export class ExportActivityCsvUseCase {
  constructor(
    private readonly _activityRepository: ActivityRepository,
    private readonly _orgRepository: OrganizationRepository,
  ) {}

  async run(dto: ExportActivityCsvDto): Promise<ActivityCsvExport> {
    const isMember = await this._orgRepository.isMember(dto.adminId, dto.organizationId)
    if (!isMember) throw new AppError('FORBIDDEN', 'Forbidden', 403)

    // Una fila extra indica si el resultado se recortó.
    const entries = await this._activityRepository.findAll(dto.organizationId, dto.filters, ACTIVITY_EXPORT_MAX_ROWS + 1)
    const truncated = entries.length > ACTIVITY_EXPORT_MAX_ROWS
    const rows = truncated ? entries.slice(0, ACTIVITY_EXPORT_MAX_ROWS) : entries
    return { csv: activityToCsv(rows), rows: rows.length, truncated }
  }
}
