import type { FastifyInstance } from 'fastify'
import type { GetOnboardingProgressUseCase } from '../../application/onboarding/useCases/GetOnboardingProgressUseCase.js'
import { authenticate, requireOrgContext } from '../middlewares/authenticate.js'

export function onboardingRoutes(getOnboardingProgress: GetOnboardingProgressUseCase) {
  return async (app: FastifyInstance) => {
    app.addHook('preHandler', authenticate)
    app.addHook('preHandler', requireOrgContext)

    // Guía "Primeros pasos": qué ya hizo el negocio (calculado con datos reales).
    app.get('/organizations/:orgId/onboarding-progress', async (request, reply) => {
      const { orgId } = request.params as { orgId: string }
      if (orgId !== request.admin.organizationId) return reply.code(403).send({ error: 'Forbidden' })
      reply.send(await getOnboardingProgress.run({ organizationId: orgId, adminId: request.admin.adminId }))
    })
  }
}
