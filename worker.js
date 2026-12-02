export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/telegram") {
    const update = await request.json();
    const token = env.TELEGRAM_BOT_TOKEN;
    const chatId = update.message?.chat?.id;
    const message = update.message?.text;

    if (token && chatId && message === "/start") {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                chat_id: chatId,
                text: "🤖 Byenvini nan BINGO AI PRO!\n\nSistèm Telegram ou konekte. Nap prepare analiz mache ak siyal trading yo."
            })
        });
    }

    return new Response("OK");
    }

   if (url.pathname === "/api/analyze") {
  if (!env.TWELVE_DATA_API_KEY) {
    return Response.json({
      error: "TWELVE_DATA_API_KEY manquante"
    }, { status: 500 });
  }

  const pairs = ["EUR/USD", "GBP/USD", "USD/JPY"];
  const results = [];

  for (const pair of pairs) {
    const api = new URL("https://api.twelvedata.com/time_series");

    api.searchParams.set("symbol", pair);
    api.searchParams.set("interval", "1min");
    api.searchParams.set("outputsize", "60");
    api.searchParams.set("apikey", env.TWELVE_DATA_API_KEY);

    const response = await fetch(api);
    const data = await response.json();

    if (!data.values || data.values.length < 50) {
      results.push({
        pair,
        signal: "WAIT",
        error: data.message || "Données insuffisantes"
      });
      continue;
    }

    const prices = data.values
      .map(c => Number(c.close))
      .reverse();

    function ema(values, period) {
      const k = 2 / (period + 1);
      let value = values.slice(0, period)
        .reduce((a, b) => a + b, 0) / period;

      for (let i = period; i < values.length; i++) {
        value = values[i] * k + value * (1 - k);
      }
      return value;
    }

    const e20 = ema(prices, 20);
    const e50 = ema(prices, 50);

    let gains = 0;
    let losses = 0;

    for (let i = prices.length - 14; i < prices.length; i++) {
      const change = prices[i] - prices[i - 1];
      if (change > 0) gains += change;
      else losses -= change;
    }

    const rs = losses === 0 ? 100 : gains / losses;
    const rsi = 100 - (100 / (1 + rs));

    let signal = "WAIT";
let score = 50;

const lastPrice = prices[prices.length - 1];

const upTrend = e20 > e50;
const downTrend = e20 < e50;

const buyRSI = rsi > 50 && rsi < 70;
const sellRSI = rsi < 50 && rsi > 30;

if (upTrend || downTrend) score += 20;

if (upTrend && buyRSI) score += 15;
if (downTrend && sellRSI) score += 15;

if (upTrend && lastPrice > e20) score += 10;
if (downTrend && lastPrice < e20) score += 10;

score = Math.min(score, 95);

if (upTrend && buyRSI && lastPrice > e20 && score >= 85) {
  signal = "BUY";
} else if (downTrend && sellRSI && lastPrice < e20 && score >= 85) {
  signal = "SELL";
}

results.push({
      pair,
      signal,
      confidence: score,
      rsi: Number(rsi.toFixed(2)),
      ema20: e20,
      ema50: e50
    });
  }

  return Response.json({
    success: true,
    results
  });
} if (url.pathname === "/api/status") {
      return Response.json({
        system: "BINGO AI PRO",
        status: "ONLINE",
        market_data: "NOT_CONNECTED",
        telegram: env.TELEGRAM_BOT_TOKEN ? "CONFIGURED" : "NOT_CONFIGURED"
      });
    }

    return new Response(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BINGO AI PRO</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#080e19;color:white;font-family:Arial}
header{padding:20px;background:#111c2e;border-bottom:1px solid #26364e}
h1{color:#00e6a0;margin:0;font-size:25px}
small{color:#8da4bd}
main{padding:15px;max-width:900px;margin:auto}
.card{background:#111c2e;padding:18px;border-radius:12px;margin:15px 0}
label{display:block;color:#9aafc6;margin:12px 0 6px}
select,button{width:100%;padding:13px;border-radius:8px;border:1px solid #344762;background:#1b2a40;color:white}
button{background:#00b982;color:#001b13;font-weight:bold;margin-top:15px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.signal{text-align:center;padding:25px;font-size:23px;color:#00e6a0}
.status{color:#ffca62}
</style>
</head>
<body>
<header>
<h1>🤖 BINGO AI PRO</h1>
<small>INTELLIGENT MARKET ANALYSIS</small>
</header>
<main>
<div class="card">
<h3>📊 MARKET CONFIGURATION</h3>
<div class="grid">
<div>
<label>Market</label>
<select id="market">
<option>NORMAL</option>
<option>OTC</option>
</select>
</div>
<div>
<label>Currency Pair</label>
<select id="pair">
<option>EUR/USD</option>
<option>GBP/USD</option>
<option>USD/JPY</option>
<option>AUD/USD</option>
<option>EUR/JPY</option>
</select>
</div>
<div>
<label>Timeframe</label>
<select id="timeframe">
<option>M1</option>
<option>M5</option>
<option>M15</option>
</select>
</div>
<div>
<label>Expiration</label>
<select id="expiration">
<option>1 MINUTE</option>
<option>5 MINUTES</option>
<option>15 MINUTES</option>
</select>
</div>
</div>
<button onclick="analyze()">ANALYZE MARKET</button>
</div>

<div class="card">
<h3>📈 MARKET ANALYSIS</h3>
<div class="signal" id="signal">WAITING FOR DATA</div>
<p id="details" class="status">
Market data not connected. No live signal available.
</p>
</div>

<div class="card">
<h3>🧠 TECHNICAL INDICATORS</h3>
<p>EMA 20 / 50: Waiting for data</p>
<p>RSI 14: Waiting for data</p>
<p>MACD: Waiting for data</p>
<p>PRICE ACTION: Waiting for data</p>
</div>

<div class="card">
<h3>📲 TELEGRAM</h3>
<p id="telegram">Checking connection...</p>
<p><small>Signals will be enabled after connecting a verified market data feed.</small></p>
</div>
</main>
<script>
async function analyze() {
  const signalEl = document.getElementById("signal");
  const detailsEl = document.getElementById("details");

  signalEl.textContent = "ANALYZING...";
  detailsEl.textContent = "Fetching live market data...";

  try {
    const response = await fetch("/api/analyze");
    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || "Analysis failed");
    }

    const results = data.results || [];

    const best = results
      .filter(r => r.signal !== "WAIT")
      .sort((a, b) => b.confidence - a.confidence)[0];

    if (best) {
      signalEl.textContent =
        best.pair + " — " + best.signal + " — " +
        best.confidence + "%";
    } else {
      signalEl.textContent = "WAIT — NO SIGNAL";
    }

    detailsEl.textContent = results.map(r =>
      r.pair + " | " + r.signal +
      " | Confidence: " + r.confidence + "%" +
      (r.rsi ? " | RSI: " + r.rsi : "") +
      (r.error ? " | " + r.error : "")
    ).join("\n");

  } catch (error) {
    signalEl.textContent = "ANALYSIS ERROR";
    detailsEl.textContent = error.message;
  }
}
fetch("/api/status").then(r=>r.json()).then(d=>{
 document.getElementById("telegram").textContent=
 "Telegram: "+d.telegram+" | Market feed: "+d.market_data;
}).catch(()=>{});
</script>
</body>
</html>`, {
      headers: { "Content-Type": "text/html;charset=UTF-8" }
    });
  }
};
export class SignalTimer {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const data = await request.json();

    await this.ctx.storage.put("pending_signal", data);

    await this.ctx.storage.setAlarm(
      Date.now() + 30000
    );

    return Response.json({
      success: true,
      message: "Signal scheduled"
    });
  }

  async alarm() {
    const pending = await this.ctx.storage.get(
      "pending_signal"
    );

    if (!pending) return;

    try {
      const response = await fetch(
        `${pending.origin}/api/analyze?timeframe=${pending.timeframe}`
      );

      const data = await response.json();

      const result = data.results?.find(
        r => r.pair === pending.pair
      );

      const confirmed =
        result && result.signal === pending.signal;

      const message = confirmed
        ? `✅ SIYAL FINAL\n${pending.pair}\n${pending.signal}\nKonfyans: ${result.confidence}%`
        : `❌ SIGNAL CANCEL\n${pending.pair}\nKondisyon mache a chanje.`;

      await fetch(
        `https://api.telegram.org/bot${this.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            chat_id: pending.chatId,
            text: message
          })
        }
      );

    } catch (error) {
      console.error("SignalTimer error:", error);
    }

    await this.ctx.storage.delete("pending_signal");
  }
}
