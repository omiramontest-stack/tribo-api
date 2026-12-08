import type { FastifyReply, FastifyRequest } from 'fastify'

/**
 * Estado de los negocios para las rutas. Se registra una vez en la app
 * (`app.decorate('organizationStatus', …)`) y lo heredan todas las rutas.
 */
export interface OrganizationStatusChecker {
  isActive(organizationId: string): Promise<boolean>
  /** Sus pases deben mostrarse anulados (negocio archivado y gracia vencida). */
  arePassesVoided(organizationId: string): Promise<boolean>
}

declare module 'fastify' {
  interface FastifyInstance {
    organizationStatus: OrganizationStatusChecker
  }
}

export const ORGANIZATION_ARCHIVED = 'ORGANIZATION_ARCHIVED'
const HTTP_FORBIDDEN = 403
/** Páginas públicas del pase: el recurso existió pero el negocio ya no está activo. */
const HTTP_GONE = 410

export function isOrganizationActive(request: FastifyRequest, organizationId: string): Promise<boolean> {
  return request.server.organizationStatus.isActive(organizationId)
}

/** Panel: el negocio del token está archivado (el front cambia a otro negocio). */
export function sendOrganizationArchived(reply: FastifyReply) {
  return reply.code(HTTP_FORBIDDEN).send({ error: ORGANIZATION_ARCHIVED, message: 'Este negocio está archivado' })
}

/** Cliente final: su pase es de un negocio archivado (no se descarga ni se muestra). */
export function sendPassOrganizationGone(reply: FastifyReply) {
  return reply.code(HTTP_GONE).send({ error: ORGANIZATION_ARCHIVED, message: 'Este negocio ya no está activo' })
}
