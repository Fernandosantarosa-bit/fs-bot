-- FS Bot — Schema Fase 1 (coleta de dados + indicadores + sinais)
-- Executar no SQL Editor do Supabase

-- Extensão para UUIDs
create extension if not exists "pgcrypto";

-- Mercados suportados
create type market_type as enum ('stock', 'crypto', 'forex');

-- Tipos de sinal gerado
create type signal_type as enum ('buy', 'sell', 'hold');

-- Ativos monitorados
create table if not exists assets (
  id uuid primary key default gen_random_uuid(),
  symbol text not null,              -- ex: 'AAPL', 'BTCUSDT', 'EURUSD'
  name text not null,
  market market_type not null,
  exchange text,                     -- ex: 'NASDAQ', 'BINANCE', 'OANDA'
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (symbol, market)
);

-- Histórico de preços (candles)
create table if not exists price_history (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  timeframe text not null,           -- ex: '1m', '5m', '1h', '1d'
  open numeric not null,
  high numeric not null,
  low numeric not null,
  close numeric not null,
  volume numeric not null default 0,
  candle_time timestamptz not null,
  created_at timestamptz not null default now(),
  unique (asset_id, timeframe, candle_time)
);

create index if not exists idx_price_history_asset_time
  on price_history (asset_id, timeframe, candle_time desc);

-- Indicadores técnicos calculados por candle
create table if not exists indicators (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  timeframe text not null,
  candle_time timestamptz not null,
  sma_20 numeric,
  sma_50 numeric,
  ema_12 numeric,
  ema_26 numeric,
  rsi_14 numeric,
  macd numeric,
  macd_signal numeric,
  macd_hist numeric,
  bollinger_upper numeric,
  bollinger_lower numeric,
  created_at timestamptz not null default now(),
  unique (asset_id, timeframe, candle_time)
);

create index if not exists idx_indicators_asset_time
  on indicators (asset_id, timeframe, candle_time desc);

-- Sinais gerados pelo motor de decisão
create table if not exists signals (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  timeframe text not null,
  signal signal_type not null,
  confidence numeric check (confidence >= 0 and confidence <= 1),
  reason text,                       -- explicação legível do porquê do sinal
  candle_time timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_signals_asset_time
  on signals (asset_id, candle_time desc);

-- Row Level Security (ativar e liberar leitura autenticada como base inicial)
alter table assets enable row level security;
alter table price_history enable row level security;
alter table indicators enable row level security;
alter table signals enable row level security;

create policy "Leitura autenticada de assets" on assets
  for select using (auth.role() = 'authenticated');
create policy "Leitura autenticada de price_history" on price_history
  for select using (auth.role() = 'authenticated');
create policy "Leitura autenticada de indicators" on indicators
  for select using (auth.role() = 'authenticated');
create policy "Leitura autenticada de signals" on signals
  for select using (auth.role() = 'authenticated');

-- Escrita reservada ao service_role (usado pelo backend Python), não a usuários finais.
