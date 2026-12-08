export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'cancelled'

export interface Subscription {
  id: string
  organizationId: string
  planId: string
  status: SubscriptionStatus
  trialEndsAt: string | null
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
  stripeCustomerId: string | null
  stripeSubscriptionId: string | null
  stripePriceId: string | null
  cancelledAt: string | null
  createdAt: string
  updatedAt: string
}

/** Estados en los que Stripe sigue cobrando y la renovación se puede detener o reanudar. */
const RENEWABLE_STATUSES = new Set<SubscriptionStatus>(['active', 'past_due'])

/** Suscripción de Stripe que se renueva sola; `null` si es prueba, no paga en Stripe o ya terminó. */
export function renewableStripeSubscriptionId(subscription: Subscription | null): string | null {
  if (!subscription?.stripeSubscriptionId || !RENEWABLE_STATUSES.has(subscription.status)) return null
  return subscription.stripeSubscriptionId
}
