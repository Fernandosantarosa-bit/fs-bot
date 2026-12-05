-- LUGAFARMA — Reversão manual do STOCK CONTROL.
--
-- ATENÇÃO: destrutivo. Só executar depois de parar a API e confirmar backup.
-- A reversão elimina aprovações, alertas e configuração; não apaga movimentos
-- de stock nem inventários já concluídos.

BEGIN IMMEDIATE;

DROP TABLE IF EXISTS stock_control_config;
DROP TABLE IF EXISTS stock_control_alertas;
DROP TABLE IF EXISTS stock_control_aprovacoes;

DROP INDEX IF EXISTS idx_stock_control_alertas;
DROP INDEX IF EXISTS idx_stock_control_aprovacoes;

ALTER TABLE inventarios_stock_itens DROP COLUMN segunda_contagem_em;
ALTER TABLE inventarios_stock_itens DROP COLUMN segunda_contagem_por;
ALTER TABLE inventarios_stock_itens DROP COLUMN quantidade_segunda_contagem;
ALTER TABLE inventarios_stock_itens DROP COLUMN quantidade_primeira_contagem;
ALTER TABLE inventarios_stock_itens DROP COLUMN codigo_barras;
ALTER TABLE inventarios_stock_itens DROP COLUMN armazem_id;

ALTER TABLE inventarios_stock DROP COLUMN aprovado_em;
ALTER TABLE inventarios_stock DROP COLUMN aprovado_por;
ALTER TABLE inventarios_stock DROP COLUMN aprovacao_id;
ALTER TABLE inventarios_stock DROP COLUMN contagem_cega;
ALTER TABLE inventarios_stock DROP COLUMN filtros;
ALTER TABLE inventarios_stock DROP COLUMN tipo;

COMMIT;
