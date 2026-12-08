import type { OrganizationArchiveRepository } from '../../../domain/organization/repository/OrganizationArchiveRepository.js'
import { passVoidingCutoff } from '../../../domain/organization/archive.js'
import type { PassVoidingGateway } from '../ports.js'
import type { UseCase } from '../../common/UseCase.js'

/**
 * Al vencer la gracia de un negocio archivado, sus pases instalados se anulan en
 * Apple/Google Wallet (el cliente ve la tarjeta como inválida). No antes: anular no se
 * puede deshacer de forma confiable en los teléfonos y el dueño aún podía restaurarlo.
 *
 * Primero se reclama el negocio (así el pase que el iPhone descarga tras el aviso ya sale
 * anulado y otra instancia no lo repite) y luego se avisa a los teléfonos. Devuelve
 * cuántos negocios procesó.
 */
export class VoidArchivedOrganizationPassesUseCase implements UseCase<Date | undefined, number> {
  constructor(
    private readonly _archiveRepository: OrganizationArchiveRepository,
    private readonly _passVoiding: PassVoidingGateway,
  ) {}

  async run(now: Date = new Date()): Promise<number> {
    const organizationIds = await this._archiveRepository.findDueForPassVoiding(passVoidingCutoff(now))
    let voided = 0
    for (const organizationId of organizationIds) {
      if (!(await this._archiveRepository.claimPassVoiding(organizationId, now))) continue
      await this._passVoiding.voidPasses(organizationId)
      voided++
    }
    return voided
  }
}
