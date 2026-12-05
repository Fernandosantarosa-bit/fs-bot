-- Reversão da ETAPA 1. Remove apenas estruturas introduzidas por esta migração.
DROP INDEX IF EXISTS idx_convites_plataforma_estado;
DROP TABLE IF EXISTS convites_membros_plataforma;

ALTER TABLE administradores_plataforma DROP COLUMN papel;

ALTER TABLE membros_empresa DROP COLUMN origem;
ALTER TABLE membros_empresa DROP COLUMN convidado_por;
ALTER TABLE membros_empresa DROP COLUMN data_entrada;
