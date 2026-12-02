const PAIRS = ["EUR/USD", "GBP/USD", "USD/JPY"];

const INTERVALS = {
  M1: "1min",
  M5: "5min",
  M15: "15min"
};

async function sendTelegram(token, chatId, message) {
  if (!token || !chatId) {
    return false;
  }

  const response = await fetch(
    `https://api.telegram.org/bot${token}/sendMessage`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        chat_id: chatId,
        text: message
      })
    }
  );

  const result = await response.json();
  return response.ok && result.ok === true;
}

function ema(values, period) {
  const k = 2 / (period + 1);

  let value = values
    .slice(0, period)
    .reduce((a, b) => a + b, 0) / period;

  for (let i = period; i < values.length; i++) {
    value = values[i] * k + value * (1 - k);
  }

  return value;
}

function calculateRSI(prices) {
  let gains = 0;
  let losses = 0;

  for (
    let i = prices.length - 14;
    i < prices.length;
    i++
  ) {
    const change = prices[i] - prices[i - 1];

    if (change > 0) {
      gains += change;
    } else {
      losses -= change;
    }
  }

  if (losses === 0) return 100;
  if (gains === 0) return 0;

  const rs = gains / losses;

  return 100 - (100 / (1 + rs));
}

async function analyzePair(pair, timeframe, env) {
  const api = new URL(
    "https://api.twelvedata.com/time_series"
  );

  api.searchParams.set("symbol", pair);
  api.searchParams.set(
    "interval",
    INTERVALS[timeframe]
  );
  api.searchParams.set("outputsize", "60");
  api.searchParams.set(
    "apikey",
    env.TWELVE_DATA_API_KEY
  );

  const response = await fetch(api);
  const data = await response.json();

  if (!response.ok || !data.values || data.values.length < 50) {
    throw new Error(
      data.message || "Données de marché insuffisantes"
    );
  }

  const prices = data.values
    .map(c => Number(c.close))
    .reverse();

  if (prices.some(p => !Number.isFinite(p))) {
    throw new Error("Données de prix invalides");
  }

  const e20 = ema(prices, 20);
  const e50 = ema(prices, 50);
  const rsi = calculateRSI(prices);
  const lastPrice = prices[prices.length - 1];

  const upTrend = e20 > e50;
  const downTrend = e20 < e50;

  const buyRSI = rsi > 50 && rsi < 70;
  const sellRSI = rsi < 50 && rsi > 30;

  let signal = "WAIT";
  let score = 50;

  if (upTrend || downTrend) score += 20;

  if (upTrend && buyRSI) score += 15;
  if (downTrend && sellRSI) score += 15;

  if (upTrend && lastPrice > e20) score += 10;
  if (downTrend && lastPrice < e20) score += 10;

  score = Math.min(score, 95);

  if (
    upTrend &&
    buyRSI &&
    lastPrice > e20 &&
    score >= 85
  ) {
    signal = "BUY";
  } else if (
    downTrend &&
    sellRSI &&
    lastPrice < e20 &&
    score >= 85
  ) {
    signal = "SELL";
  }

  return {
    pair,
    signal,
    confidence: score,
    rsi: Number(rsi.toFixed(2)),
    ema20: Number(e20.toFixed(6)),
    ema50: Number(e50.toFixed(6)),
    price: lastPrice
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // TELEGRAM WEBHOOK

    if (
      request.method === "POST" &&
      url.pathname === "/telegram"
    ) {
      try {
        const update = await request.json();

        const chatId = update.message?.chat?.id;
        const message = update.message?.text;
        const token = env.TELEGRAM_BOT_TOKEN;

        if (token && chatId && message === "/start") {
          await env.bingo_ai_memory.put(
            "telegram_chat_id",
            String(chatId)
          );

          await sendTelegram(
            token,
            chatId,
            "🤖 Byenvini nan BINGO AI PRO!\n\nTelegram ou konekte avèk siksè.\n\nOu pral resevwa PRE-SIGNAL ak verifikasyon siyal final yo."
          );
        }

        return new Response("OK");
      } catch (error) {
        return new Response("Telegram error", {
          status: 500
        });
      }
    }

    // API STATUS

    if (url.pathname === "/api/status") {
      let chatId = null;

      try {
        chatId = await env.bingo_ai_memory.get(
          "telegram_chat_id"
        );
      } catch (error) {}

      return Response.json({
        system: "BINGO AI PRO",
        status: "ONLINE",
        market_data: env.TWELVE_DATA_API_KEY
          ? "CONFIGURED"
          : "NOT_CONFIGURED",
        telegram: env.TELEGRAM_BOT_TOKEN
          ? "CONFIGURED"
          : "NOT_CONFIGURED",
        telegram_chat: chatId
          ? "CONNECTED"
          : "WAITING_FOR_START",
        timer: env.SIGNAL_TIMER
          ? "CONFIGURED"
          : "NOT_CONFIGURED"
      });
    }

    // MARKET ANALYSIS API

    if (url.pathname === "/api/analyze") {
      try {
        if (!env.TWELVE_DATA_API_KEY) {
          return Response.json({
            success: false,
            error: "TWELVE_DATA_API_KEY manquante"
          }, { status: 500 });
        }

        let body = {};

        if (request.method === "POST") {
          body = await request.json();
        }

        const pair =
          body.pair || url.searchParams.get("pair");

        const timeframe =
          body.timeframe ||
          url.searchParams.get("timeframe") ||
          "M1";

        const expiration =
          body.expiration || "30 SECONDS";

        if (!INTERVALS[timeframe]) {
          return Response.json({
            success: false,
            error: "Période invalide"
          }, { status: 400 });
        }

        if (pair && !PAIRS.includes(pair)) {
          return Response.json({
            success: false,
            error: "Paire non autorisée"
          }, { status: 400 });
        }

        const selectedPairs = pair
          ? [pair]
          : PAIRS;

        const results = [];

        for (const selectedPair of selectedPairs) {
          try {
            const result = await analyzePair(
              selectedPair,
              timeframe,
              env
            );

            results.push(result);
          } catch (error) {
            results.push({
              pair: selectedPair,
              signal: "WAIT",
              error: error.message
            });
          }
        }

        // SEND PRE-SIGNAL AFTER MANUAL ANALYSIS

        let telegramNotice = "NOT_SENT";

        if (
          request.method === "POST" &&
          results.length === 1 &&
          results[0].signal !== "WAIT" &&
          url.searchParams.get("confirm") !== "1"
        ) {
          const result = results[0];

          const chatId = await env.bingo_ai_memory.get(
            "telegram_chat_id"
          );

          if (chatId && env.TELEGRAM_BOT_TOKEN) {
            const preMessage =
              "⚠️ PRE-SIGNAL BINGO AI PRO\n\n" +
              "Paire: " + result.pair + "\n" +
              "Direction: " + result.signal + "\n" +
              "Score technique: " + result.confidence + "\n" +
              "RSI: " + result.rsi + "\n" +
              "Période: " + timeframe + "\n\n" +
              "⏳ Vérification dans 30 secondes.\n" +
              "Préparez-vous, attendez le signal final.";

            const sent = await sendTelegram(
              env.TELEGRAM_BOT_TOKEN,
              chatId,
              preMessage
            );

            if (sent) {
              telegramNotice = "PRE_SIGNAL_SENT";

              if (env.SIGNAL_TIMER) {
                const id = env.SIGNAL_TIMER.idFromName(
                  result.pair + "_" + timeframe
                );

                const timer = env.SIGNAL_TIMER.get(id);

                await timer.fetch(
                  "https://timer/schedule",
                  {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                      origin: url.origin,
                      pair: result.pair,
                      signal: result.signal,
                      timeframe,
                      expiration,
                      chatId
                    })
                  }
                );
              }
            } else {
              telegramNotice = "TELEGRAM_SEND_FAILED";
            }
          } else {
            telegramNotice = "TELEGRAM_NOT_CONNECTED";
          }
        }

        return Response.json({
          success: true,
          timeframe,
          results,
          telegram: telegramNotice
        });

      } catch (error) {
        return Response.json({
          success: false,
          error: error.message
        }, { status: 500 });
      }
    }

    // DASHBOARD

    return new Response(`<!DOCTYPE html>
<html lang="fr">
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
.status{color:#ffca62;white-space:pre-line}
.indicator{color:#b5c8dc}
</style>
</head>

<body>

<header>
<h1>🤖 BINGO AI PRO</h1>
<small>ANALYSE DE MARCHÉ INTELLIGENTE</small>
</header>

<main>

<div class="card">
<h3>📊 CONFIGURATION DU MARCHÉ</h3>

<div class="grid">

<div>
<label>Paire de devises</label>
<select id="pair">
<option>EUR/USD</option>
<option>GBP/USD</option>
<option>USD/JPY</option>
</select>
</div>

<div>
<label>Période</label>
<select id="timeframe">
<option>M1</option>
<option>M5</option>
<option>M15</option>
</select>
</div>

<div>
<label>Expiration</label>
<select id="expiration">
<option>15 SECONDES</option>
<option>30 SECONDES</option>
<option>1 MINUTE</option>
</select>
</div>

</div>

<button id="analyzeButton" onclick="analyze()">
ANALYSER LE MARCHÉ
</button>
</div>

<div class="card">
<h3>📈 ANALYSE DE MARCHÉ</h3>

<div class="signal" id="signal">
EN ATTENTE DE DONNÉES
</div>

<p id="details" class="status">
Appuyez sur ANALYSER LE MARCHÉ pour commencer.
</p>
</div>

<div class="card">
<h3>🧠 INDICATEURS TECHNIQUES</h3>

<p class="indicator" id="ema">
EMA 20/50 : En attente de données
</p>

<p class="indicator" id="rsi">
RSI 14 : En attente de données
</p>

<p class="indicator" id="price">
Prix : En attente de données
</p>

</div>

<div class="card">
<h3>📲 TELEGRAM</h3>

<p id="telegram">
Vérification de la connexion...
</p>

<p><small>
Les signaux sont envoyés après la connexion de votre compte Telegram.
</small></p>
</div>

</main>

<script>

async function analyze() {

  const button = document.getElementById("analyzeButton");
  const signalEl = document.getElementById("signal");
  const detailsEl = document.getElementById("details");

  const pair = document.getElementById("pair").value;
  const timeframe = document.getElementById("timeframe").value;
  const expiration = document.getElementById("expiration").value;

  button.disabled = true;
  button.textContent = "ANALYSE EN COURS...";

  signalEl.textContent = "ANALYSE EN COURS...";
  detailsEl.textContent = "Récupération des données du marché...";

  try {

    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        pair: pair,
        timeframe: timeframe,
        expiration: expiration
      })
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || "Erreur d'analyse");
    }

    const result = data.results[0];

    if (result.error) {
      throw new Error(result.error);
    }

    signalEl.textContent =
      result.pair + " — " + result.signal +
      " — " + result.confidence;

    detailsEl.textContent =
      "Paire : " + result.pair +
      "\\nSignal : " + result.signal +
      "\\nScore technique : " + result.confidence +
      "\\nRSI : " + result.rsi +
      "\\nPériode : " + timeframe +
      "\\nExpiration choisie : " + expiration +
      "\\nTelegram : " + data.telegram;

    document.getElementById("ema").textContent =
      "EMA 20 : " + result.ema20 +
      " | EMA 50 : " + result.ema50;

    document.getElementById("rsi").textContent =
      "RSI 14 : " + result.rsi;

    document.getElementById("price").textContent =
      "Prix : " + result.price;

  } catch (error) {

    signalEl.textContent = "ERREUR D'ANALYSE";
    detailsEl.textContent = error.message;

  } finally {

    button.disabled = false;
    button.textContent = "ANALYSER LE MARCHÉ";

  }
}

async function checkStatus() {

  try {

    const response = await fetch("/api/status");
    const data = await response.json();

    document.getElementById("telegram").textContent =
      "Telegram : " + data.telegram +
      " | Compte : " + data.telegram_chat +
      " | Marché : " + data.market_data +
      " | Timer : " + data.timer;

  } catch (error) {

    document.getElementById("telegram").textContent =
      "Erreur de connexion.";

  }
}

checkStatus();

</script>

</body>
</html>`, {
      headers: {
        "Content-Type": "text/html;charset=UTF-8"
      }
    });
  }
};

// DURABLE OBJECT: SIGNAL CONFIRMATION

export class SignalTimer {

  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {

    const data = await request.json();

    await this.ctx.storage.put(
      "pending_signal",
      data
    );

    await this.ctx.storage.setAlarm(
      Date.now() + 30000
    );

    return Response.json({
      success: true,
      message: "Signal programmé"
    });
  }

  async alarm() {

    const pending = await this.ctx.storage.get(
      "pending_signal"
    );

    if (!pending) return;

    try {

      const url = new URL(
        pending.origin + "/api/analyze"
      );

      url.searchParams.set("pair", pending.pair);
      url.searchParams.set(
        "timeframe",
        pending.timeframe
      );
      url.searchParams.set("confirm", "1");

      const response = await fetch(url);
      const data = await response.json();

      const result = data.results?.find(
        r => r.pair === pending.pair
      );

      const confirmed =
        result &&
        result.signal === pending.signal;

      let message;

      if (confirmed) {

        message =
          "✅ SIYAL FINAL BINGO AI PRO\n\n" +
          "Paire : " + pending.pair + "\n" +
          "Direksyon : " + pending.signal + "\n" +
          "Score technique : " + result.confidence + "\n" +
          "RSI : " + result.rsi + "\n" +
          "Peryòd : " + pending.timeframe + "\n\n" +
          "Siyal la konfime.";

      } else {

        message =
          "❌ SIYAL ANILE\n\n" +
          "Paire : " + pending.pair + "\n" +
          "Siyal la pa jwenn konfimasyon apre 30 segonn.";

      }

      await sendTelegram(
        this.env.TELEGRAM_BOT_TOKEN,
        pending.chatId,
        message
      );

    } catch (error) {

      console.error(
        "SignalTimer error:",
        error
      );

    }

    await this.ctx.storage.delete(
      "pending_signal"
    );
  }
}
