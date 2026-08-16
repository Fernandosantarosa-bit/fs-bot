-- FS Bot — Schema Fase 2 (paper trading)
-- Executar no SQL Editor do Supabase DEPOIS do schema.sql da Fase 1

create type position_status as enum ('open', 'closed');
create type trade_side as enum ('buy', 'sell');

-- Conta simulada. Uma linha só na Fase 2, mas já preparado para múltiplas contas.
create table if not exists paper_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Conta Principal',
  starting_balance numeric not null default 10000,
  current_balance numeric not null default 10000,
  created_at timestamptz not null default now()
);

-- Posições abertas/fechadas simuladas
create table if not exists paper_positions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references paper_accounts(id) on delete cascade,
  asset_id uuid not null references assets(id) on delete cascade,
  status position_status not null default 'open',
  quantity numeric not null,
  entry_price numeric not null,
  stop_loss_price numeric,
  take_profit_price numeric,
  exit_price numeric,
  pnl numeric,
  pnl_pct numeric,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  close_reason text                  -- 'signal_sell', 'stop_loss', 'take_profit'
);

create index if not exists idx_paper_positions_account_status
  on paper_positions (account_id, status);

-- Histórico de execuções simuladas (cada abertura/fechamento gera uma linha)
create table if not exists paper_trades (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references paper_accounts(id) on delete cascade,
  asset_id uuid not null references assets(id) on delete cascade,
  position_id uuid references paper_positions(id) on delete set null,
  signal_id uuid references signals(id) on delete set null,
  side trade_side not null,
  quantity numeric not null,
  price numeric not null,
  executed_at timestamptz not null default now()
);

create index if not exists idx_paper_trades_account_time
  on paper_trades (account_id, executed_at desc);

alter table paper_accounts enable row level security;
alter table paper_positions enable row level security;
alter table paper_trades enable row level security;

create policy "Leitura autenticada de paper_accounts" on paper_accounts
  for select using (auth.role() = 'authenticated');
create policy "Leitura autenticada de paper_positions" on paper_positions
  for select using (auth.role() = 'authenticated');
create policy "Leitura autenticada de paper_trades" on paper_trades
  for select using (auth.role() = 'authenticated');

-- Cria a conta simulada inicial
insert into paper_accounts (name, starting_balance, current_balance)
values ('Conta Principal', 10000, 10000)
on conflict do nothing;
