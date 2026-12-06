import { createHash, randomBytes } from 'crypto'

/** Token opaco de 256 bits. Nunca se persiste en claro. */
export function generateSupportToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashSupportToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
