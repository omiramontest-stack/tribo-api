import type { OrganizationRepository } from '../../../domain/organization/repository/OrganizationRepository.js'
import type { Organization } from '../../../domain/organization/entities/Organization.js'
import type { MemberRole } from '../../../domain/organization/entities/OrganizationMember.js'
import type { UseCase } from '../../common/UseCase.js'

/** Negocio del usuario con su rol: el front decide qué acciones mostrar (p. ej. "Nuevo negocio"). */
export type MyOrganization = Organization & { role: MemberRole }

export class GetMyOrganizationsUseCase implements UseCase<string, MyOrganization[]> {
  constructor(private readonly _orgRepository: OrganizationRepository) {}

  async run(adminId: string): Promise<MyOrganization[]> {
    const memberships = await this._orgRepository.findMembershipsByAdminId(adminId)
    return memberships.map(({ organization, role }) => ({ ...organization, role }))
  }
}
