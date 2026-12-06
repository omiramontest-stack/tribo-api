-- Configuración operativa por wallet (sellos por escaneo, monto de compra, ticket promedio,
-- costo del premio, moneda). NULL = comportamiento de siempre.
ALTER TABLE "Wallet" ADD COLUMN "settings" JSONB;
