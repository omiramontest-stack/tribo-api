import type { ActivityRepository } from '../../../domain/analytics/repository/ActivityRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { ActivityEntry, ActivityFilters } from '../../../domain/analytics/entities/ActivityEntry.js'
import { decodeActivityCursor } from '../../../domain/analytics/activityCursor.js'
import { describeActivity, type ActivityDescription } from '../../../domain/analytics/activityDescription.js'
import { AppError } from '../../common/AppError.js'
import { ACTIVITY_PAGE_SIZE_DEFAULT, ACTIVITY_PAGE_SIZE_MAX } from '../activityQuery.js'

export interface ListActivityDto {
  organizationId: string
  adminId: string
  filters: ActivityFilters
  cursor?: string
  limit?: number
}

export type ActivityItem = ActivityEntry & ActivityDescription

export interface ActivityListResult {
  items: ActivityItem[]
  nextCursor: string | null
}

/** Historial de actividad paginado (sin límite total: se recorre con el cursor). */
export class ListActivityUseCase {
  constructor(
    private readonly _activityRepository: ActivityRepository,
    private readonly _orgRepository: OrganizationRepository,
  ) {}

  async run(dto: ListActivityDto): Promise<ActivityListResult> {
    const isMember = await this._orgRepository.isMember(dto.adminId, dto.organizationId)
    if (!isMember) throw new AppError('FORBIDDEN', 'Forbidden', 403)

    const limit = Math.min(Math.max(1, dto.limit ?? ACTIVITY_PAGE_SIZE_DEFAULT), ACTIVITY_PAGE_SIZE_MAX)
    const page = await this._activityRepository.findPage(
      dto.organizationId, dto.filters, decodeActivityCursor(dto.cursor), limit,
    )
    return {
      items: page.items.map(entry => ({ ...entry, ...describeActivity(entry.type, entry.metadata) })),
      nextCursor: page.nextCursor,
    }
  }
}
