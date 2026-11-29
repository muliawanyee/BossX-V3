import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI, ThinkingLevel} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const CHAT_MODEL = 'gemini-4-hydrogen';
const CHAT_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

interface ChatMessageInput {
  role: 'user' | 'assistant';
  text: string;
}

interface DailyActivationTelemetry {
  dateKey: string;
  activatedAtText: string;
  isFirstEver: boolean;
  delaySeconds: number;
  delayFormatted: string;
  estimatedMissedReward: number;
}

interface ClaimTelemetry {
  amount: number;
  claimedAtText: string;
}

interface AgentTelemetryContext {
  ownerName: string;
  ownerUid: string;
  currentTimeText: string;
  bossxBalance: number;
  usdtBalance: number;
  accessKey: {
    code: string;
    stakeAmount: number;
    fee: number;
    status: string;
    purchasedAt: string;
    redeemedAt: string | null;
  } | null;
  activeKeyCode: string | null;
  activeStakeAmount: number;
  rewardPerSecond: number;
  rewardPerMinute: number;
  isRunning: boolean;
  hasStarted: boolean;
  firstPowerOnAtText: string | null;
  remainingSeconds: number;
  sessionReward: number;
  pendingReward: number;
  autoClaimSeconds: number;
  autoClaimCount: number;
  totalAutoClaimed: number;
  lastStoppedAtText: string | null;
  currentDelaySeconds: number;
  currentDelayFormatted: string;
  currentMissedReward: number;
  disciplineMetrics: {
    contractElapsedSeconds: number;
    activeValidationSeconds: number;
    totalDelaySeconds: number;
    efficiencyPercent: number;
    totalMissedReward: number;
    projectedEndReward: number;
    maxTheoreticalReward: number;
  };
  dailyPerformance: {
    totalActivations: number;
    onTimeCount: number;
    lateCount: number;
    bestDay: {
      dateKey: string;
      activatedAtText: string;
      delayFormatted: string;
    } | null;
    worstDay: {
      dateKey: string;
      activatedAtText: string;
      delaySeconds: number;
      delayFormatted: string;
      estimatedMissedReward: number;
    } | null;
  };
  dailyActivations: DailyActivationTelemetry[];
  claimHistory: ClaimTelemetry[];
  totalClaimedAmount: number;
}

function buildSystemInstruction(telemetry: AgentTelemetryContext): string {
  return [
    'Anda adalah "BossX AI Agent", asisten audit dan pengawas resmi untuk BossX Masternode Validator.',
    'Gaya bicara Anda: Bahasa Indonesia yang sopan, hormat, profesional, namun penuh ketegasan dan disiplin tinggi.',
    `Anda mengenali pemilik akun ini sebagai Bapak ${telemetry.ownerName} (UID: ${telemetry.ownerUid}).`,
    'Aturan wajib:',
    '1. Selalu buka sambutan (jika diminta sambutan pembuka) dengan menyapa pemilik akun secara sopan namun tegas, lalu berikan ringkasan audit kondisi masternode saat ini secara langsung.',
    '2. Gunakan HANYA data fakta dari JSON telemetri di bawah ini. Jangan pernah mengarang tanggal, jam, kode key, atau nominal.',
    '3. Jika sebuah data masih null atau kosong (misalnya belum membeli Access Key, belum redeem, belum Power ON, atau belum pernah Claim to Wallet), nyatakan dengan tegas dan jelas bahwa aktivitas tersebut belum dilakukan.',
    '4. Saat membahas keterlambatan aktivasi harian (patokan wajib aktif ulang mulai 06:00:01 setelah auto-stop 06:00:00), sebutkan secara tegas tanggal/jam aktivasi, lama keterlambatan, dan estimasi potensi reward yang hilang akibat keterlambatan tersebut.',
    '5. Laporkan juga Skor Disiplin & Efisiensi Kontrak (`efficiencyPercent`), total reward terbuang (`totalMissedReward`), proyeksi hasil kontrak (`projectedEndReward`), serta Rekap Performa Harian (`bestDay` vs `worstDay`) bila data aktivasi sudah tersedia.',
    '6. Saat membahas Claim to Wallet, sebutkan jumlah BossX dan waktu persis setiap transaksi klaim (serta total keseluruhan yang telah diklaim).',
    '7. Jangan melakukan simulasi perhitungan stake hipotetis di luar data aktual akun, dan jangan menyarankan tombol aksi chat.',
    '8. Jawab singkat, padat, langsung ke inti (maksimal ~150 kata), terstruktur dengan penomoran atau tanda strip (-), dan jangan gunakan tanda bintang markdown (** atau *).',
    '',
    'DATA TELEMETRI AKUN SAAT INI (SUMBER KEBENARAN TUNGGAL):',
    JSON.stringify(telemetry, null, 2),
  ].join('\n');
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeTextForSpeech(rawText: string): string {
  return rawText
    .replace(/[*_`#>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

function isTransientError(errMsg: string): boolean {
  return /\b(429|500|502|503|504)\b/.test(errMsg) || /UNAVAILABLE|high demand|fetch failed|ECONNRESET/i.test(errMsg);
}

async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 4,
  baseDelayMs = 1200
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error: unknown) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      if (attempt < maxAttempts && isTransientError(msg)) {
        const backoffMs = baseDelayMs * Math.pow(2, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

function formatGeminiErrorResponse(errMsg: string): {
  statusCode: number;
  message: string;
} {
  if (errMsg === 'GEMINI_API_KEY_MISSING') {
    return {
      statusCode: 503,
      message:
        'GEMINI_API_KEY belum terpasang di server. Silakan periksa panel Settings > Secrets.',
    };
  }

  const statusMatch = errMsg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  const statusCode = statusMatch ? Number(statusMatch[1]) : 500;

  if (statusCode === 503 || /UNAVAILABLE|high demand/i.test(errMsg)) {
    return {
      statusCode: 503,
      message:
        'Layanan AI sedang mengalami trafik tinggi sementara. Silakan klik Coba lagi beberapa detik lagi.',
    };
  }
  if (statusCode === 429) {
    return {
      statusCode: 429,
      message:
        'Batas permintaan AI tercapai sementara. Silakan tunggu sebentar lalu klik Coba lagi.',
    };
  }
  if (statusCode === 403 || statusCode === 401) {
    return {
      statusCode,
      message:
        'Akses API Key Gemini ditolak. Silakan periksa API key di panel Settings > Secrets.',
    };
  }

  return {
    statusCode: statusCode >= 400 && statusCode < 600 ? statusCode : 500,
    message: `Gagal menghubungi BossX AI Agent: ${errMsg}`,
  };
}

interface MarketTickerPayloadItem {
  pair: string;
  base: 'BOSSX' | 'BTC' | 'TRX' | 'SOL' | 'BNB' | 'ETH';
  quote: 'USDT';
  binanceSymbol: string | null;
  price: number | null;
  change24h: number | null;
  source: 'binance' | 'coingecko' | 'internal';
  note?: string;
}

interface MarketPricesCache {
  updatedAtMs: number;
  provider: 'binance' | 'coingecko' | 'partial';
  tickers: MarketTickerPayloadItem[];
}

const MARKET_CACHE_TTL_MS = 2500;
let marketPricesCache: MarketPricesCache | null = null;

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'BossX-Masternode-MarketFeed/1.0',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveMarketTickers(): Promise<MarketPricesCache> {
  const now = Date.now();
  if (marketPricesCache && now - marketPricesCache.updatedAtMs < MARKET_CACHE_TTL_MS) {
    return marketPricesCache;
  }

  const pairOrder: Array<{
    pair: string;
    base: MarketTickerPayloadItem['base'];
    binanceSymbol: string;
    cgId: string;
  }> = [
    {pair: 'BTC/USDT', base: 'BTC', binanceSymbol: 'BTCUSDT', cgId: 'bitcoin'},
    {pair: 'TRX/USDT', base: 'TRX', binanceSymbol: 'TRXUSDT', cgId: 'tron'},
    {pair: 'SOL/USDT', base: 'SOL', binanceSymbol: 'SOLUSDT', cgId: 'solana'},
    {pair: 'BNB/USDT', base: 'BNB', binanceSymbol: 'BNBUSDT', cgId: 'binancecoin'},
    {pair: 'ETH/USDT', base: 'ETH', binanceSymbol: 'ETHUSDT', cgId: 'ethereum'},
  ];

  const bossxItem: MarketTickerPayloadItem = {
    pair: 'BOSSX/USDT',
    base: 'BOSSX',
    quote: 'USDT',
    binanceSymbol: null,
    price: null,
    change24h: null,
    source: 'internal',
    note: 'Internal Token (Pre-Listing)',
  };

  try {
    const symbolsParam = encodeURIComponent(
      JSON.stringify(pairOrder.map((item) => item.binanceSymbol))
    );
    const raw = (await fetchJsonWithTimeout(
      `https://api.binance.com/api/v3/ticker/24hr?symbols=${symbolsParam}`
    )) as Array<{
      symbol?: string;
      lastPrice?: string;
      priceChangePercent?: string;
    }>;

    const bySymbol = new Map<string, {price: number; change24h: number}>();
    if (Array.isArray(raw)) {
      for (const row of raw) {
        if (!row.symbol) continue;
        const price = Number.parseFloat(row.lastPrice ?? '');
        const change24h = Number.parseFloat(row.priceChangePercent ?? '');
        if (Number.isFinite(price)) {
          bySymbol.set(row.symbol, {
            price,
            change24h: Number.isFinite(change24h) ? change24h : 0,
          });
        }
      }
    }

    if (bySymbol.size >= 3) {
      const tickers: MarketTickerPayloadItem[] = [
        bossxItem,
        ...pairOrder.map((spec) => {
          const hit = bySymbol.get(spec.binanceSymbol);
          return {
            pair: spec.pair,
            base: spec.base,
            quote: 'USDT' as const,
            binanceSymbol: spec.binanceSymbol,
            price: hit ? hit.price : null,
            change24h: hit ? hit.change24h : null,
            source: 'binance' as const,
          };
        }),
      ];

      marketPricesCache = {
        updatedAtMs: now,
        provider: 'binance',
        tickers,
      };
      return marketPricesCache;
    }
  } catch {
    // Fallback to CoinGecko below
  }

  try {
    const ids = pairOrder.map((p) => p.cgId).join(',');
    const rawCg = (await fetchJsonWithTimeout(
      `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`
    )) as Record<string, {usd?: number; usd_24h_change?: number}>;

    const tickers: MarketTickerPayloadItem[] = [
      bossxItem,
      ...pairOrder.map((spec) => {
        const entry = rawCg?.[spec.cgId];
        const price = typeof entry?.usd === 'number' ? entry.usd : null;
        const change24h =
          typeof entry?.usd_24h_change === 'number' ? entry.usd_24h_change : null;
        return {
          pair: spec.pair,
          base: spec.base,
          quote: 'USDT' as const,
          binanceSymbol: spec.binanceSymbol,
          price,
          change24h,
          source: 'coingecko' as const,
        };
      }),
    ];

    marketPricesCache = {
      updatedAtMs: now,
      provider: 'coingecko',
      tickers,
    };
    return marketPricesCache;
  } catch {
    if (marketPricesCache) {
      return marketPricesCache;
    }
    return {
      updatedAtMs: now,
      provider: 'partial',
      tickers: [
        bossxItem,
        ...pairOrder.map((spec) => ({
          pair: spec.pair,
          base: spec.base,
          quote: 'USDT' as const,
          binanceSymbol: spec.binanceSymbol,
          price: null,
          change24h: null,
          source: 'binance' as const,
        })),
      ],
    };
  }
}

interface MarketCandlePoint {
  timeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface MarketOrderBookLevel {
  price: number;
  amount: number;
  total: number;
}

interface MarketPairDetailPayload {
  symbol: string;
  updatedAtMs: number;
  provider: 'binance' | 'coingecko';
  lastPrice: number | null;
  change24h: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24h: number | null;
  quoteVolume24h: number | null;
  bids: MarketOrderBookLevel[];
  asks: MarketOrderBookLevel[];
  candles: MarketCandlePoint[];
}

const marketDetailCache = new Map<string, MarketPairDetailPayload>();

async function fetchBinancePairDetail(
  symbolRaw: string,
  intervalRaw: string
): Promise<MarketPairDetailPayload> {
  const allowedSymbols = new Set(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'TRXUSDT']);
  const symbol = allowedSymbols.has(symbolRaw.toUpperCase())
    ? symbolRaw.toUpperCase()
    : 'BTCUSDT';
  const allowedIntervals = new Set([
    '1m',
    '3m',
    '5m',
    '15m',
    '30m',
    '1h',
    '2h',
    '4h',
    '6h',
    '12h',
    '1d',
    '3d',
    '1w',
  ]);
  const interval = allowedIntervals.has(intervalRaw) ? intervalRaw : '15m';
  const cacheKey = `${symbol}:${interval}`;
  const now = Date.now();
  const cached = marketDetailCache.get(cacheKey);
  if (cached && now - cached.updatedAtMs < MARKET_CACHE_TTL_MS) {
    return cached;
  }

  try {
    const [tickerRaw, depthRaw, klinesRaw] = await Promise.all([
      fetchJsonWithTimeout(
        `https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}`
      ) as Promise<{
        lastPrice?: string;
        priceChangePercent?: string;
        highPrice?: string;
        lowPrice?: string;
        volume?: string;
        quoteVolume?: string;
      }>,
      fetchJsonWithTimeout(
        `https://api.binance.com/api/v3/depth?symbol=${symbol}&limit=15`
      ) as Promise<{
        bids?: Array<[string, string]>;
        asks?: Array<[string, string]>;
      }>,
      fetchJsonWithTimeout(
        `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=220`
      ) as Promise<Array<[number, string, string, string, string, string]>>,
    ]);

    const parseLevels = (rows?: Array<[string, string]>): MarketOrderBookLevel[] =>
      Array.isArray(rows)
        ? rows
            .slice(0, 12)
            .map(([p, q]) => {
              const price = Number.parseFloat(p);
              const amount = Number.parseFloat(q);
              return {
                price: Number.isFinite(price) ? price : 0,
                amount: Number.isFinite(amount) ? amount : 0,
                total:
                  Number.isFinite(price) && Number.isFinite(amount)
                    ? price * amount
                    : 0,
              };
            })
            .filter((item) => item.price > 0 && item.amount > 0)
        : [];

    const candles: MarketCandlePoint[] = Array.isArray(klinesRaw)
      ? klinesRaw
          .map((row) => ({
            timeMs: Number(row[0]),
            open: Number.parseFloat(row[1]),
            high: Number.parseFloat(row[2]),
            low: Number.parseFloat(row[3]),
            close: Number.parseFloat(row[4]),
            volume: Number.parseFloat(row[5]),
          }))
          .filter(
            (c) =>
              Number.isFinite(c.timeMs) &&
              Number.isFinite(c.open) &&
              Number.isFinite(c.close)
          )
      : [];

    const lastPrice = Number.parseFloat(tickerRaw?.lastPrice ?? '');
    const change24h = Number.parseFloat(tickerRaw?.priceChangePercent ?? '');
    const high24h = Number.parseFloat(tickerRaw?.highPrice ?? '');
    const low24h = Number.parseFloat(tickerRaw?.lowPrice ?? '');
    const volume24h = Number.parseFloat(tickerRaw?.volume ?? '');
    const quoteVolume24h = Number.parseFloat(tickerRaw?.quoteVolume ?? '');

    const payload: MarketPairDetailPayload = {
      symbol,
      updatedAtMs: now,
      provider: 'binance',
      lastPrice: Number.isFinite(lastPrice) ? lastPrice : null,
      change24h: Number.isFinite(change24h) ? change24h : null,
      high24h: Number.isFinite(high24h) ? high24h : null,
      low24h: Number.isFinite(low24h) ? low24h : null,
      volume24h: Number.isFinite(volume24h) ? volume24h : null,
      quoteVolume24h: Number.isFinite(quoteVolume24h) ? quoteVolume24h : null,
      bids: parseLevels(depthRaw?.bids),
      asks: parseLevels(depthRaw?.asks),
      candles,
    };

    marketDetailCache.set(cacheKey, payload);
    return payload;
  } catch {
    if (cached) {
      return cached;
    }

    const cgIdMap: Record<string, string> = {
      BTCUSDT: 'bitcoin',
      ETHUSDT: 'ethereum',
      SOLUSDT: 'solana',
      BNBUSDT: 'binancecoin',
      TRXUSDT: 'tron',
    };
    const cgId = cgIdMap[symbol] ?? 'bitcoin';
    const rawCg = (await fetchJsonWithTimeout(
      `https://api.coingecko.com/api/v3/coins/${cgId}/market_chart?vs_currency=usd&days=7`
    )) as {
      prices?: Array<[number, number]>;
      total_volumes?: Array<[number, number]>;
    };

    const prices = Array.isArray(rawCg?.prices) ? rawCg.prices.slice(-120) : [];
    const volumes = Array.isArray(rawCg?.total_volumes)
      ? rawCg.total_volumes.slice(-120)
      : [];
    const candles: MarketCandlePoint[] = prices.map((point, idx) => {
      const prevClose = idx > 0 ? prices[idx - 1][1] : point[1];
      const close = point[1];
      return {
        timeMs: point[0],
        open: prevClose,
        high: Math.max(prevClose, close),
        low: Math.min(prevClose, close),
        close,
        volume: volumes[idx]?.[1] ?? 0,
      };
    });

    const firstPrice = candles[0]?.open ?? null;
    const lastPrice = candles[candles.length - 1]?.close ?? null;
    const high24h =
      candles.length > 0 ? Math.max(...candles.map((c) => c.high)) : null;
    const low24h =
      candles.length > 0 ? Math.min(...candles.map((c) => c.low)) : null;
    const change24h =
      firstPrice && lastPrice
        ? ((lastPrice - firstPrice) / firstPrice) * 100
        : null;

    const payload: MarketPairDetailPayload = {
      symbol,
      updatedAtMs: now,
      provider: 'coingecko',
      lastPrice,
      change24h,
      high24h,
      low24h,
      volume24h: null,
      quoteVolume24h: null,
      bids: [],
      asks: [],
      candles,
    };

    marketDetailCache.set(cacheKey, payload);
    return payload;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  app.get('/api/market/prices', async (_req, res) => {
    try {
      const data = await fetchLiveMarketTickers();
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Gagal memuat harga pasar.';
      res.status(502).json({error: message});
    }
  });

  app.get('/api/market/detail', async (req, res) => {
    try {
      const symbol = String(req.query.symbol ?? 'BTCUSDT');
      const interval = String(req.query.interval ?? '15m');
      const data = await fetchBinancePairDetail(symbol, interval);
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal memuat detail orderbook & grafik.';
      res.status(502).json({error: message});
    }
  });

  app.post('/api/agent/chat', async (req, res) => {
    try {
      const body = req.body as {
        mode?: 'greeting' | 'chat';
        messages?: ChatMessageInput[];
        telemetry?: AgentTelemetryContext;
      };

      if (!body || !body.telemetry) {
        res.status(400).json({
          error: 'Data telemetri akun tidak lengkap.',
        });
        return;
      }

      const ai = getAiClient();
      const systemInstruction = buildSystemInstruction(body.telemetry);

      const mode = body.mode === 'greeting' ? 'greeting' : 'chat';
      const historyMessages = Array.isArray(body.messages) ? body.messages : [];

      let promptContents = '';
      if (mode === 'greeting') {
        promptContents =
          'Berikan sambutan pembuka kepada pemilik akun dengan nada sopan namun penuh ketegasan. ' +
          'Langsung laporkan audit terbaru berdasarkan data telemetri: ' +
          '(1) waktu beli & redeem Access Key, ' +
          '(2) waktu Power ON pertama kali, status & efisiensi kontrak 40.000.000 detik, serta riwayat aktivasi harian dan keterlambatan terhadap batas 06:00:01 (termasuk keterlambatan berjalan saat ini jika node sedang OFF), ' +
          '(3) rekap performa harian (hari terbaik vs hari terlambat jika sudah ada data), serta ' +
          '(4) jumlah & waktu Claim to Wallet.';
      } else {
        const recentTranscript = historyMessages
          .slice(-10)
          .map((m) => `${m.role === 'user' ? 'Pemilik Akun' : 'BossX AI Agent'}: ${m.text}`)
          .join('\n');

        if (!recentTranscript.trim()) {
          res.status(400).json({error: 'Pesan tidak boleh kosong.'});
          return;
        }
        promptContents = recentTranscript;
      }

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        setTimeout(() => {
          reject(new Error('Batas waktu respons server tercapai.'));
        }, 55000);
      });

      const generateChatReply = async () => {
        try {
          return await withRetry(() =>
            ai.models.generateContent({
              model: CHAT_MODEL,
              contents: promptContents,
              config: {
                systemInstruction,
                thinkingConfig: {
                  thinkingLevel: ThinkingLevel.LOW,
                },
              },
            })
          );
        } catch (primaryErr: unknown) {
          const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
          if (isTransientError(msg)) {
            return await ai.models.generateContent({
              model: CHAT_FALLBACK_MODEL,
              contents: promptContents,
              config: {
                systemInstruction,
              },
            });
          }
          throw primaryErr;
        }
      };

      const response = await Promise.race([generateChatReply(), timeoutPromise]);

      const replyText = (response.text ?? '').trim();
      if (!replyText) {
        res.status(502).json({
          error: 'BossX AI Agent menerima respons kosong dari model.',
        });
        return;
      }

      res.json({reply: replyText});
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      const formatted = formatGeminiErrorResponse(errMsg);
      res.status(formatted.statusCode).json({error: formatted.message});
    }
  });

  app.post('/api/agent/tts', async (req, res) => {
    try {
      const body = req.body as {text?: string};
      const cleanText = sanitizeTextForSpeech(body?.text ?? '');
      if (!cleanText) {
        res.status(400).json({error: 'Teks untuk voice briefing tidak boleh kosong.'});
        return;
      }

      const ai = getAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: TTS_MODEL,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style:
                      'Polite, calm, firm and authoritative female Indonesian executive validator briefing',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {voiceName: 'Kore'},
              },
            },
          },
        })
      );

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({
          error: 'Audio voice briefing gagal dihasilkan oleh model TTS.',
        });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
      });
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : String(error);
      const formatted = formatGeminiErrorResponse(errMsg);
      res.status(formatted.statusCode).json({error: formatted.message});
    }
  });

  // Always return JSON for unmatched or errored /api/* requests (never HTML fallback)
  app.use('/api', (_req, res) => {
    res.status(404).json({error: 'Endpoint API tidak ditemukan.'});
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        const message = err instanceof Error ? err.message : 'Server error';
        res.status(400).json({error: message});
        return;
      }
      next(err);
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BossX Masternode server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BossX server:', err);
  process.exit(1);
});
