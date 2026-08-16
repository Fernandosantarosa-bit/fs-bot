# FS Bot — Fase 2 (Paper Trading)

Bot de estudo de gráfico multi-mercado (ações, cripto, forex) com geração de
sinais técnicos e simulação de execução de ordens. **Fase 2: as ordens são
simuladas numa carteira virtual — nenhum dinheiro real é movimentado.**

## Estrutura

```
fs-bot/
├── database/
│   ├── schema.sql           # Fase 1 — Executar primeiro
│   └── schema_phase2.sql    # Fase 2 — Executar depois do schema.sql
├── backend/                 # Serviço Python — coleta, indicadores, sinais, paper trading
│   ├── requirements.txt
│   ├── .env.example
│   └── src/
│       ├── config.py        # Ativos monitorados e regras de risco
│       ├── supabase_client.py
│       ├── data_collector.py
│       ├── indicators.py
│       ├── signals.py
│       ├── paper_trading.py # Simulação de abertura/fechamento de posições
│       └── main.py          # Ponto de entrada (loop agendado)
└── frontend/                 # Dashboard React + TS + Tailwind
    ├── .env.example
    └── src/
        ├── components/
        │   ├── SignalsList.tsx / SignalCard.tsx / SignalBadge.tsx
        │   └── Portfolio.tsx / PortfolioSummary.tsx / OpenPositionsTable.tsx / ClosedPositionsTable.tsx
        ├── lib/
        └── types/
```

## Setup

### 1. Banco de dados
1. Crie um projeto em https://supabase.com
2. No SQL Editor, execute `database/schema.sql`
3. Em seguida, execute `database/schema_phase2.sql` (cria a conta virtual e as tabelas de posições/trades)

### 2. Backend (coleta + indicadores + sinais)
```bash
cd backend
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# Preencha SUPABASE_URL e SUPABASE_SERVICE_KEY (chave service_role, não a anon)
python -m src.main
```
O serviço roda em loop contínuo, coletando dados e gerando sinais a cada
`COLLECTION_INTERVAL_SECONDS` (padrão: 5 minutos).

### 3. Frontend (dashboard)
```bash
cd frontend
npm install
cp .env.example .env
# Preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY (chave anon, pública)
npm run dev
```

## Ativos monitorados

Editáveis em `backend/src/config.py` (lista `WATCHED_ASSETS`). Atualmente:
AAPL, MSFT (ações via yfinance) e BTC/USDT, ETH/USDT (cripto via ccxt/Binance).

## Como funciona o sinal

Regras simples de cruzamento de médias (SMA 20/50), RSI 14 e MACD, combinadas
em uma pontuação de -3 a +3. Score ≥ 2 gera `buy`, ≤ -2 gera `sell`, entre os
dois gera `hold`. A confiança é a proporção da pontuação máxima atingida.

**Importante:** estas são regras de ponto de partida, não uma estratégia
validada. Antes de qualquer uso com dinheiro real, é essencial rodar
backtesting rigoroso sobre dados históricos.

## Como funciona o paper trading (Fase 2)

Uma carteira virtual (`paper_accounts`, saldo inicial de $10.000 por padrão)
simula a execução dos sinais gerados, seguindo regras de risco configuráveis
em `backend/.env`:

- `POSITION_SIZE_PCT` — % do saldo disponível usado por posição (padrão 10%)
- `STOP_LOSS_PCT` / `TAKE_PROFIT_PCT` — % de variação que fecha a posição automaticamente
- `MAX_OPEN_POSITIONS` — limite de posições simultâneas
- `MIN_CONFIDENCE_TO_TRADE` — confiança mínima do sinal para abrir uma posição

A cada ciclo: se não há posição aberta para o ativo e o sinal é `buy` com
confiança suficiente, abre uma posição. Se há posição aberta, verifica
stop-loss/take-profit e fecha em sinal de `sell`. Tudo fica registrado em
`paper_positions` e `paper_trades`, visível na aba "Carteira (paper)" do
dashboard.

## Próximas fases

- **Fase 3 — Execução real limitada:** 1 mercado, capital pequeno, stop-loss
- **Fase 4 — Expansão:** mais mercados e capital, conforme resultados

Execução automática de ordens tem implicações regulatórias que variam por
país e por tipo de ativo — vale confirmar com um advogado ou o órgão
regulador local antes da Fase 3.
