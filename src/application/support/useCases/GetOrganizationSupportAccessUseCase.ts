import type { SupportRepository } from '../../../domain/support/repository/SupportRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { SupportAccessLogEntry } from '../../../domain/support/entities/SupportSession.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

export interface GetOrganizationSupportAccessDto {
  requestingAdminId: string
  organizationId: string
}

export interface OrganizationSupportAccess {
  allowSupportAccess: boolean
  /** El usuario puede activar/desactivar el acceso (owner/admin). */
  canManage: boolean
  sessions: SupportAccessLogEntry[]
}

const HISTORY_LIMIT = 50

/** Transparencia: cualquier miembro puede ver cuándo y por qué entró el equipo de Tribo. */
export class GetOrganizationSupportAccessUseCase implements UseCase<GetOrganizationSupportAccessDto, OrganizationSupportAccess> {
  constructor(
    private readonly _supportRepo: SupportRepository,
    private readonly _orgRepo: OrganizationRepository,
  ) {}

  async run(dto: GetOrganizationSupportAccessDto): Promise<OrganizationSupportAccess> {
    const role = await this._orgRepo.getMemberRole(dto.requestingAdminId, dto.organizationId)
    if (!role) throw new AppError('FORBIDDEN', 'Not a member of this organization', 403)

    const [allowSupportAccess, sessions] = await Promise.all([
      this._supportRepo.isSupportAccessAllowed(dto.organizationId),
      this._supportRepo.listSessionsByOrganization(dto.organizationId, HISTORY_LIMIT),
    ])
    return { allowSupportAccess, canManage: role === 'owner' || role === 'admin', sessions }
  }
}
