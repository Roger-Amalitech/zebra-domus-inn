/* =========================================
   ZEBRA DOMUS INN
   Paypack: takes MTN MoMo and Airtel Money payments on the website.
   https://docs.paypack.rw

   On Render (Environment), never in the code:
     PAYPACK_CLIENT_ID       the application's client id
     PAYPACK_CLIENT_SECRET   the application's client secret (shown once by Paypack)
     PAYPACK_WEBHOOK_SECRET  the webhook secret ("copy webhook secret" in Paypack)
     PAYPACK_MODE            production (default) or development; must match the webhook's mode
   With no client id or secret, paying online stays off and nothing else changes.
========================================= */

const crypto = require("crypto");

const API = (process.env.PAYPACK_API_URL || "https://payments.paypack.rw/api").replace(/\/+$/, "");
const TIMEOUT_MS = 15000;

function configured() {
  return Boolean(process.env.PAYPACK_CLIENT_ID && process.env.PAYPACK_CLIENT_SECRET);
}

function mode() {
  return process.env.PAYPACK_MODE === "development" ? "development" : "production";
}

class PaypackError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status || 0;
  }
}

async function call(method, path, { body, token, headers } = {}) {
  let response;
  try {
    response = await fetch(API + path, {
      method,
      headers: {
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers || {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new PaypackError(`Paypack could not be reached (${error.name})`, 0);
  }
  let data = {};
  try {
    data = await response.json();
  } catch (error) {
    data = {};
  }
  if (!response.ok) throw new PaypackError(`Paypack answered ${response.status}${data.message ? `: ${String(data.message).slice(0, 120)}` : ""}`, response.status);
  return data;
}

// the access token lasts about 15 minutes: keep it 12, then ask again
let cached = { access: "", until: 0 };

async function accessToken() {
  if (cached.access && Date.now() < cached.until) return cached.access;
  const data = await call("POST", "/auth/agents/authorize", {
    body: { client_id: process.env.PAYPACK_CLIENT_ID, client_secret: process.env.PAYPACK_CLIENT_SECRET },
  });
  if (!data.access) throw new PaypackError("Paypack gave no access token", 0);
  cached = { access: data.access, until: Date.now() + 12 * 60 * 1000 };
  return cached.access;
}

async function withToken(work) {
  try {
    return await work(await accessToken());
  } catch (error) {
    if (error.status !== 401) throw error;
    cached = { access: "", until: 0 }; // the token ran out early: once more with a new one
    return work(await accessToken());
  }
}

/* Asks the guest's phone for the payment. Returns { ref, status } (status "pending"). */
async function cashin(amount, number, idempotencyKey) {
  return withToken((token) => call("POST", "/transactions/cashin", {
    token,
    body: { amount, number },
    headers: { "Idempotency-Key": idempotencyKey, "X-Webhook-Mode": mode() },
  }));
}

/* The transaction as Paypack has it, or null while it is not processed yet. */
async function findTransaction(ref) {
  try {
    return await withToken((token) => call("GET", `/transactions/find/${encodeURIComponent(ref)}`, { token }));
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

/* The webhook is signed: HMAC-SHA256 of the raw body with the webhook secret, in base64. */
function signatureIsValid(rawBody, signature) {
  const secret = process.env.PAYPACK_WEBHOOK_SECRET;
  if (!secret || !signature || !Buffer.isBuffer(rawBody)) return false;
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(rawBody).digest("base64"));
  const given = Buffer.from(String(signature).trim());
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

module.exports = { configured, cashin, findTransaction, signatureIsValid, PaypackError };
