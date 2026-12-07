-- Las notificaciones por ubicación son solo para dentro del establecimiento: radio máximo 20 m.
-- Antes el radio no se aplicaba al pase (Apple usaba su distancia por defecto), así que
-- ajustar los valores existentes no cambia ningún comportamiento previo.
UPDATE "Geofence" SET "radiusMeters" = 20 WHERE "radiusMeters" > 20;
ALTER TABLE "Geofence" ALTER COLUMN "radiusMeters" SET DEFAULT 20;
