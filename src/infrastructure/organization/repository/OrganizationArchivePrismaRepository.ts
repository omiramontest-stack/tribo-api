import type { PrismaClient } from '@prisma/client'
import type { ArchiveOrganizationParams, OrganizationArchiveRepository } from '../../../domain/organization/repository/OrganizationArchiveRepository.js'
import type { OrganizationArchive } from '../../../domain/organization/archive.js'
import type { MemberRole } from '../../../domain/organization/entities/OrganizationMember.js'

const ARCHIVE_SELECT = {
  id: true,
  name: true,
  logoUrl: true,
  billingOrganizationId: true,
  deletedAt: true,
  archivedBy: true,
  archiveReason: true,
} as const

interface ArchiveRow {
  id: string
  name: string
  logoUrl: string | null
  billingOrganizationId: string | null
  deletedAt: Date | null
  archivedBy: string | null
  archiveReason: string | null
}

/** En la base, `Organization.deletedAt` es la fecha de archivado. */
export class OrganizationArchivePrismaRepository implements OrganizationArchiveRepository {
  constructor(private readonly _db: PrismaClient) {}

  async isActive(organizationId: string): Promise<boolean> {
    const count = await this._db.organization.count({ where: { id: organizationId, deletedAt: null } })
    return count > 0
  }

  async findArchive(organizationId: string): Promise<OrganizationArchive | null> {
    const row = await this._db.organization.findFirst({
      where: { id: organizationId, deletedAt: { not: null } },
      select: ARCHIVE_SELECT,
    })
    return row ? toArchive(row) : null
  }

  async findArchivedByOwner(adminId: string): Promise<OrganizationArchive[]> {
    const rows = await this._db.organization.findMany({
      where: { deletedAt: { not: null }, members: { some: { adminId, role: 'owner', deletedAt: null } } },
      select: ARCHIVE_SELECT,
      orderBy: { deletedAt: 'desc' },
    })
    return rows.map(toArchive)
  }

  async findRoleIncludingArchived(adminId: string, organizationId: string): Promise<MemberRole | null> {
    const member = await this._db.organizationMember.findFirst({
      where: { adminId, organizationId, deletedAt: null },
      select: { role: true },
    })
    return (member?.role as MemberRole | undefined) ?? null
  }

  async archive(p: ArchiveOrganizationParams): Promise<void> {
    await this._db.$transaction([
      this._db.organization.update({
        where: { id: p.organizationId },
        data: { deletedAt: p.archivedAt, archivedBy: p.archivedBy, archiveReason: p.reason },
      }),
      this._db.invitation.updateMany({
        where: { organizationId: p.organizationId, status: 'pending', deletedAt: null },
        data: { status: 'expired', deletedAt: p.archivedAt },
      }),
      this._db.campaign.updateMany({
        where: { organizationId: p.organizationId, status: 'scheduled', deletedAt: null },
        data: { status: 'cancelled' },
      }),
    ])
  }

  async restore(organizationId: string): Promise<void> {
    await this._db.organization.update({
      where: { id: organizationId },
      data: { deletedAt: null, archivedBy: null, archiveReason: null, passesVoidedAt: null },
    })
  }

  async findDueForPassVoiding(archivedBefore: Date): Promise<string[]> {
    const rows = await this._db.organization.findMany({
      where: { deletedAt: { lte: archivedBefore }, passesVoidedAt: null },
      select: { id: true },
    })
    return rows.map(r => r.id)
  }

  async claimPassVoiding(organizationId: string, voidedAt: Date): Promise<boolean> {
    const { count } = await this._db.organization.updateMany({
      where: { id: organizationId, deletedAt: { not: null }, passesVoidedAt: null },
      data: { passesVoidedAt: voidedAt },
    })
    return count > 0
  }

  async arePassesVoided(organizationId: string): Promise<boolean> {
    const count = await this._db.organization.count({ where: { id: organizationId, passesVoidedAt: { not: null } } })
    return count > 0
  }
}

/** Solo para filas filtradas por `deletedAt: { not: null }`. */
function toArchive(row: ArchiveRow): OrganizationArchive {
  return {
    organizationId: row.id,
    name: row.name,
    logoUrl: row.logoUrl,
    billingOrganizationId: row.billingOrganizationId,
    archivedAt: (row.deletedAt as Date).toISOString(),
    archivedBy: row.archivedBy,
    reason: row.archiveReason,
  }
}
