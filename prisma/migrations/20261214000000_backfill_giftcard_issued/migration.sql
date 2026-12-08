-- Gift cards emitidas antes de registrar la carga inicial como venta: se crea su evento
-- "giftcard_issued" con el saldo con que se emitieron, en la fecha de emisión, para que
-- aparezcan en "Gift cards vendidas" e ingresos. Va en su propia migración porque un
-- valor nuevo de enum no puede usarse en la misma transacción en que se agrega.
-- Idempotente: no duplica tarjetas que ya tienen el evento.
INSERT INTO "PassEvent" ("id", "organizationId", "walletId", "passId", "type", "metadata", "createdBy", "createdAt")
SELECT
  gen_random_uuid()::text,
  w."organizationId",
  p."walletId",
  p."id",
  'giftcard_issued',
  jsonb_build_object(
    'amount', (p."data"->>'initialBalance')::float8,
    'currentBalance', (p."data"->>'initialBalance')::float8,
    'backfilled', true
  ),
  (SELECT c."createdBy" FROM "PassEvent" c WHERE c."passId" = p."id" AND c."type" = 'pass_created' LIMIT 1),
  p."createdAt"
FROM "Pass" p
JOIN "Wallet" w ON w."id" = p."walletId"
WHERE w."type" = 'giftcard'
  AND (p."data"->>'initialBalance') IS NOT NULL
  AND (p."data"->>'initialBalance')::float8 > 0
  AND NOT EXISTS (
    SELECT 1 FROM "PassEvent" x WHERE x."passId" = p."id" AND x."type" = 'giftcard_issued'
  );
