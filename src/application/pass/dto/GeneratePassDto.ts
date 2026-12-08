export interface GeneratePassDto {
  walletId: string
  adminId: string
  organizationId: string
  firstName: string
  lastName: string
  phone: string
  email?: string
  photoUrl?: string
  /** Solo gift cards: carga inicial elegida al emitir (si no, la sugerida de la wallet). */
  initialBalance?: number
}
