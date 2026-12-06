import { Prisma } from '@prisma/client'
import { ACCENTED_CHARS, PLAIN_CHARS, escapeLike } from '../../../domain/pass/passSearch.js'

/**
 * Condición SQL de búsqueda de clientes sobre la tabla "Pass": cada término debe
 * aparecer en nombre + apellido + teléfono (con y sin formato) + correo, sin importar
 * acentos ni mayúsculas. Se comparte entre el listado de pases y la actividad.
 *
 * @param terms  términos ya normalizados (`passSearchTerms`).
 * @param alias  alias SQL de la tabla Pass en la consulta (p. ej. `p`), o vacío.
 */
export function passSearchCondition(terms: string[], alias = ''): Prisma.Sql {
  const col = (name: string) => Prisma.raw(alias ? `${alias}."${name}"` : `"${name}"`)
  const haystack = Prisma.sql`translate(lower(concat_ws(' ', ${col('firstName')}, ${col('lastName')}, ${col('phone')}, regexp_replace(${col('phone')}, '[^0-9]', '', 'g'), coalesce(${col('email')}, ''))), ${ACCENTED_CHARS}, ${PLAIN_CHARS})`
  return Prisma.join(terms.map(t => Prisma.sql`${haystack} LIKE ${`%${escapeLike(t)}%`}`), ' AND ')
}
