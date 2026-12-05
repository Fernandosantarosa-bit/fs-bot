# Freebuff Sites — Projecto LUGAFARMA

> Fase 1 concluída: infraestrutura criada, sem alteração ao código da aplicação.

## Identificadores

- **Site ID:** `d98526b3-676d-4cf6-b23c-6112d5fefdcb`
- **Nome:** LUGAFARMA
- **Criado em:** 2026-12-01

## Ambientes

| Ambiente | Worker | URL | Publicado |
|---|---|---|---|
| Preview | site-2da403eaf03a40848b9334e569629ba3 | https://farmgest-2z8e1n-preview.freebuff.site | Não |
| Production | site-2e15b30d96114fb19b1e9f1f80aaddae | https://farmgest-2z8e1n.freebuff.site | Não |

## Armazenamento (Preview)

- **D1 binding:** `DB` (nome do recurso: `site-88b46e0050bb4defa4505ed14e35384d`)
- **Estado:** provisionado (requiresDeployment: true — anexa no próximo deploy)
- **Production:** ainda não provisionado (fazer na Fase 8)

## Migrações

- `migrations/0001_initial_schema.sql` — cópia do `server/schema.sql` (518 linhas, ~30 tabelas).
- As colunas `controlado`/`categoria_controlo` já estão incluídas no schema (linhas 90-91); o `garantirColuna` (ALTER TABLE) é redundante para bases novas.

## Próximos passos (Fase 2+)

1. Provisionar D1 em Production (mesmo binding `DB`).
2. Decidir framework HTTP para Workers (Hono recomendado).
3. Migrar `db.js` → helpers async sobre `env.DB`.
4. Migrar rotas por grupos (auth → cadastros → vendas → fiscal).
5. Adaptar frontend (Vite) para same-origin.
6. Testes contra `wrangler dev` (workerd).
7. Deploy preview → validação → deploy production.
