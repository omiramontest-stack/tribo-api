import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import { authenticate, requireOrgContext } from '../middlewares/authenticate.js'

/**
 * Valida que una URL pertenezca al host permitido (FRONTEND_URL).
 * Previene open redirects post-pago que pueden usarse para phishing.
 */
function isAllowedRedirectUrl(url: string): boolean {
  try {
    const allowed = new URL(process.env.FRONTEND_URL ?? 'http://localhost:5173')
    const target = new URL(url)
    return target.host === allowed.host
  } catch {
    return false
  }
}

function allowedUrl() {
  const expectedHost = new URL(process.env.FRONTEND_URL ?? 'http://localhost:5173').host
  return z.string().url().refine(isAllowedRedirectUrl, {
    message: `URL must belong to the allowed domain (expected host: ${expectedHost})`,
  })
}
import type { GetBillingStatusUseCase } from '../../application/billing/useCases/GetBillingStatusUseCase.js'
import type { CreateCheckoutSessionUseCase } from '../../application/billing/useCases/CreateCheckoutSessionUseCase.js'
import type { BuyCreditsUseCase } from '../../application/billing/useCases/BuyCreditsUseCase.js'
import type { HandleStripeWebhookUseCase } from '../../application/billing/useCases/HandleStripeWebhookUseCase.js'
import type { BillingRepository } from '../../domain/billing/repository/BillingRepository.js'
import type { SharedPlanRepository } from '../../domain/billing/repository/SharedPlanRepository.js'
import type { StripeService } from '../../infrastructure/billing/stripe/StripeService.js'

const checkoutSchema = z.object({
  planSlug: z.enum(['base', 'pro']),
  successUrl: allowedUrl(),
  cancelUrl: allowedUrl(),
})

const buyCreditsSchema = z.object({
  packId: z.string(),
  successUrl: allowedUrl(),
  cancelUrl: allowedUrl(),
})

export function billingRoutes(
  getBillingStatus: GetBillingStatusUseCase,
  createCheckout: CreateCheckoutSessionUseCase,
  buyCredits: BuyCreditsUseCase,
  handleWebhook: HandleStripeWebhookUseCase,
  billingRepo: BillingRepository,
  stripeService: StripeService,
  sharedPlanRepo: SharedPlanRepository,
) {
  /** Un negocio incluido en el plan de otro no contrata ni administra su propio plan. */
  async function isIncludedInSharedPlan(organizationId: string): Promise<boolean> {
    const payerId = await sharedPlanRepo.findPayerOrganizationId(organizationId)
    return payerId !== null && payerId !== organizationId
  }
  const INCLUDED_IN_SHARED_PLAN = {
    error: 'INCLUDED_IN_SHARED_PLAN',
    message: 'Este negocio está incluido en el plan de otro negocio. Administra el plan desde ese negocio.',
  } as const
  const CONFLICT_STATUS = 409

  return async (app: FastifyInstance) => {
    // Webhook en scope aislado para capturar raw body
    app.register(async (webhookScope) => {
      webhookScope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) => {
        done(null, body)
      })

      webhookScope.post('/billing/webhook', async (request, reply) => {
        const signature = request.headers['stripe-signature'] as string
        if (!signature) return reply.code(400).send({ error: 'Missing stripe-signature' })
        await handleWebhook.run(request.body as Buffer, signature)
        reply.send({ received: true })
      })
    })

    // Rutas autenticadas
    app.register(async (authed) => {
      authed.addHook('preHandler', authenticate)
      authed.addHook('preHandler', requireOrgContext)

      authed.get('/billing/status', async (request, reply) => {
        reply.send(await getBillingStatus.run(request.admin.organizationId!))
      })

      authed.get('/billing/plans', async (_request, reply) => {
        reply.send(await billingRepo.findAllActivePlans())
      })

      authed.get('/billing/sms-packs', async (_request, reply) => {
        reply.send(await billingRepo.findAllActivePacks())
      })

      authed.post('/billing/checkout', async (request, reply) => {
        if (!request.admin.emailVerified) {
          return reply.code(403).send({ error: 'EMAIL_NOT_VERIFIED', message: 'Verifica tu correo electrónico para continuar' })
        }
        const body = checkoutSchema.safeParse(request.body)
        if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })
        if (await isIncludedInSharedPlan(request.admin.organizationId!)) {
          return reply.code(CONFLICT_STATUS).send(INCLUDED_IN_SHARED_PLAN)
        }
        reply.send(await createCheckout.run({
          ...body.data,
          organizationId: request.admin.organizationId!,
          adminId: request.admin.adminId,
        }))
      })

      authed.post('/billing/buy-credits', async (request, reply) => {
        if (!request.admin.emailVerified) {
          return reply.code(403).send({ error: 'EMAIL_NOT_VERIFIED', message: 'Verifica tu correo electrónico para continuar' })
        }
        const body = buyCreditsSchema.safeParse(request.body)
        if (!body.success) return reply.code(400).send({ error: 'Invalid input', details: body.error.flatten() })
        reply.send(await buyCredits.run({
          ...body.data,
          organizationId: request.admin.organizationId!,
        }))
      })

      authed.post('/billing/portal', async (request, reply) => {
        const rawReturnUrl = (request.body as { returnUrl?: string })?.returnUrl
        // Validar que el returnUrl pertenezca al dominio permitido antes de pasarlo a Stripe
        const returnUrl = rawReturnUrl && isAllowedRedirectUrl(rawReturnUrl)
          ? rawReturnUrl
          : process.env.FRONTEND_URL ?? '/'
        if (await isIncludedInSharedPlan(request.admin.organizationId!)) {
          return reply.code(CONFLICT_STATUS).send(INCLUDED_IN_SHARED_PLAN)
        }
        const subscription = await billingRepo.findSubscriptionByOrg(request.admin.organizationId!)
        if (!subscription?.stripeCustomerId) {
          return reply.code(404).send({ error: 'NO_CUSTOMER', message: 'No Stripe customer found' })
        }
        const url = await stripeService.createBillingPortalSession(subscription.stripeCustomerId, returnUrl)
        reply.send({ url })
      })
    })
  }
}
