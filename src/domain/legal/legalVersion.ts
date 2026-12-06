/**
 * Versión vigente de los Términos y Condiciones y del Aviso de Privacidad (fecha de
 * publicación). Debe coincidir con `LEGAL_VERSION` del front. Al cambiar los textos se
 * publica una versión nueva; la aceptación de cada cuenta guarda la versión que vio.
 */
export const CURRENT_LEGAL_VERSION = '2026-12-06'

/** Longitud máxima aceptada para el identificador de versión enviado por el cliente. */
export const LEGAL_VERSION_MAX_LENGTH = 32

/** Evidencia de aceptación (clickwrap): qué versión aceptó y cuándo. */
export interface LegalAcceptance {
  version: string
  acceptedAt: Date
}
