import type { SupportRepository } from '../../../domain/support/repository/SupportRepository.js'
import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import { isSupportSessionActive, type SupportSession } from '../../../domain/support/entities/SupportSession.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'
import { generateSupportToken, hashSupportToken } from '../supportToken.js'

export interface SwitchSupportOrganizationDto {
  /** Token de la sesión de soporte vigente (cookie). */
  token: string
  organizationId: string
  ip?: string | null
  userAgent?: string | null
}

export interface SwitchSupportOrganizationResult {
  session: SupportSession
  /** Token en claro de la nueva sesión: solo se entrega una vez, para la cookie. */
  token: string
}

/**
 * Durante el modo soporte, pasa a otro negocio del mismo cliente (como su selector de
 * negocios). Cada negocio queda en su propia sesión para que la auditoría y el historial
 * que ve cada negocio sigan separados:
 *  - mismo empleado, cliente, modo y motivo;
 *  - el cliente debe ser miembro del negocio y el negocio debe permitir soporte;
 *  - la nueva sesión vence cuando vencía la anterior (cambiar no alarga el acceso).
 */
export class SwitchSupportOrganizationUseCase implements UseCase<SwitchSupportOrganizationDto, SwitchSupportOrganizationResult> {
  constructor(
    private readonly _supportRepo: SupportRepository,
    private readonly _orgRepo: OrganizationRepository,
    private readonly _now: () => Date = () => new Date(),
  ) {}

  async run(dto: SwitchSupportOrganizationDto): Promise<SwitchSupportOrganizationResult> {
    const now = this._now()
    const current = await this._supportRepo.findSessionByTokenHash(hashSupportToken(dto.token))
    if (!current || !isSupportSessionActive(current, now)) {
      throw new AppError('SUPPORT_SESSION_EXPIRED', 'Support session expired or ended', 401)
    }
    if (current.organizationId === dto.organizationId) return { session: current, token: dto.token }

    // El empleado pudo haber sido dado de baja durante la sesión.
    const staff = await this._supportRepo.findActiveStaff(current.staffAdminId)
    if (!staff) throw new AppError('NOT_PLATFORM_STAFF', 'Only Tribo staff can use support sessions', 403)

    const isMember = await this._orgRepo.isMember(current.targetAdminId, dto.organizationId)
    if (!isMember) throw new AppError('NOT_FOUND', 'Customer is not a member of this organization', 404)

    const accessAllowed = await this._supportRepo.isSupportAccessAllowed(dto.organizationId)
    if (!accessAllowed) {
      throw new AppError('SUPPORT_ACCESS_DISABLED', 'This organization has disabled support access', 403)
    }

    const token = generateSupportToken()
    // Primero se crea la nueva: si falla, el empleado sigue en la sesión actual.
    const session = await this._supportRepo.createSession({
      tokenHash: hashSupportToken(token),
      staffAdminId: current.staffAdminId,
      targetAdminId: current.targetAdminId,
      organizationId: dto.organizationId,
      mode: current.mode,
      reason: current.reason,
      ip: dto.ip ?? null,
      userAgent: dto.userAgent ?? null,
      expiresAt: new Date(current.expiresAt),
    })
    await this._supportRepo.endSession(current.id, now)

    return { session, token }
  }
}
