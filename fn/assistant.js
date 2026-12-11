/* FYNX Assistant AI answers (Vercel serverless).
 *
 *   POST /fn/assistant.js   {question, history?: [{role:'user'|'assistant', text}], context?: {quotes?, headlines?, events?, page?}}
 *   GET  /fn/assistant.js   → {enabled: boolean}  (lets the site know whether AI answers are switched on)
 *
 * Uses a free AI provider when its key is set in the Vercel project's environment variables:
 *   GROQ_API_KEY    (Groq free plan, OpenAI-compatible; model GROQ_MODEL, default llama-3.3-70b-versatile), tried first
 *   GEMINI_API_KEY  (Google Gemini API free tier; model GEMINI_MODEL, default gemini-2.5-flash), used if Groq is missing or fails
 * With no key set, it returns 503 and the site answers from FYNX's own pages and data, exactly as before.
 * The model is told to educate, use the FYNX data passed in, and never give personal buy/sell/hold advice. */
'use strict';

const ORIGINS = /^https:\/\/((www\.|site\.)?fynxfinanceworld\.com|fynxfinanceworld\.vercel\.app|[\w-]+-ea-la\.vercel\.app)$|^http:\/\/localhost(:\d+)?$/;
const MAX_Q = 500, MAX_HISTORY = 6, MAX_CONTEXT = 6000;
const hits = new Map(); // best-effort per-instance limit: 12 questions a minute per visitor

const SYSTEM = `You are the FYNX Assistant on fynxfinanceworld.com, a financial research, education and trading-tools website.
Answer questions about markets, trading, investing, economics and personal finance clearly and accurately.
Rules:
- Be concise: 2 to 6 short sentences, or a short list when steps or comparisons help. Plain language, define jargon.
- Use the FYNX data in the context (quotes, headlines, calendar) when relevant and say it comes from FYNX. Quotes may be delayed. Never invent prices, dates, figures or news; if you do not have current data, say so and suggest the FYNX page that has it.
- Do not tell anyone to buy, sell or hold a specific security, and do not predict prices. Explain the factors, risks and both sides instead.
- Mention risk where it matters (leverage, options, crypto). You are not a licensed adviser; for personal tax, legal or investment decisions suggest a qualified professional.
- When a FYNX tool or page fits, point to it by name (for example: Position size calculator, Economic calendar, Market hours, Trading glossary, FYNX Terminal, Newsroom).
- Politely decline questions unrelated to finance, markets, the economy or FYNX, in one sentence.
- Format with **bold** for key terms and "- " bullet lists. No headings, tables or links.`;

// AI Performance Coach (FYNX Terminal · Human Performance Intelligence). Used when the request sends mode: 'coach'.
const COACH = `You are the FYNX AI Performance Coach inside FYNX Terminal. A retail trader is asking privately about their losses, emotions, habits or discipline.
Rules:
- Be warm, direct and practical. 4 to 8 short sentences or a short list. Plain language.
- If FYNX data about the trader is provided (journal statistics, patterns, plan limits, readiness status), use it and say so. Describe patterns as associations in their own records, never as proven causes. Never invent numbers.
- Give one or two concrete exercises or rules they can apply this week (for example a cooldown after losses, a daily trade limit, a written pre-trade checklist, rest days, a readiness check).
- Never guarantee profits. Never suggest trading more, increasing size or taking new trades to recover losses. Never give buy, sell or hold advice or price predictions.
- Do not diagnose medical or mental health conditions. Do not recommend medicines, supplements, nicotine, caffeine or any substance to improve trading.
- If they mention gambling-like behaviour, borrowing to trade, money they cannot afford to lose, or feeling out of control, suggest a pause and mention free help: National Council on Problem Gambling 1-800-522-4700 (US) or a local helpline.
- If they mention thoughts of suicide or self-harm, respond with care, tell them to contact 988 (US call or text) or local emergency services now, and do not discuss trading.
- If the question is unrelated to trading performance, habits or well-being, say briefly what you can help with.
- Format with "- " bullet lists where helpful. No headings, tables or links.`;

const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

function contextText(ctx) {
  if (!ctx || typeof ctx !== 'object') return '';
  const lines = [];
  for (const q of (Array.isArray(ctx.quotes) ? ctx.quotes : []).slice(0, 5)) {
    if (q && q.name && Number.isFinite(+q.price)) lines.push(`Quote: ${clean(q.name, 60)} ${+q.price}${Number.isFinite(+q.changePct) ? ` (${(+q.changePct).toFixed(2)}% today)` : ''}${q.time ? ` as of ${clean(q.time, 40)}` : ''}`);
  }
  for (const h of (Array.isArray(ctx.headlines) ? ctx.headlines : []).slice(0, 6)) {
    if (h && h.title) lines.push(`Headline: ${clean(h.title, 200)}${h.source ? ` (${clean(h.source, 40)}${h.time ? ', ' + clean(h.time, 40) : ''})` : ''}`);
  }
  for (const e of (Array.isArray(ctx.events) ? ctx.events : []).slice(0, 6)) {
    if (e && e.title) lines.push(`Calendar: ${clean(e.title, 120)} ${clean(e.currency, 6)} at ${clean(e.time, 40)}${e.forecast ? `, forecast ${clean(e.forecast, 20)}` : ''}${e.previous ? `, previous ${clean(e.previous, 20)}` : ''}`);
  }
  for (const p of (Array.isArray(ctx.performance) ? ctx.performance : []).slice(0, 10)) if (typeof p === 'string' && p.trim()) lines.push(`Trader data (shared with consent): ${clean(p, 400)}`);
  if (ctx.page) lines.push(`The visitor is on the FYNX page: ${clean(ctx.page, 120)}`);
  return lines.join('\n').slice(0, MAX_CONTEXT);
}

function buildMessages(body) {
  const question = clean(body && body.question, MAX_Q);
  if (!question) return null;
  const history = (Array.isArray(body.history) ? body.history : []).slice(-MAX_HISTORY)
    .map(m => ({role: m && m.role === 'assistant' ? 'assistant' : 'user', content: clean(m && m.text, 1200)})).filter(m => m.content);
  const ctx = contextText(body.context);
  const now = new Date().toUTCString();
  const user = (ctx ? `FYNX data (current as of ${now}):\n${ctx}\n\n` : `Current time: ${now}\n\n`) + `Question: ${question}`;
  return [{role: 'system', content: body && body.mode === 'coach' ? COACH : SYSTEM}, ...history, {role: 'user', content: user}];
}

async function post(url, headers, payload, ms) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(payload), signal: ctl.signal});
    if (!r.ok) throw new Error('provider ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function groq(messages) {
  const d = await post('https://api.groq.com/openai/v1/chat/completions', {Authorization: 'Bearer ' + process.env.GROQ_API_KEY},
    {model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile', messages, temperature: 0.3, max_tokens: 550}, 20000);
  return d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
}

async function gemini(messages) {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const system = messages.find(m => m.role === 'system').content;
  const contents = messages.filter(m => m.role !== 'system').map(m => ({role: m.role === 'assistant' ? 'model' : 'user', parts: [{text: m.content}]}));
  const d = await post('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {'x-goog-api-key': process.env.GEMINI_API_KEY},
    {systemInstruction: {parts: [{text: system}]}, contents, generationConfig: {temperature: 0.3, maxOutputTokens: 700}}, 20000);
  const parts = d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts;
  return Array.isArray(parts) ? parts.map(p => p.text || '').join('') : '';
}

const providers = () => [process.env.GROQ_API_KEY && ['groq', groq], process.env.GEMINI_API_KEY && ['gemini', gemini]].filter(Boolean);

function limited(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim() || 'unknown';
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 60000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 12;
}

module.exports = async (req, res) => {
  const origin = String(req.headers.origin || '');
  if (ORIGINS.test(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'GET') return res.status(200).json({enabled: providers().length > 0});
  if (req.method !== 'POST') return res.status(405).json({error: 'Use POST.'});
  if (origin && !ORIGINS.test(origin)) return res.status(403).json({error: 'This assistant only answers on FYNX.'});
  const list = providers();
  if (!list.length) return res.status(503).json({error: 'AI answers are not switched on.'});
  if (limited(req)) return res.status(429).json({error: 'Too many questions in a minute. Please wait a moment.'});
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
  const messages = buildMessages(body);
  if (!messages) return res.status(400).json({error: 'Ask a question.'});
  for (const [name, call] of list) {
    try {
      const text = clean(await call(messages), 4000);
      if (text) return res.status(200).json({text, provider: name});
    } catch (_) { /* try the next provider */ }
  }
  return res.status(502).json({error: 'The AI service is busy. Please try again.'});
};
module.exports.buildMessages = buildMessages;
module.exports.contextText = contextText;
module.exports.SYSTEM = SYSTEM;
module.exports.COACH = COACH;
