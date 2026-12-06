import type { AnalyticsLayoutRepository } from '../../../domain/analytics/repository/AnalyticsLayoutRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import { DEFAULT_ANALYTICS_LAYOUT, sanitizeAnalyticsLayout, type AnalyticsLayout } from '../../../domain/analytics/sections/AnalyticsLayout.js'
import { AppError } from '../../common/AppError.js'

export interface MemberDto {
  organizationId: string
  adminId: string
}

async function assertMember(orgRepository: OrganizationRepository, dto: MemberDto) {
  if (!(await orgRepository.isMember(dto.adminId, dto.organizationId))) throw new AppError('FORBIDDEN', 'Forbidden', 403)
}

/** Tablero del miembro; sin personalizar devuelve la vista clásica. */
export class GetAnalyticsLayoutUseCase {
  constructor(
    private readonly _layoutRepository: AnalyticsLayoutRepository,
    private readonly _orgRepository: OrganizationRepository,
  ) {}

  async run(dto: MemberDto): Promise<AnalyticsLayout> {
    await assertMember(this._orgRepository, dto)
    return (await this._layoutRepository.find(dto.organizationId, dto.adminId)) ?? { ...DEFAULT_ANALYTICS_LAYOUT }
  }
}

export class SaveAnalyticsLayoutUseCase {
  constructor(
    private readonly _layoutRepository: AnalyticsLayoutRepository,
    private readonly _orgRepository: OrganizationRepository,
  ) {}

  async run(dto: MemberDto & { layout: unknown }): Promise<AnalyticsLayout> {
    await assertMember(this._orgRepository, dto)
    const layout = sanitizeAnalyticsLayout(dto.layout)
    await this._layoutRepository.save(dto.organizationId, dto.adminId, layout)
    return layout
  }
}
