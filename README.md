# LUGAFARMA SOFT

**Gestão Farmacêutica Inteligente** — ERP farmacêutico da **FS TRADING — Soluções Inteligentes**,
pensado para o mercado angolano: valores em kwanzas (AOA), fuso horário `Africa/Luanda` e interface
em português.

O produto é desenvolvido para farmácias e armazéns de medicamentos farmacêuticos. Esta é a versão funcional documentada neste repositório: autenticação, dashboard, medicamentos, categorias, clientes,
fornecedores, compras, stock por lote, lotes e validade, POS, vendas, caixa, filiais, utilizadores,
relatórios e auditoria — com persistência real numa base de dados relacional.

> **Nota fiscal.** A aplicação não emite documentos validados fiscalmente e **não possui certificação AGT**.
> Os comprovativos são internos. A arquitectura está preparada para receber a integração fiscal numa fase seguinte.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Interface | React 18 + TypeScript + Vite + Tailwind CSS |
| Gráficos | Recharts |
| API | Node.js + Express (ES modules) |
| Base de dados | SQLite (módulo nativo `node:sqlite`, sem dependências nativas) |
| Autenticação | JWT + bcrypt |
| Offline | PWA (service worker + IndexedDB) |

## Como executar

Requisitos: **Node.js 22 ou superior** (usa `node:sqlite`).

```bash
npm install
npm run reset -- --sim   # opcional: recomeçar com uma base vazia
npm run dev      # API em :3001 e interface em :3000
```

Abrir `http://localhost:3000`. A interface fala com a API através do proxy `/api` do Vite.

Para produção:

```bash
npm run build
FARMGEST_JWT_SECRET="<valor aleatório longo>" NODE_ENV=production npm start
```

Neste modo a API serve a build estática em `dist/` na porta definida em `PORT` (3001 por omissão).

### Variáveis de ambiente

Ver `.env.example`:

- `PORT` — porta da API (por omissão `3001`)
- `FARMGEST_JWT_SECRET` — segredo dos tokens (**obrigatório em produção**)
- `FARMGEST_JWT_EXPIRA` — duração da sessão de farmácia (por omissão `12h`)
- `FARMGEST_JWT_EXPIRA_ADMIN` — duração da sessão do portal FS (por omissão `4h`)
- `FARMGEST_MFA_KEY` — chave própria para cifrar segredos MFA (recomendada em produção)
- `FARMGEST_DB` — caminho da base de dados (por omissão `./data/farmgest.db`)

### Primeiro acesso (sem dados de demonstração)

O LUGAFARMA SOFT **não inclui dados fictícios**. A base de dados é criada vazia e apenas apresenta
informação proveniente de operações reais.

1. Abrir a aplicação e escolher **Criar conta** na página de entrada.
2. Registar a empresa (farmácia) e o utilizador proprietário.
3. Criar a filial, o catálogo, fornecedores e clientes — manualmente ou pelo módulo
   **Importação de Dados** (CSV).
4. Registar a primeira compra para gerar lotes e stock; a partir daí o POS e o painel
   passam a apresentar valores reais.

Enquanto não existirem registos, todos os indicadores mostram zero e os módulos apresentam
estados vazios («Ainda não existem registos»).

Para recomeçar do zero: `npm run reset -- --sim` (apaga a base de dados local).

## Scripts

| Comando | Descrição |
| --- | --- |
| `npm run dev` | API + interface em modo desenvolvimento |
| `npm run build` | Verificação de tipos e build de produção |
| `npm start` | API (e build estática, se existir) |
| `npm run reset -- --sim` | Apaga a base de dados local |
| `npm run provisionar:admin` | Provisiona o administrador principal da FS TRADING |
| `npm test` | Testes da API (autenticação, permissões e operações) |

## Portal exclusivo da FS TRADING (`/admin`)

O portal global é independente do painel das farmácias. A farmácia usa `/app` ou `/farmacia`
(esta última abre o painel operacional com o mesmo layout e permissões), enquanto a
administração da plataforma usa `/admin` e o login próprio `/admin/entrar`.

- Não existe registo público de Super Admin. A conta é criada apenas pelo comando de
  provisionamento, que exige os dados no ambiente e nunca os apresenta no ecrã.
- O servidor valida em cada pedido que a conta continua em `administradores_plataforma`, que a
  empresa é do tipo `plataforma` e que o vínculo está activo. Uma sessão de farmácia recebe
  403 em `/api/admin`; uma sessão de plataforma não acede ao painel operacional da farmácia.
- O portal mostra apenas agregados administrativos. Não expõe receitas, vendas, stock,
  documentos fiscais ou dados de pacientes das farmácias.
- O acesso excepcional de suporte é registado em `acessos_excepcionais`, tem limite máximo de
  24 horas e pode ser revogado; não é um acesso clínico automático.
- A MFA TOTP é opcional e pode ser configurada em **Segurança** depois do primeiro login.

### Provisionar o administrador principal

Execute num ambiente seguro, com valores reais fornecidos por quem administra a plataforma:

```bash
FS_ADMIN_NOME="<nome>" \
FS_ADMIN_EMAIL="<email>" \
FS_ADMIN_PALAVRA_PASSE="<palavra-passe-forte>" \
FS_PLATAFORMA_NOME="FS TRADING — Soluções Inteligentes" \
npm run provisionar:admin
```

O comando cria a empresa de plataforma se ainda não existir, a conta e o vínculo de
`superadministrador`. Não são usados valores por omissão para email, nome ou palavra-passe.
Se o email já pertencer a uma conta de farmácia, o provisionamento é recusado para evitar
transformar silenciosamente uma conta existente numa conta global.

## Módulos do LUGAFARMA SOFT

| # | Módulo | Rota |
| --- | --- | --- |
| 1 | Painel de Controlo | `/app` |
| 2 | Ponto de Venda (POS) | `/app/pos` |
| 3 | Facturação | `/app/faturacao` |
| 4 | Medicamentos e Produtos | `/app/medicamentos` |
| 5 | Gestão de Stock | `/app/stock` |
| 6 | Lotes e Validades | `/app/lotes` |
| 7 | Compras | `/app/compras` |
| 8 | Fornecedores | `/app/fornecedores` |
| 9 | Clientes e Pacientes | `/app/clientes` |
| 10 | Receitas Médicas | `/app/receitas` |
| 11 | Medicamentos Controlados | `/app/controlados` |
| 12 | Seguradoras e Comparticipações | `/app/seguradoras` |
| 13 | Tesouraria | `/app/tesouraria` |
| 14 | Contabilidade | `/app/contabilidade` |
| 15 | Recursos Humanos | `/app/rh` |
| 16 | Filiais e Farmácias | `/app/filiais` |
| 17 | Relatórios e Análises | `/app/relatorios` |
| 18 | LUGAFARMA IA | `/app/ia` |
| 19 | Importação de Dados | `/app/importacao` |
| 20 | Configurações e Segurança | `/app/configuracoes` |

### LUGAFARMA IA

O módulo de IA é um **motor determinístico** de análise: aplica regras sobre vendas, stock,
lotes e despesas reais (rupturas, validades, margem baixa, peso das despesas). Não existe
modelo generativo nem qualquer valor estimado ou inventado.

### Design system

- Tokens semânticos (`surface`, `content`, `muted`, `line`, `app`) definidos como variáveis CSS
  e consumidos pelo Tailwind, o que permite **modo claro e escuro** sem duplicar classes.
- Tema guardado por dispositivo (`claro`, `escuro` ou `seguir o sistema`) com script anti-FOUC.
- Animações contidas e `prefers-reduced-motion` respeitado em CSS e nos contadores animados.
- Pesquisa global (`Ctrl/⌘ + K`) sobre módulos e registos da empresa, limitada por permissões.
- Tabelas com filtro instantâneo, ordenação, paginação e skeletons; estados vazios explícitos.
- Notificações derivadas do painel real (lotes vencidos, validades, stock mínimo).

## Arquitectura

```
server/
  index.js            aplicação Express, cabeçalhos de segurança e arranque
  db.js               ligação SQLite, helpers e transacções
  schema.sql          esquema relacional completo
  auth.js             JWT, bcrypt, perfis e permissões
  erros.js            erros de API e validadores de entrada
  routes/             auth, cadastros, operações, vendas, relatórios, sincronização
  services/           stock (FEFO), vendas, compras/transferências, numeração, auditoria
  tests/              testes automáticos da API
src/
  lib/                cliente HTTP, sessão, formatação (AOA/Luanda), fila offline
  components/         layout, componentes reutilizáveis e páginas CRUD genéricas
  pages/              landing, autenticação e módulos
public/               manifest PWA, service worker e ícone
```

### Base de dados

Tabelas principais: `empresas`, `utilizadores`, `membros_empresa`, `membros_filiais`, `filiais`,
`medicamentos`, `categorias`, `clientes`, `fornecedores`, `compras`, `itens_compra`, `lotes`,
`locais_stock`, `movimentos_stock`, `vendas`, `itens_venda`, `pagamentos`, `caixas`, `dispositivos`,
`operacoes_sincronizacao`, `registos_auditoria`, `sequencias` e `pedidos_recuperacao`.

Todo o registo operacional pertence a uma empresa e, quando aplicável, a uma filial.

### Stock por lote com FEFO

O stock **não é um número guardado**: é sempre calculado a partir de `movimentos_stock`
(entradas, saídas, transferências, ajustes, devoluções). Cada venda aloca lotes por ordem de
validade (primeiro a expirar, primeiro a sair) e cria um item de venda por lote, garantindo
rastreabilidade completa.

- Lotes vencidos ou bloqueados nunca são usados em vendas (a API devolve `409 STOCK_INSUFICIENTE`).
- Alertas de validade (vencidos e a expirar em 60 dias) e de stock mínimo no dashboard e em `/app/lotes`.
- Transferências entre filiais lançam saída na origem e entrada no destino para os mesmos lotes.
- Conferência de inventário cria um movimento de `ajuste` com motivo obrigatório.

### Regras financeiras

- Valores guardados em **centavos** (inteiros), apresentados em kwanzas.
- Descontos acima de 10% exigem perfil com autorização (`pos:autorizar`) — validado no servidor.
- Não existem rotas de eliminação para vendas, compras, pagamentos ou movimentos: a anulação é
  registada com motivo, reposição de stock e entrada em auditoria.
- Numeração sequencial de documentos por empresa, filial e ano.

### Segurança

- Autenticação obrigatória em todas as rotas de negócio (JWT `Bearer`).
- Perfis: `superadministrador`, `proprietario`, `gerente`, `farmaceutico`, `operador_caixa`, `contabilista`.
- Permissões no formato `modulo:acao`, verificadas no servidor em cada pedido.
- Isolamento por empresa em todas as consultas; filial activa validada contra as filiais permitidas.
- Auditoria permanente de criação, alteração, vendas, anulações, recepções, caixa e sessões.
- Bloqueio temporário após tentativas de login falhadas; política mínima de palavra-passe.

### Offline (PWA)

- Service worker com cache da interface; catálogo de medicamentos em IndexedDB.
- Vendas sem ligação ficam numa fila local com `operacaoId` único (UUID).
- A sincronização (`POST /api/sync/operacoes`) é **idempotente**: repetir o envio não duplica vendas
  nem movimentos de stock; conflitos ficam registados em `operacoes_sincronizacao`.
- Indicador de estado online/offline e contador de operações pendentes no cabeçalho.
- Comprovativo emitido offline é apresentado como **provisório e pendente de sincronização**.

## Testes

```bash
npm test
```

A suite cobre: registo e login, rejeição de credenciais, autenticação obrigatória, CRUD de catálogo,
recepção de compras com criação de lotes, FEFO na venda, idempotência por `operacaoId`, stock
insuficiente, bloqueio de medicamento vencido, anulação com reposição de stock, permissões por perfil,
isolamento entre empresas, sincronização offline, relatórios, auditoria e ciclo de caixa.

## Próximas fases (arquitectura preparada)

- Integração fiscal angolana (série de documentos, assinatura e comunicação com o serviço fiscal)
- Devoluções de clientes e notas de crédito
- Encomendas a fornecedores e sugestões de reposição
- Faturação a empresas/clientes com conta corrente
- Relatórios exportáveis (PDF/Excel) e envio automático
- Sincronização incremental por filial e resolução assistida de conflitos
