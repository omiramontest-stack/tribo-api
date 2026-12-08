-- Gift cards con monto variable: la carga inicial se registra como venta.
-- Valor nuevo del enum: aditivo, ningún evento existente cambia.
ALTER TYPE "PassEventType" ADD VALUE 'giftcard_issued';
