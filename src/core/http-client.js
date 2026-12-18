const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

// Batas setTimeout Node (2^31-1): nilai lebih besar meluap jadi 1ms.
const MAX_TIMEOUT_MS = 2147483647;
// Tunggu rate-limit wajar maksimal: klaim lebih besar dari ini berarti jam
// mundur / nextAllowedTime basi, bukan antrean nyata.
const MAX_RATE_WAIT_MS = 30000;
// Pagar OOM: tolak body raksasa sebelum di-buffer. Payload wajar terbesar
// (geojson kabupaten) orde 1MB, jadi 256MB murni menjegal anomali.
const MAX_BODY_BYTES = 256 * 1024 * 1024;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function coerceFinite(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return NaN;
}

function toNonNegativeInt(value, fallback) {
  const num = coerceFinite(value);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : fallback;
}

function toTimeoutMs(value, fallback) {
  const num = coerceFinite(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(Math.floor(num), MAX_TIMEOUT_MS);
}

// Kredensial userinfo (https://user:pass@host) dulu ikut verbatim ke pesan
// error dan field err.url, lalu bocor ke console/file log. Samarkan.
function redactUrl(url) {
  try {
    const parsed = new URL(String(url));
    if (parsed.username || parsed.password) {
      parsed.username = "***";
      parsed.password = "";
      return parsed.toString();
    }
    return String(url);
  } catch {
    return String(url);
  }
}

// Skema non-http (file://, ftp://, javascript:) tidak valid untuk scraper:
// fetch asli melempar TypeError samar yang di-retry sia-sia, fetch kustom
// bisa malah membukanya (SSRF lokal). Tolak cepat sebelum antre semaphore.
function assertHttpScheme(url) {
  let protocol = "";
  try {
    protocol = new URL(String(url)).protocol;
  } catch (err) {
    throw new HttpClientError(`URL tidak valid: ${redactUrl(url)}`, {
      url: redactUrl(url),
      cause: err,
    });
  }
  if (protocol !== "http:" && protocol !== "https:") {
    throw new HttpClientError(
      `Skema URL tidak didukung (${protocol}), hanya http/https: ${redactUrl(url)}`,
      { url: redactUrl(url) }
    );
  }
}

// Pagar gzip-bomb / content-length bohong: baca stream per-chunk dan setop
// saat melewati batas, sebelum buffer raksasa teralokasi. Stream non-standar
// (mock {json} di test) mengembalikan null agar memakai jalur lama.
async function readBodyBounded(response, maxBytes) {
  const body = response?.body;
  if (!body || typeof body.getReader !== "function") return null;
  const reader = body.getReader();
  try {
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value?.byteLength ?? 0;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { limited: true };
      }
      if (value) chunks.push(value);
    }
    return { bytes: Buffer.concat(chunks) };
  } finally {
    reader.releaseLock?.();
  }
}

function parseRetryAfterMs(headerValue) {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const targetTime = Date.parse(headerValue);
  if (!Number.isNaN(targetTime)) {
    return Math.max(0, targetTime - Date.now());
  }
  return null;
}

class Semaphore {
  constructor(limit) {
    const safeLimit = Number.isFinite(limit) ? Math.floor(limit) : 1;
    this.limit = Math.max(1, safeLimit);
    this.active = 0;
    this.queue = [];
  }

  async acquire() {
    if (this.active < this.limit) {
      this.active += 1;
      return;
    }
    await new Promise((resolve) => this.queue.push(resolve));
    this.active += 1;
  }

  release() {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }
}

export class HttpClientError extends Error {
  constructor(message, { status = null, url = "", attempt = 0, cause = null } = {}) {
    super(message);
    this.name = "HttpClientError";
    this.status = status;
    this.url = url;
    this.attempt = attempt;
    if (cause) this.cause = cause;
  }
}

export class HttpClient {
  constructor(options = {}) {
    // Nilai liar (negatif/NaN/string sampah) disanitasi: maxRetries -1 dulu
    // membuat loop retry nihil lalu `throw null`.
    this.concurrency = toNonNegativeInt(options.concurrency, 4) || 4;
    this.baseMinDelayMs = toNonNegativeInt(options.minDelayMs, 180);
    this.minDelayMs = this.baseMinDelayMs;
    const adaptive = toNonNegativeInt(options.maxAdaptiveDelayMs, 1500);
    this.maxAdaptiveDelayMs = Math.max(this.baseMinDelayMs, adaptive);
    this.maxRetries = toNonNegativeInt(options.maxRetries, 4);
    this.timeoutMs = toTimeoutMs(options.timeoutMs, 20000);
    this.baseBackoffMs = toNonNegativeInt(options.baseBackoffMs, 600);
    this.userAgent =
      options.userAgent || "IkiApiBot/1.2 (+https://github.com/rizuku-v2/iki-api-id)";
    this.defaultHeaders = options.defaultHeaders || {};
    this.logger = options.logger || null;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;

    if (typeof this.fetchImpl !== "function") {
      throw new Error("fetch API tidak tersedia. Gunakan Node.js >= 20.");
    }

    this.semaphore = new Semaphore(this.concurrency);
    this.nextAllowedTime = 0;
    this.successStreak = 0;
    this.metrics = {
      requests: 0,
      retries: 0,
      failures: 0,
      throttled: 0,
    };
  }

  onThrottleHit() {
    this.metrics.throttled += 1;
    this.successStreak = 0;
    if (this.baseMinDelayMs === 0) return;
    const nextDelay = Math.min(
      this.maxAdaptiveDelayMs,
      Math.max(this.minDelayMs * 1.5, this.baseMinDelayMs + 100)
    );
    this.minDelayMs = Math.round(nextDelay);
  }

  onSuccessHit() {
    if (this.minDelayMs <= this.baseMinDelayMs) return;
    this.successStreak += 1;
    if (this.successStreak >= 15) {
      this.successStreak = 0;
      this.minDelayMs = Math.max(this.baseMinDelayMs, Math.round(this.minDelayMs * 0.8));
    }
  }

  async waitRateLimitSlot() {
    if (!(this.minDelayMs > 0)) return;
    const now = Date.now();
    let waitMs = this.nextAllowedTime - now;
    if (waitMs < 0 || Number.isNaN(waitMs)) {
      waitMs = 0;
    } else if (waitMs > MAX_RATE_WAIT_MS) {
      // Jam sistem mundur (NTP/step): nextAllowedTime jauh di masa depan.
      // Tidur berjam-jam lebih buruk daripada melonggarkan rate sesaat.
      this.nextAllowedTime = now;
      waitMs = 0;
    }
    this.nextAllowedTime = Math.max(now, this.nextAllowedTime) + this.minDelayMs;
    if (waitMs > 0) {
      await sleep(waitMs);
    }
  }

  computeBackoffMs(attempt, retryAfterMs) {
    if (retryAfterMs !== null) {
      return Math.min(retryAfterMs, 60000);
    }
    const exp = this.baseBackoffMs * Math.pow(2, attempt);
    const jitter = Math.floor(Math.random() * Math.min(400, exp * 0.25));
    return Math.min(exp + jitter, 30000);
  }

  async request(url, options = {}) {
    assertHttpScheme(url);
    const safeUrl = redactUrl(url);
    const responseType = options.responseType || "json";
    const maxRetries = toNonNegativeInt(options.maxRetries ?? this.maxRetries, this.maxRetries);
    const timeoutMs = toTimeoutMs(options.timeoutMs ?? this.timeoutMs, this.timeoutMs);
    const headers = {
      "User-Agent": this.userAgent,
      Accept: responseType === "json" ? "application/json, text/plain, */*" : "*/*",
      ...this.defaultHeaders,
      ...(options.headers || {}),
    };

    const fetchFn = this.fetchImpl;
    await this.semaphore.acquire();
    try {
      let lastError = null;

      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        await this.waitRateLimitSlot();
        this.metrics.requests += 1;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let retryAfterMs = null;

        try {
          const response = await fetchFn(url, {
            method: options.method || "GET",
            headers,
            body: options.body,
            signal: controller.signal,
          });

          if (response.ok) {
            this.onSuccessHit();
            const declaredLen = Number(response.headers?.get?.("content-length"));
            if (Number.isFinite(declaredLen) && declaredLen > MAX_BODY_BYTES) {
              await response.body?.cancel?.().catch(() => {});
              throw new HttpClientError(
                `Body ${declaredLen} byte melebihi batas ${MAX_BODY_BYTES} pada ${safeUrl}`,
                { status: response.status, url: safeUrl, attempt }
              );
            }
            if (responseType !== "raw") {
              const bounded = await readBodyBounded(response, MAX_BODY_BYTES);
              if (bounded) {
                if (bounded.limited) {
                  throw new HttpClientError(
                    `Body melebihi batas ${MAX_BODY_BYTES} byte pada ${safeUrl}`,
                    { status: response.status, url: safeUrl, attempt }
                  );
                }
                if (responseType === "buffer") return bounded.bytes;
                const boundedText = bounded.bytes.toString("utf8");
                if (responseType === "text") return boundedText;
                return JSON.parse(boundedText);
              }
            }
            if (responseType === "text") return await response.text();
            if (responseType === "buffer") return Buffer.from(await response.arrayBuffer());
            if (responseType === "raw") return response;
            return await response.json();
          }

          retryAfterMs = parseRetryAfterMs(response.headers?.get?.("retry-after"));
          await response.body?.cancel?.().catch(() => {});

          if (response.status === 429 || response.status === 503) {
            this.onThrottleHit();
          }

          lastError = new HttpClientError(`HTTP ${response.status} pada ${safeUrl}`, {
            status: response.status,
            url: safeUrl,
            attempt,
          });

          if (!RETRYABLE_STATUS.has(response.status)) {
            this.metrics.failures += 1;
            throw lastError;
          }
        } catch (err) {
          if (err instanceof HttpClientError && !RETRYABLE_STATUS.has(err.status)) {
            throw err;
          }
          const isAbort = err && err.name === "AbortError";
          const isJsonSyntax = err instanceof SyntaxError;
          lastError =
            err instanceof HttpClientError
              ? err
              : new HttpClientError(
                  isAbort
                    ? `Timeout (${timeoutMs}ms) pada ${safeUrl}`
                    : isJsonSyntax
                      ? `Invalid JSON pada ${safeUrl}: ${err.message}`
                      : `Network error pada ${safeUrl}: ${err.message}`,
                  { url: safeUrl, attempt, cause: err }
                );
        } finally {
          clearTimeout(timer);
        }

        if (attempt >= maxRetries) {
          this.metrics.failures += 1;
          throw lastError;
        }

        this.metrics.retries += 1;
        const waitMs = this.computeBackoffMs(attempt, retryAfterMs);
        this.logger?.warn(`Retry #${attempt + 1} (${lastError.message}) tunggu ${waitMs}ms`);
        await sleep(waitMs);
      }

      throw lastError;
    } finally {
      this.semaphore.release();
    }
  }

  getJson(url, options = {}) {
    return this.request(url, { ...options, responseType: "json" });
  }

  getText(url, options = {}) {
    return this.request(url, { ...options, responseType: "text" });
  }

  getMetrics() {
    return {
      ...this.metrics,
      currentMinDelayMs: this.minDelayMs,
    };
  }
}
