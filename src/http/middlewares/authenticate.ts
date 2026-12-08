import jwt from 'jsonwebtoken'
import type { FastifyRequest, FastifyReply } from 'fastify'
import { isOrganizationActive, sendOrganizationArchived } from '../utils/organizationStatus.js'

export interface JwtPayload {
  adminId: string
  email: string
  organizationId?: string
  emailVerified: boolean
}

declare module 'fastify' {
  interface FastifyRequest {
    admin: JwtPayload
  }
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  // Modo soporte: la sesión (resuelta por el plugin supportSession) tiene prioridad
  // sobre el token propio del empleado, que sigue viajando en el header/cookie.
  if (request.support) {
    const s = request.support
    request.admin = {
      adminId: s.targetAdminId,
      email: s.targetEmail,
      organizationId: s.organizationId,
      emailVerified: s.targetEmailVerified,
    }
    return
  }
  if (request.supportSessionInvalid) {
    return reply.code(401).send({ error: 'SUPPORT_SESSION_EXPIRED', message: 'Support session expired or ended' })
  }

  const token =
    request.headers.authorization?.startsWith('Bearer ')
      ? request.headers.authorization.slice(7)
      : request.cookies.access_token
  if (!token) return reply.code(401).send({ error: 'Unauthorized' })

  try {
    const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET!) as JwtPayload
    request.admin = payload
  } catch {
    return reply.code(401).send({ error: 'Token expired or invalid' })
  }
}

export function isValidAdminRequest(request: { cookies?: { access_token?: string }; headers?: { authorization?: string } }): boolean {
  const token =
    request.headers?.authorization?.startsWith('Bearer ')
      ? request.headers.authorization.slice(7)
      : request.cookies?.access_token
  if (!token) return false
  try {
    jwt.verify(token, process.env.JWT_ACCESS_SECRET!)
    return true
  } catch {
    return false
  }
}

export async function requireOrgContext(request: FastifyRequest, reply: FastifyReply) {
  const organizationId = request.admin?.organizationId
  if (!organizationId) {
    return reply.code(403).send({ error: 'No organization context. Call /auth/switch-org first.' })
  }
  // Un token emitido antes de archivar el negocio ya no permite operarlo.
  if (!(await isOrganizationActive(request, organizationId))) return sendOrganizationArchived(reply)
}
