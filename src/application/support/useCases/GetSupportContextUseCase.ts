import type { SupportRepository } from '../../../domain/support/repository/SupportRepository.js'
import type { StaffRole, SupportSession } from '../../../domain/support/entities/SupportSession.js'
import type { UseCase } from '../../common/UseCase.js'

export interface GetSupportContextDto {
  /** Admin autenticado (en modo soporte es el cliente, no el empleado). */
  adminId: string
  activeSession: SupportSession | null
}

export interface SupportContext {
  staffRole: StaffRole | null
  session: SupportSession | null
}

export class GetSupportContextUseCase implements UseCase<GetSupportContextDto, SupportContext> {
  constructor(private readonly _supportRepo: SupportRepository) {}

  async run(dto: GetSupportContextDto): Promise<SupportContext> {
    const realAdminId = dto.activeSession?.staffAdminId ?? dto.adminId
    const staff = await this._supportRepo.findActiveStaff(realAdminId)
    return { staffRole: staff?.role ?? null, session: dto.activeSession }
  }
}
