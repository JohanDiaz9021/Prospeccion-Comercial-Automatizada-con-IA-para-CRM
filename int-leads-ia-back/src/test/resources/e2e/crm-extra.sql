-- Pruebas de integración (7.1): completa los stubs de tools/db-local/crm-stubs.sql con las columnas y tablas del CRM que
-- usa LocalCrmProspectAdapter, y los catálogos de tareas. Solo en la base del contenedor de pruebas.

ALTER TABLE pm_leaflet
    ADD COLUMN SURNAME VARCHAR(150) NULL,
    ADD COLUMN MIDDLESURNAME VARCHAR(150) NULL,
    ADD COLUMN MT_STATUSID INT(11) NULL,
    ADD COLUMN INTEREST VARCHAR(255) NULL,
    ADD COLUMN CREATEDBY INT(11) NULL,
    ADD COLUMN CREATEDDATE INT(11) NULL;

ALTER TABLE pm_leafletcontact
    ADD COLUMN NAME VARCHAR(150) NULL,
    ADD COLUMN SURNAME VARCHAR(150) NULL,
    ADD COLUMN POSITION VARCHAR(255) NULL,
    ADD COLUMN USERFLG TINYINT(1) NULL,
    ADD COLUMN CREATEDBY INT(11) NULL,
    ADD COLUMN CREATEDDATE INT(11) NULL;

CREATE TABLE IF NOT EXISTS pm_leafletcontactmedium (
    ID                  INT(11)      NOT NULL AUTO_INCREMENT,
    VALUE               VARCHAR(255) NULL,
    PM_LEAFLETCONTACTID INT(11)      NOT NULL,
    PM_LEAFLETID        INT(11)      NOT NULL,
    MT_CONTACTMEDIUMID  INT(11)      NULL,
    CREATEDBY           INT(11)      NULL,
    CREATEDDATE         INT(11)      NULL,
    PRIMARY KEY (ID)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE IF NOT EXISTS pm_task (
    ID              INT(11)      NOT NULL AUTO_INCREMENT,
    NAME            VARCHAR(255) NULL,
    MT_TASKTYPEID   INT(11)      NULL,
    EXPIRATIONDATE  INT(11)      NULL,
    EXPIRATIONHOUR  TIME         NULL,
    MT_PRIORITYID   INT(11)      NOT NULL COMMENT 'Obligatoria, como en el CRM real',
    FLGREMEMBER     TINYINT(1)   NULL,
    MT_PERIODICITYID INT(11)     NULL,
    DURATION        INT(11)      NULL,
    OBSERVATION     TEXT         NULL,
    MT_STATUSID     INT(11)      NULL,
    CREATEDBY       INT(11)      NULL,
    CREATEDDATE     INT(11)      NULL,
    PRIMARY KEY (ID)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE IF NOT EXISTS pm_taskleaflet (
    ID           INT(11) NOT NULL AUTO_INCREMENT,
    PM_TASKID    INT(11) NOT NULL,
    PM_LEAFLETID INT(11) NOT NULL,
    CREATEDBY    INT(11) NULL,
    CREATEDDATE  INT(11) NULL,
    PRIMARY KEY (ID)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- Catálogos de tareas del CRM: tipo (246), prioridad (247), periodicidad (248) y estado (251, 1 = pendiente).
INSERT INTO sy_mastertable (TABLECODE, CODE, VALUE, LANGUAJEID, MAINTENANCEPERUSER, DEFAULTVAL) VALUES
    -- Igual que el CRM real (base de desarrollo, 2026-12-03).
    (246, '1', 'Enviar correo', 2, 0, 0),
    (246, '2', 'Llamada', 2, 0, 0),
    (247, '1', 'Baja', 2, 0, 0),
    (247, '2', 'Media', 2, 0, 0),
    (247, '3', 'Alta', 2, 0, 0),
    (248, '1', 'Minutos', 2, 0, 0),
    (251, '1', 'Pendiente', 2, 0, 0);

-- Correos de proveedores del CRM: el módulo no escribe a quien ya es proveedor.
CREATE TABLE IF NOT EXISTS pv_contactmediumprovider (
    ID    INT(11)      NOT NULL AUTO_INCREMENT,
    VALUE VARCHAR(255) NULL,
    PRIMARY KEY (ID)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
