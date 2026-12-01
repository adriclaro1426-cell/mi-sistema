-- La fecha valor se conserva junto con la tasa BCV. Una tasa manual usa NULL.
ALTER TABLE configuracion ADD COLUMN tasa_bcv_fecha TEXT;

PRAGMA user_version = 2;
