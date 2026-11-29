# FreeView

**Abrir online (GitHub Pages):** https://davizz-dev13.github.io/FreeView/

Tu propia plataforma de gráficos financieros en tiempo real estilo **TradingView Supercharts**, 100 % tuya, sin suscripciones ni límites de indicadores. Puedes abrirla directamente en el navegador desde GitHub Pages o ejecutarla en tu PC con un solo clic (o desplegarla gratis en tu propia cuenta de Cloudflare Workers).

---

## Cómo usar FreeView

### 1. Online directo en GitHub Pages (sin instalar nada)
Abre directamente: **https://davizz-dev13.github.io/FreeView/**
- **Cripto (`BTC-USD`, `ETH-USD`, `SOL-USD`, etc.):** 100 % directo en tiempo real 24/7 por WebSocket y REST (Coinbase Exchange, con respaldo de Binance Vision), sin intermediarios.
- **Acciones, ETFs, índices, bonos y divisas (`NVDA`, `HYG`, `^IBEX`, `SAN.MC`, `EURUSD=X`…):** vía puente CORS público contra Yahoo Finance (con caché y control de concurrencia). Si en algún momento el puente público se satura, en **Ajustes** puedes pegar tu propia clave gratuita de [finnhub.io](https://finnhub.io/), conectar tu propio Cloudflare Worker, o abrirlo en local con `Abrir_FreeView.bat`.

### 2. En tu PC en local (sin `npm install`, cero dependencias)
Solo necesitas **Node.js 18 o superior** (https://nodejs.org/).
- **Windows:** doble clic en **`Abrir_FreeView.bat`** → arranca el servidor local (`/api/*`) y abre **`http://localhost:3456`**.
- **macOS / Linux / Terminal:** `node server.mjs` → abre **`http://localhost:3456`** (puerto configurable con `PORT=8080 node server.mjs`).

### 3. Despliegue opcional en tu propio Cloudflare Workers (gratis)
```bash
npx wrangler deploy
```

---

## Qué incluye (todo desbloqueado)

- **Motor gráfico TradingView Lightweight Charts v4.2.3** (incluido localmente en `public/vendor/`, sin depender de CDNs externos).
- **Interfaz 1:1 estilo TradingView Supercharts** en modo oscuro (`#131722`):
  - **Barra superior:** búsqueda global de símbolos (`/`), comparar/superponer símbolo (`+`), temporalidades (`1m`, `5m`, `15m`, `1h`, `4h`, `1D`, `1W`, `1M`), tipo de gráfico (Velas, Heikin-Ashi, Línea, Área), Indicadores, Alertas, Bar Replay, Deshacer/Rehacer, Multipantalla (`1` / `2H` / `2V` / `4`), Ajustes, Captura PNG y Pantalla completa.
  - **Barra izquierda de dibujo** (guardado por símbolo en `localStorage`): Cruz, Línea de tendencia (`T`), Línea horizontal S/R (`H`), Canal paralelo (`C`), Retroceso de Fibonacci con `0.618` destacado (`F`), Rectángulo / Zona (`R`), **Posición Larga y Corta con caja Riesgo/Beneficio** (`L` / `S`), Nota de texto (`X`), Regla / Medir rango y % (`M`), selector de color, Imán OHLC, Bloquear dibujos, Ocultar/Mostrar dibujos y Borrar.
  - **Barra inferior:** rangos rápidos (`1D`, `5D`, `1M`, `3M`, `6M`, `YTD`, `1A`, `5A`, `Todo`), reloj en vivo (hora de Madrid) y controles `%`, `log` y `auto`.
  - **Panel derecho:** tabla de seguimiento (`Símbolo`, `Último`, `Cmb`, `Cmb %`) con secciones plegables + tarjeta de detalle del activo (Rango del día, Rango 52 semanas, Bid/Ask y Spread en vivo para cripto, estado del mercado) + panel de **Alertas de precio** con aviso sonoro y notificación del navegador.
- **Indicadores ilimitados:** SMA, EMA, Bandas de Bollinger, VWAP intradía, SuperTrend, Canal de Donchian, Volumen, **RSI(14)** y **MACD(12, 26, 9)** en subpaneles sincronizados al píxel, con botones directos de ocultar (◉), editar período (⚙) y quitar (×) en la leyenda del gráfico.
- **Bar Replay:** corta el historial en cualquier vela (o `-50` / `-100` velas) y reproduce vela a vela (`1×`, `2×`, `5×` o paso a paso `+1`) sin ver el futuro.
- **Copia de seguridad JSON:** exporta e importa tus dibujos, lista de seguimiento, indicadores y alertas desde *Ajustes*.

---

## Fuentes de datos (nota transparente)

- **Criptomonedas (`BTC-USD`, `ETH-USD`, `SOL-USD` y cualquier par `*-USD`/`*-EUR` en Coinbase):** **tiempo real tick a tick 24/7** directamente desde el navegador por WebSocket público de Coinbase Exchange (`wss://ws-feed.exchange.coinbase.com`), con velas históricas directas de Coinbase REST / Binance Vision y Bid, Ask y Spread en directo.
- **Acciones, ETFs, índices, bonos, divisas y materias primas (`NVDA`, `GOOGL`, `AAPL`, `HYG`, `SPY`, `QQQ`, `^IBEX`, `SAN.MC`, `EURUSD=X`, `^TNX`, `GC=F`, etc.):** en local / Cloudflare Worker van por proxy propio (`/api/*`) contra Yahoo Finance; en GitHub Pages van por puente CORS público contra Yahoo Finance. *Nota: en fuentes gratuitas de bolsa, algunos mercados europeos o fuera de horario pueden presentar un ligero retraso respecto al feed oficial de bolsa.*
- **Opcional — Ticks sub-segundo en bolsa USA (Finnhub):** en *Ajustes* puedes pegar tu propia clave gratuita de [finnhub.io](https://finnhub.io/) (se guarda únicamente en el `localStorage` de tu navegador) para activar WebSocket en vivo en acciones estadounidenses.

## Tests

```bash
npm test
```
