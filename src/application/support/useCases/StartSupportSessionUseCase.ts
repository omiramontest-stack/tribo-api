import type { SupportRepository } from '../../../domain/support/repository/SupportRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { SupportAccessMode, SupportSession } from '../../../domain/support/entities/SupportSession.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'
import { generateSupportToken, hashSupportToken } from '../supportToken.js'

export const SUPPORT_SESSION_TTL_MINUTES = 45
export const MIN_REASON_LENGTH = 10

export interface StartSupportSessionDto {
  staffAdminId: string
  targetAdminId: string
  organizationId: string
  reason: string
  mode: SupportAccessMode
  ip?: string | null
  userAgent?: string | null
}

export interface StartSupportSessionResult {
  session: SupportSession
  /** Token en claro: solo se entrega una vez, para la cookie. */
  token: string
}

export class StartSupportSessionUseCase implements UseCase<StartSupportSessionDto, StartSupportSessionResult> {
  constructor(
    private readonly _supportRepo: SupportRepository,
    private readonly _orgRepo: OrganizationRepository,
    private readonly _now: () => Date = () => new Date(),
  ) {}

  async run(dto: StartSupportSessionDto): Promise<StartSupportSessionResult> {
    const staff = await this._supportRepo.findActiveStaff(dto.staffAdminId)
    if (!staff) throw new AppError('NOT_PLATFORM_STAFF', 'Only Tribo staff can start support sessions', 403)

    const reason = dto.reason.trim()
    if (reason.length < MIN_REASON_LENGTH) {
      throw new AppError('SUPPORT_REASON_REQUIRED', `Reason must have at least ${MIN_REASON_LENGTH} characters`, 400)
    }

    if (dto.mode === 'full' && staff.role !== 'superadmin') {
      throw new AppError('SUPPORT_MODE_NOT_ALLOWED', 'Only superadmins can start full-access sessions', 403)
    }

    if (dto.targetAdminId === dto.staffAdminId) {
      throw new AppError('INVALID_SUPPORT_TARGET', 'You cannot start a support session as yourself', 400)
    }

    const targetIsStaff = await this._supportRepo.findActiveStaff(dto.targetAdminId)
    if (targetIsStaff) {
      throw new AppError('INVALID_SUPPORT_TARGET', 'Support sessions cannot target Tribo staff', 403)
    }

    const isMember = await this._orgRepo.isMember(dto.targetAdminId, dto.organizationId)
    if (!isMember) throw new AppError('NOT_FOUND', 'Customer is not a member of this organization', 404)

    const accessAllowed = await this._supportRepo.isSupportAccessAllowed(dto.organizationId)
    if (!accessAllowed) {
      throw new AppError('SUPPORT_ACCESS_DISABLED', 'This organization has disabled support access', 403)
    }

    const token = generateSupportToken()
    const expiresAt = new Date(this._now().getTime() + SUPPORT_SESSION_TTL_MINUTES * 60_000)

    const session = await this._supportRepo.createSession({
      tokenHash: hashSupportToken(token),
      staffAdminId: dto.staffAdminId,
      targetAdminId: dto.targetAdminId,
      organizationId: dto.organizationId,
      mode: dto.mode,
      reason,
      ip: dto.ip ?? null,
      userAgent: dto.userAgent ?? null,
      expiresAt,
    })

    return { session, token }
  }
}
