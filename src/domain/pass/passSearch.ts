/**
 * Normaliza la búsqueda de pases: minúsculas, sin acentos y separada en términos.
 * Cada término debe aparecer en el nombre completo, teléfono o correo del cliente, en
 * cualquier orden: "maria serna", "Serna María" y "maría" encuentran a "María Serna".
 */
export const MAX_SEARCH_TERMS = 5

/**
 * Pares acentuado → base que aplica el `translate()` de SQL (mismo criterio en ambos
 * lados). Incluye mayúsculas por si `lower()` no las convierte según el locale de la BD.
 */
export const ACCENTED_CHARS = 'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ'
export const PLAIN_CHARS    = 'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc'

export function normalizeSearchText(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function passSearchTerms(search: string | undefined | null): string[] {
  if (!search) return []
  return normalizeSearchText(search)
    .split(/\s+/)
    .map(t => t.trim())
    .filter(Boolean)
    .slice(0, MAX_SEARCH_TERMS)
}

/** Escapa los comodines de LIKE para que "%" o "_" se busquen literalmente. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, c => `\\${c}`)
}
