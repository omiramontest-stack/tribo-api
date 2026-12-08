import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { OrganizationArchiveRepository } from '../../../domain/organization/repository/OrganizationArchiveRepository.js'
import type { SharedPlanRepository } from '../../../domain/billing/repository/SharedPlanRepository.js'
import type { BillingRepository } from '../../../domain/billing/repository/BillingRepository.js'
import { renewableStripeSubscriptionId } from '../../../domain/billing/entities/Subscription.js'
import { cleanArchiveReason, matchesConfirmationName } from '../../../domain/organization/archive.js'
import type { MessagingSessionGateway, PlanChangedNotifier, SubscriptionRenewalGateway } from '../ports.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

export interface ArchiveOrganizationDto {
  organizationId: string
  requestingAdminId: string
  /** Nombre del negocio escrito por el dueño para confirmar. */
  confirmationName: string
  reason?: string | null
}

const HTTP_BAD_REQUEST = 400
const HTTP_FORBIDDEN = 403
const HTTP_NOT_FOUND = 404
const HTTP_CONFLICT = 409
const HTTP_BAD_GATEWAY = 502

/**
 * Archiva un negocio (soft delete). Solo el dueño, confirmando con el nombre.
 *
 * 1. Si paga un plan compartido con otros negocios activos, no se archiva: les
 *    cortaría el servicio. Primero hay que archivarlos o desvincularlos.
 * 2. Su suscripción de Stripe deja de renovarse (termina al final del periodo pagado).
 *    Va primero: si Stripe falla no se archiva, para no seguir cobrando un negocio cerrado.
 * 3. Se archiva junto con sus invitaciones y campañas programadas.
 * 4. Se cierra su sesión de WhatsApp.
 */
export class ArchiveOrganizationUseCase implements UseCase<ArchiveOrganizationDto, void> {
  constructor(
    private readonly _orgRepository: OrganizationRepository,
    private readonly _archiveRepository: OrganizationArchiveRepository,
    private readonly _sharedPlanRepository: SharedPlanRepository,
    private readonly _billingRepository: BillingRepository,
    private readonly _subscriptionRenewal: SubscriptionRenewalGateway,
    private readonly _messaging: MessagingSessionGateway,
    private readonly _onPlanChanged: PlanChangedNotifier,
  ) {}

  async run(dto: ArchiveOrganizationDto): Promise<void> {
    const organization = await this._orgRepository.findById(dto.organizationId)
    const role = await this._orgRepository.getMemberRole(dto.requestingAdminId, dto.organizationId)
    if (!organization || !role) throw new AppError('ORGANIZATION_NOT_FOUND', 'Negocio no encontrado', HTTP_NOT_FOUND)
    if (role !== 'owner') throw new AppError('FORBIDDEN', 'Solo el dueño puede archivar el negocio', HTTP_FORBIDDEN)
    if (!matchesConfirmationName(organization.name, dto.confirmationName)) {
      throw new AppError('CONFIRMATION_MISMATCH', 'El nombre no coincide con el del negocio', HTTP_BAD_REQUEST)
    }

    await this.assertHasNoIncludedOrganizations(dto.organizationId)
    const stoppedSubscriptionId = await this.stopRenewal(dto.organizationId)

    try {
      await this._archiveRepository.archive({
        organizationId: dto.organizationId,
        archivedBy: dto.requestingAdminId,
        reason: cleanArchiveReason(dto.reason),
        archivedAt: new Date(),
      })
    } catch (error) {
      // El negocio sigue activo: su suscripción debe seguir renovándose.
      if (stoppedSubscriptionId) await this._subscriptionRenewal.setCancelAtPeriodEnd(stoppedSubscriptionId, false).catch(() => {})
      throw error
    }
    this._onPlanChanged(dto.organizationId)
    await this._messaging.disconnect(dto.organizationId)
  }

  private async assertHasNoIncludedOrganizations(organizationId: string): Promise<void> {
    const planOrganizations = await this._sharedPlanRepository.findPlanOrganizations(organizationId)
    const included = planOrganizations.filter(o => o.id !== organizationId)
    if (!included.length) return
    const names = included.map(o => o.name).join(', ')
    throw new AppError(
      'HAS_INCLUDED_ORGANIZATIONS',
      `Este negocio paga el plan de: ${names}. Archívalos primero para no dejarlos sin servicio.`,
      HTTP_CONFLICT,
    )
  }

  /** Detiene la renovación en Stripe; devuelve la suscripción detenida (o `null` si no había). */
  private async stopRenewal(organizationId: string): Promise<string | null> {
    const subscription = await this._billingRepository.findSubscriptionByOrg(organizationId)
    const stripeSubscriptionId = renewableStripeSubscriptionId(subscription)
    if (!stripeSubscriptionId) return null
    try {
      await this._subscriptionRenewal.setCancelAtPeriodEnd(stripeSubscriptionId, true)
      return stripeSubscriptionId
    } catch {
      throw new AppError('BILLING_UNAVAILABLE', 'No pudimos detener tu suscripción. Intenta de nuevo en unos minutos.', HTTP_BAD_GATEWAY)
    }
  }
}
