import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import { authenticate } from '../middlewares/authenticate.js'
import { COOKIE_OPTS } from '../utils/tokens.js'
import { SUPPORT_COOKIE, clearSupportCookie } from '../plugins/supportSession.js'
import type { SearchCustomersUseCase } from '../../application/support/useCases/SearchCustomersUseCase.js'
import type { StartSupportSessionUseCase } from '../../application/support/useCases/StartSupportSessionUseCase.js'
import type { EndSupportSessionUseCase } from '../../application/support/useCases/EndSupportSessionUseCase.js'
import type { SwitchSupportOrganizationUseCase } from '../../application/support/useCases/SwitchSupportOrganizationUseCase.js'
import { SWITCH_SUPPORT_ORGANIZATION_ROUTE } from '../../domain/support/SupportAccessPolicy.js'
import type { GetSupportContextUseCase } from '../../application/support/useCases/GetSupportContextUseCase.js'
import type { GetOrganizationSupportAccessUseCase } from '../../application/support/useCases/GetOrganizationSupportAccessUseCase.js'
import type { UpdateOrganizationSupportAccessUseCase } from '../../application/support/useCases/UpdateOrganizationSupportAccessUseCase.js'

const updateAccessSchema = z.object({
  allowed: z.boolean(),
})

const switchOrganizationSchema = z.object({
  organizationId: z.string().min(1),
})

const searchSchema = z.object({
  q: z.string().max(200).default(''),
})

const startSessionSchema = z.object({
  targetAdminId: z.string().min(1),
  organizationId: z.string().min(1),
  reason: z.string().min(1).max(500),
  mode: z.enum(['read_only', 'full']).default('read_only'),
})

export function supportRoutes(
  getSupportContext: GetSupportContextUseCase,
  searchCustomers: SearchCustomersUseCase,
  startSupportSession: StartSupportSessionUseCase,
  endSupportSession: EndSupportSessionUseCase,
  getOrganizationSupportAccess: GetOrganizationSupportAccessUseCase,
  updateOrganizationSupportAccess: UpdateOrganizationSupportAccessUseCase,
  switchSupportOrganization: SwitchSupportOrganizationUseCase,
) {
  return async (app: FastifyInstance) => {
    /** ¿Es empleado de Tribo? ¿Hay una sesión de soporte activa? */
    app.get('/support/context', { preHandler: authenticate }, async (request, reply) => {
      reply.send(await getSupportContext.run({
        adminId: request.admin.adminId,
        activeSession: request.support ?? null,
      }))
    })

    app.get('/support/customers', { preHandler: authenticate }, async (request, reply) => {
      const query = searchSchema.safeParse(request.query)
      if (!query.success) return reply.code(400).send({ error: 'Invalid input', details: query.error.flatten() })

      reply.send(await searchCustomers.run({ staffAdminId: request.admin.adminId, query: query.data.q }))
    })

    app.post('/support/sessions', { preHandler: authenticate }, async (request, reply) => {
      const body = startSessionSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      const { session, token } = await startSupportSession.run({
        staffAdminId: request.admin.adminId,
        ...body.data,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      })

      const maxAge = Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 1000)
      reply
        .setCookie(SUPPORT_COOKIE, token, { ...COOKIE_OPTS, maxAge })
        .code(201)
        .send({ session })
    })

    /** En modo soporte: pasar a otro negocio del mismo cliente (nueva sesión, misma vigencia). */
    app.post(SWITCH_SUPPORT_ORGANIZATION_ROUTE, async (request, reply) => {
      const token = request.cookies?.[SUPPORT_COOKIE]
      if (!token || !request.support) {
        return reply.code(401).send({ error: 'SUPPORT_SESSION_EXPIRED', message: 'Support session expired or ended' })
      }
      const body = switchOrganizationSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      const { session, token: newToken } = await switchSupportOrganization.run({
        token,
        organizationId: body.data.organizationId,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      })

      const maxAge = Math.floor((new Date(session.expiresAt).getTime() - Date.now()) / 1000)
      reply.setCookie(SUPPORT_COOKIE, newToken, { ...COOKIE_OPTS, maxAge }).send({ session })
    })

    // ── Lado del cliente: permiso e historial de accesos del equipo de Tribo ──

    app.get('/organizations/:id/support-access', { preHandler: authenticate }, async (request, reply) => {
      const { id } = request.params as { id: string }
      reply.send(await getOrganizationSupportAccess.run({ requestingAdminId: request.admin.adminId, organizationId: id }))
    })

    app.patch('/organizations/:id/support-access', { preHandler: authenticate }, async (request, reply) => {
      const { id } = request.params as { id: string }
      const body = updateAccessSchema.safeParse(request.body)
      if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })

      reply.send(await updateOrganizationSupportAccess.run({
        requestingAdminId: request.admin.adminId,
        organizationId: id,
        allowed: body.data.allowed,
      }))
    })

    /** Sale del modo soporte. No requiere auth: solo invalida la cookie si existe. */
    app.delete('/support/sessions/current', async (request, reply) => {
      const token = request.cookies?.[SUPPORT_COOKIE]
      if (token) await endSupportSession.run(token)
      clearSupportCookie(reply).code(204).send()
    })
  }
}
