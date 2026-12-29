import type { SupportSession } from './entities/SupportSession.js'

export type SupportDenialCode = 'SUPPORT_READ_ONLY' | 'SUPPORT_FORBIDDEN_ACTION' | 'SUPPORT_ORG_SCOPE'

export type SupportAccessDecision =
  | { allowed: true }
  | { allowed: false; code: SupportDenialCode; message: string }

export interface SupportRequest {
  method: string
  /** Patrón de la ruta de Fastify, p. ej. `/organizations/:orgId/wallets/:id`. */
  route: string
  params: Record<string, string | undefined>
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Siempre permitidas: mantener viva la sesión del empleado, salir del modo soporte y
 * pasar a otro negocio del mismo cliente (el caso de uso valida el alcance).
 */
export const SWITCH_SUPPORT_ORGANIZATION_ROUTE = '/support/sessions/current/organization'
const ALWAYS_ALLOWED = new Set([
  'POST /auth/refresh',
  'DELETE /support/sessions/current',
  `POST ${SWITCH_SUPPORT_ORGANIZATION_ROUTE}`,
])

/** Lecturas permitidas dentro de prefijos que de otro modo están bloqueados. */
const ALLOWED_READS = new Set(['GET /auth/me', 'GET /support/context'])

/**
 * Bloqueadas en cualquier modo: identidad/credenciales del cliente, dinero,
 * gestión de miembros, WhatsApp y anidar sesiones de soporte.
 */
function isForbiddenAction(method: string, route: string): boolean {
  const key = `${method} ${route}`
  if (ALLOWED_READS.has(key)) return false
  if (route.startsWith('/auth/')) return true
  if (route.startsWith('/support/')) return true
  if (SAFE_METHODS.has(method)) return false
  return (
    route.startsWith('/billing/') ||
    route === '/organizations' ||
    route.startsWith('/organizations/:id/members') ||
    route.startsWith('/organizations/:id/invitations') ||
    route.startsWith('/organizations/:id/whatsapp') ||
    route.startsWith('/organizations/:id/support-access') ||
    route.startsWith('/invitations/')
  )
}

/** La organización a la que apunta la ruta, si la ruta es de una organización. */
function targetOrganizationId(req: SupportRequest): string | undefined {
  if (req.params.orgId) return req.params.orgId
  if (req.route.startsWith('/organizations/:id')) return req.params.id
  return undefined
}

/**
 * Decide si una request hecha durante una sesión de soporte puede ejecutarse.
 * Política pura (sin I/O) para poder testearla de forma aislada.
 */
export function evaluateSupportAccess(session: SupportSession, req: SupportRequest): SupportAccessDecision {
  const method = req.method.toUpperCase()
  const key = `${method} ${req.route}`

  if (ALWAYS_ALLOWED.has(key)) return { allowed: true }

  if (isForbiddenAction(method, req.route)) {
    return { allowed: false, code: 'SUPPORT_FORBIDDEN_ACTION', message: 'This action is not available in support mode' }
  }

  const orgId = targetOrganizationId(req)
  if (orgId && orgId !== session.organizationId) {
    return { allowed: false, code: 'SUPPORT_ORG_SCOPE', message: 'Support session is limited to a single organization' }
  }

  if (!SAFE_METHODS.has(method) && session.mode === 'read_only') {
    return { allowed: false, code: 'SUPPORT_READ_ONLY', message: 'Support session is read-only' }
  }

  return { allowed: true }
}
