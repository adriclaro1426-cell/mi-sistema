-- Esquema inicial de SQLite. La conexión lo aplica dentro de una transacción.
-- Los importes se guardan en centavos y la tasa en centésimas de Bs por USD.
CREATE TABLE configuracion (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  tasa_cent INTEGER NOT NULL CHECK (tasa_cent > 0)
) STRICT;

INSERT INTO configuracion (id, tasa_cent) VALUES (1, 3650);

CREATE TABLE productos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  precio_cent INTEGER NOT NULL CHECK (precio_cent >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0),
  revision INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE ventas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  solicitud TEXT UNIQUE,
  huella TEXT,
  referencia_legada TEXT,
  fecha TEXT NOT NULL,
  hora TEXT NOT NULL,
  registrada_en TEXT,
  anulada_en TEXT,
  cliente TEXT NOT NULL,
  tasa_cent INTEGER CHECK (tasa_cent > 0),
  total_usd INTEGER NOT NULL CHECK (total_usd >= 0),
  total_bs INTEGER NOT NULL CHECK (total_bs >= 0),
  pago_movil INTEGER NOT NULL CHECK (pago_movil >= 0),
  punto INTEGER NOT NULL CHECK (punto >= 0),
  efectivo_bs INTEGER NOT NULL CHECK (efectivo_bs >= 0),
  efectivo_usd INTEGER NOT NULL CHECK (efectivo_usd >= 0)
) STRICT;

CREATE INDEX ventas_por_fecha ON ventas (fecha, id) WHERE anulada_en IS NULL;

CREATE TABLE lineas_venta (
  venta_id INTEGER NOT NULL REFERENCES ventas(id),
  posicion INTEGER NOT NULL,
  codigo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  precio_cent INTEGER NOT NULL CHECK (precio_cent >= 0),
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  PRIMARY KEY (venta_id, posicion)
) STRICT;

PRAGMA user_version = 1;
