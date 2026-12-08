import type { OrganizationArchiveRepository } from '../../../domain/organization/repository/OrganizationArchiveRepository.js'
import { canSelfRestore, daysLeftToRestore, selfRestoreDeadline } from '../../../domain/organization/archive.js'
import type { UseCase } from '../../common/UseCase.js'

export interface ArchivedOrganizationView {
  id: string
  name: string
  logoUrl: string | null
  archivedAt: string
  /** Hasta cuándo el dueño puede restaurarlo por su cuenta. */
  restoreDeadline: string
  daysLeftToRestore: number
  canRestore: boolean
}

/** Negocios archivados del dueño, con el plazo que le queda para restaurarlos. */
export class GetArchivedOrganizationsUseCase implements UseCase<string, ArchivedOrganizationView[]> {
  constructor(private readonly _archiveRepository: OrganizationArchiveRepository) {}

  async run(adminId: string): Promise<ArchivedOrganizationView[]> {
    const now = new Date()
    const archives = await this._archiveRepository.findArchivedByOwner(adminId)
    return archives.map(a => ({
      id: a.organizationId,
      name: a.name,
      logoUrl: a.logoUrl,
      archivedAt: a.archivedAt,
      restoreDeadline: selfRestoreDeadline(a.archivedAt).toISOString(),
      daysLeftToRestore: daysLeftToRestore(a.archivedAt, now),
      canRestore: canSelfRestore(a.archivedAt, now),
    }))
  }
}
