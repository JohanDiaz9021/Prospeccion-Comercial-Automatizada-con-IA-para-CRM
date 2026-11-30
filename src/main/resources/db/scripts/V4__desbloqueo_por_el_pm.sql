-- =====================================================================
-- msa-prospeccion-crm - desbloqueo por el PM: la búsqueda deja a las personas de Apollo como PENDIENTE (0 créditos)
-- y el PM decide a quién desbloquear (conseguir el correo, crear el contacto y redactar) o descartar.
-- Solo para bases creadas con un V1 anterior a este cambio (las nuevas ya lo traen). MySQL 8.
-- =====================================================================

ALTER TABLE la_apolloseen
    ADD COLUMN CANDIDATE TEXT NULL COMMENT 'Datos de la búsqueda de Apollo mientras el PM decide (JSON)'
    AFTER PM_LEAFLETCONTACTID;

ALTER TABLE la_apolloseen DROP CHECK CK_LA_APOLLOSEEN_IDX01;

ALTER TABLE la_apolloseen ADD CONSTRAINT CK_LA_APOLLOSEEN_IDX01
    CHECK (RESULT IN ('CREADO', 'DESCARTADO_IA', 'SIN_CORREO', 'EXCLUIDO', 'PENDIENTE', 'EN_PROCESO', 'DESCARTADO_PM'));

-- Debe mostrar la columna CANDIDATE.
SHOW COLUMNS FROM la_apolloseen LIKE 'CANDIDATE';
