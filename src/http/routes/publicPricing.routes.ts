import type { FastifyInstance } from 'fastify'
import type { GetPublicPricingUseCase } from '../../application/billing/useCases/GetPublicPricingUseCase.js'

/** Cuánto pueden guardar navegadores y CDN la respuesta: un cambio de precio se ve en minutos. */
const PRICING_CACHE_SECONDS = 300
/** Abierto a cualquiera, pero sin permitir que lo martillen. */
const PRICING_RATE_LIMIT = { max: 120, timeWindow: '1 minute' } as const

/**
 * Precios públicos para la landing (en build y en el navegador). Solo lectura y sin
 * credenciales, así que se permite cualquier origen.
 */
export function publicPricingRoutes(getPublicPricing: GetPublicPricingUseCase) {
  return async (app: FastifyInstance) => {
    app.get('/public/pricing', { config: { rateLimit: PRICING_RATE_LIMIT } }, async (_request, reply) => {
      reply
        .header('Access-Control-Allow-Origin', '*')
        .header('Cache-Control', `public, max-age=${PRICING_CACHE_SECONDS}`)
        .send(await getPublicPricing.run())
    })
  }
}
