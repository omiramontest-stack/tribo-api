import type { OrganizationArchiveRepository } from '../../../domain/organization/repository/OrganizationArchiveRepository.js'
import type { BillingRepository } from '../../../domain/billing/repository/BillingRepository.js'
import { renewableStripeSubscriptionId } from '../../../domain/billing/entities/Subscription.js'
import { canSelfRestore } from '../../../domain/organization/archive.js'
import type { SharedPlanSummary } from '../../../domain/billing/sharedPlan.js'
import type { PlanChangedNotifier, SubscriptionRenewalGateway } from '../ports.js'
import type { UseCase } from '../../common/UseCase.js'
import { AppError } from '../../common/AppError.js'

export interface RestoreOrganizationDto {
  organizationId: string
  requestingAdminId: string
}

/** Resumen del plan compartido de un negocio (cupo de negocios del pagador). */
export type SharedPlanReader = { run(organizationId: string): Promise<SharedPlanSummary> }

const HTTP_FORBIDDEN = 403
const HTTP_NOT_FOUND = 404
const HTTP_CONFLICT = 409
const HTTP_BAD_GATEWAY = 502

/**
 * Restaura un negocio archivado tal como estaba (wallets, pases, miembros, saldos).
 * Solo el dueño y dentro de la gracia; después, solo el equipo de Tribo.
 *
 * - Si su plan lo paga otro negocio, ese negocio debe estar activo y tener cupo.
 * - Si su suscripción de Stripe aún no termina, vuelve a renovarse. Si ya terminó, el
 *   negocio vuelve sin plan y el flujo de pago normal le pide suscribirse.
 * - Las campañas canceladas siguen canceladas y WhatsApp se vuelve a conectar con QR.
 */
export class RestoreOrganizationUseCase implements UseCase<RestoreOrganizationDto, void> {
  constructor(
    private readonly _archiveRepository: OrganizationArchiveRepository,
    private readonly _billingRepository: BillingRepository,
    private readonly _sharedPlan: SharedPlanReader,
    private readonly _subscriptionRenewal: SubscriptionRenewalGateway,
    private readonly _onPlanChanged: PlanChangedNotifier,
  ) {}

  async run(dto: RestoreOrganizationDto): Promise<void> {
    const archive = await this._archiveRepository.findArchive(dto.organizationId)
    const role = await this._archiveRepository.findRoleIncludingArchived(dto.requestingAdminId, dto.organizationId)
    if (!archive || !role) throw new AppError('ORGANIZATION_NOT_ARCHIVED', 'No hay un negocio archivado con ese id', HTTP_NOT_FOUND)
    if (role !== 'owner') throw new AppError('FORBIDDEN', 'Solo el dueño puede restaurar el negocio', HTTP_FORBIDDEN)
    if (!canSelfRestore(archive.archivedAt)) {
      throw new AppError('ARCHIVE_GRACE_EXPIRED', 'Pasó el plazo para restaurarlo. Escríbenos y lo recuperamos por ti.', HTTP_FORBIDDEN)
    }

    if (archive.billingOrganizationId) await this.assertPayerHasRoom(archive.billingOrganizationId, dto.organizationId)
    await this.resumeRenewal(dto.organizationId)

    await this._archiveRepository.restore(dto.organizationId)
    this._onPlanChanged(dto.organizationId)
  }

  private async assertPayerHasRoom(payerOrganizationId: string, organizationId: string): Promise<void> {
    if (!(await this._archiveRepository.isActive(payerOrganizationId))) {
      throw new AppError('PAYER_ARCHIVED', 'El negocio que paga tu plan está archivado. Restáuralo primero.', HTTP_CONFLICT)
    }
    // El archivado no cuenta en el cupo: hace falta un lugar libre para que vuelva.
    const summary = await this._sharedPlan.run(organizationId)
    if (summary.available === 0) {
      throw new AppError(
        'ORGANIZATION_LIMIT_REACHED',
        `El plan de ${summary.payerName} ya tiene ${summary.used} de ${summary.maxOrganizations} negocios. Sube de plan o archiva otro.`,
        HTTP_CONFLICT,
      )
    }
  }

  private async resumeRenewal(organizationId: string): Promise<void> {
    const subscription = await this._billingRepository.findSubscriptionByOrg(organizationId)
    const stripeSubscriptionId = renewableStripeSubscriptionId(subscription)
    if (!stripeSubscriptionId) return
    try {
      await this._subscriptionRenewal.setCancelAtPeriodEnd(stripeSubscriptionId, false)
    } catch {
      throw new AppError('BILLING_UNAVAILABLE', 'No pudimos reactivar tu suscripción. Intenta de nuevo en unos minutos.', HTTP_BAD_GATEWAY)
    }
  }
}
