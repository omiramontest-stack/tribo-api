import fp from 'fastify-plugin'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { SupportSession } from '../../domain/support/entities/SupportSession.js'
import type { SupportAuditEntry } from '../../domain/support/repository/SupportRepository.js'
import { evaluateSupportAccess } from '../../domain/support/SupportAccessPolicy.js'
import { runAsSupportActor } from '../../infrastructure/support/supportActorContext.js'
import { COOKIE_OPTS } from '../utils/tokens.js'

export const SUPPORT_COOKIE = 'support_session'

declare module 'fastify' {
  interface FastifyRequest {
    /** Sesión de soporte vigente: el empleado está actuando como un cliente. */
    support?: SupportSession
    /** Había cookie de soporte pero la sesión expiró o terminó. */
    supportSessionInvalid?: boolean
  }
}

export interface SupportSessionPluginDeps {
  resolveSession: (token: string) => Promise<SupportSession | null>
  recordAccess: (entry: SupportAuditEntry) => Promise<void>
}

export function clearSupportCookie(reply: FastifyReply): FastifyReply {
  return reply.clearCookie(SUPPORT_COOKIE, { ...COOKIE_OPTS, maxAge: 0 })
}

/**
 * Modo soporte:
 *  - onRequest: resuelve la cookie `support_session` → `request.support`.
 *  - preHandler: aplica SupportAccessPolicy (solo lectura, acciones prohibidas, alcance de org).
 *  - onResponse: registra cada request en SupportAuditLog.
 * Debe registrarse después de @fastify/cookie y antes de las rutas.
 */
export function supportSessionPlugin(deps: SupportSessionPluginDeps) {
  return fp(async (app: FastifyInstance) => {
    // Estilo callback: `done` debe ejecutarse dentro de runAsSupportActor para que el
    // resto del ciclo de vida de la request herede el contexto (atribución de registros).
    app.addHook('onRequest', (request: FastifyRequest, reply: FastifyReply, done: (err?: Error) => void) => {
      const token = request.cookies?.[SUPPORT_COOKIE]
      if (!token) return done()

      deps.resolveSession(token).then(
        (session) => {
          if (!session) {
            request.supportSessionInvalid = true
            clearSupportCookie(reply)
            return done()
          }
          request.support = session
          runAsSupportActor(session.staffAdminId, () => done())
        },
        (err: Error) => done(err),
      )
    })

    app.addHook('preHandler', async (request: FastifyRequest, reply: FastifyReply) => {
      if (!request.support) return
      const route = request.routeOptions.url
      if (!route) return

      const decision = evaluateSupportAccess(request.support, {
        method: request.method,
        route,
        params: (request.params ?? {}) as Record<string, string | undefined>,
      })
      if (!decision.allowed) {
        return reply.code(403).send({ error: decision.code, message: decision.message })
      }
    })

    app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
      if (!request.support) return
      deps
        .recordAccess({
          sessionId: request.support.id,
          method: request.method,
          path: request.url.slice(0, 500),
          statusCode: reply.statusCode,
        })
        .catch((err) => request.log.warn({ err }, 'Failed to record support audit log'))
    })
  })
}
