import type { SupportRepository } from '../../../domain/support/repository/SupportRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

export interface UpdateOrganizationSupportAccessDto {
  requestingAdminId: string
  organizationId: string
  allowed: boolean
}

/** Solo owner/admin. Al revocar el acceso se cierran de inmediato las sesiones activas. */
export class UpdateOrganizationSupportAccessUseCase implements UseCase<UpdateOrganizationSupportAccessDto, { allowSupportAccess: boolean }> {
  constructor(
    private readonly _supportRepo: SupportRepository,
    private readonly _orgRepo: OrganizationRepository,
    private readonly _now: () => Date = () => new Date(),
  ) {}

  async run(dto: UpdateOrganizationSupportAccessDto): Promise<{ allowSupportAccess: boolean }> {
    const role = await this._orgRepo.getMemberRole(dto.requestingAdminId, dto.organizationId)
    if (role !== 'owner' && role !== 'admin') {
      throw new AppError('FORBIDDEN', 'Only owners and admins can change support access', 403)
    }

    await this._supportRepo.setSupportAccessAllowed(dto.organizationId, dto.allowed)
    if (!dto.allowed) {
      await this._supportRepo.endActiveSessionsByOrganization(dto.organizationId, this._now())
    }
    return { allowSupportAccess: dto.allowed }
  }
}
