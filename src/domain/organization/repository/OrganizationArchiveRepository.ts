import type { MemberRole } from '../entities/OrganizationMember.js'
import type { OrganizationArchive } from '../archive.js'

export interface ArchiveOrganizationParams {
  organizationId: string
  archivedBy: string
  reason: string | null
  archivedAt: Date
}

export interface OrganizationArchiveRepository {
  /** El negocio existe y no está archivado. */
  isActive(organizationId: string): Promise<boolean>
  findArchive(organizationId: string): Promise<OrganizationArchive | null>
  /** Negocios archivados de los que el admin es dueño (los más recientes primero). */
  findArchivedByOwner(adminId: string): Promise<OrganizationArchive[]>
  /** Rol del admin en el negocio, esté activo o archivado. */
  findRoleIncludingArchived(adminId: string, organizationId: string): Promise<MemberRole | null>
  /**
   * Archiva el negocio y, en la misma transacción, vence sus invitaciones pendientes y
   * cancela sus campañas programadas (al restaurarlo no deben salir campañas viejas).
   */
  archive(params: ArchiveOrganizationParams): Promise<void>
  restore(organizationId: string): Promise<void>
}
