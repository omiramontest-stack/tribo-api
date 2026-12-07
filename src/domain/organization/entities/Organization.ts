export interface Organization {
  id: string
  name: string
  logoUrl: string | null
  industry: string | null
  country: string | null
  phone: string | null
  whatsappMessageTemplate: string | null
  /** Plan compartido: negocio que paga el plan de este; `null` si paga el suyo. */
  billingOrganizationId: string | null
  createdAt: string
}
