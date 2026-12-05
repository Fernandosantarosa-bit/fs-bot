-- LUGAFARMA — Reversão manual da migração de stock inteligente.
--
-- ATENÇÃO: destrutivo. Só executar depois de:
--   1. Parar a API;
--   2. Confirmar o backup em backups/farmgest.pre-stock-inteligente-*.db;
--   3. Confirmar que não existem movimentos de stock reais que dependam destas tabelas.
--
-- A reversão remove primeiro os dados das novas tabelas e só depois as colunas.
-- A coluna fornecedores.prazo_entrega_dias pode ser mantida sem impacto funcional.

BEGIN IMMEDIATE;

DROP TABLE IF EXISTS avaliacoes_devolucao;
DROP TABLE IF EXISTS inventarios_stock_itens;
DROP TABLE IF EXISTS inventarios_stock;
DROP TABLE IF EXISTS transferencias_stock_itens;
DROP TABLE IF EXISTS transferencias_stock;
DROP TABLE IF EXISTS reservas_stock;
DROP TABLE IF EXISTS armazens;

DROP INDEX IF EXISTS idx_mov_armazem;
DROP INDEX IF EXISTS idx_mov_idem;
DROP INDEX IF EXISTS idx_reservas_disponibilidade;
DROP INDEX IF EXISTS idx_reservas_lote;
DROP INDEX IF EXISTS idx_transf_filial;
DROP INDEX IF EXISTS idx_inventarios_filial;

ALTER TABLE movimentos_stock DROP COLUMN idempotencia_chave;
ALTER TABLE movimentos_stock DROP COLUMN inventario_id;
ALTER TABLE movimentos_stock DROP COLUMN transferencia_id;
ALTER TABLE movimentos_stock DROP COLUMN lote_estado;
ALTER TABLE movimentos_stock DROP COLUMN quantidade_depois;
ALTER TABLE movimentos_stock DROP COLUMN quantidade_antes;
ALTER TABLE movimentos_stock DROP COLUMN armazem_id;

ALTER TABLE locais_stock DROP COLUMN actualizado_em;
ALTER TABLE locais_stock DROP COLUMN responsavel_id;
ALTER TABLE locais_stock DROP COLUMN posicao;
ALTER TABLE locais_stock DROP COLUMN prateleira;
ALTER TABLE locais_stock DROP COLUMN corredor;
ALTER TABLE locais_stock DROP COLUMN codigo;
ALTER TABLE locais_stock DROP COLUMN armazem_id;

ALTER TABLE lotes DROP COLUMN local_stock_id;
ALTER TABLE lotes DROP COLUMN armazem_id;
ALTER TABLE lotes DROP COLUMN quantidade_recebida;
ALTER TABLE lotes DROP COLUMN fabricante;
ALTER TABLE lotes DROP COLUMN data_entrada;

COMMIT;
