import test from "node:test";
import assert from "node:assert/strict";
import { HttpClient, HttpClientError } from "../src/core/http-client.js";

test("HttpClient melakukan retry otomatis pada status 503 dan membatalkan body", async () => {
  let calls = 0;
  let canceledCount = 0;
  const mockFetch = async () => {
    calls += 1;
    if (calls < 3) {
      return {
        ok: false,
        status: 503,
        headers: new Headers(),
        body: {
          cancel: async () => {
            canceledCount += 1;
          },
        },
      };
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ ok: true, attempt: calls }),
    };
  };

  const client = new HttpClient({
    concurrency: 2,
    minDelayMs: 5,
    maxRetries: 3,
    baseBackoffMs: 10,
    fetchImpl: mockFetch,
  });

  const data = await client.getJson("https://example.local/api");
  assert.equal(data.ok, true);
  assert.equal(calls, 3);
  assert.equal(canceledCount, 2);
  assert.equal(client.getMetrics().retries, 2);
  assert.equal(client.getMetrics().failures, 0);
});

test("HttpClient menghitung failures tepat 1x saat retry habis", async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    return {
      ok: false,
      status: 503,
      headers: new Headers(),
      body: { cancel: async () => {} },
    };
  };

  const client = new HttpClient({
    minDelayMs: 0,
    maxRetries: 2,
    baseBackoffMs: 5,
    fetchImpl: mockFetch,
  });

  await assert.rejects(
    () => client.getJson("https://example.local/down"),
    (err) => err instanceof HttpClientError && err.status === 503
  );
  assert.equal(calls, 3);
  assert.equal(client.getMetrics().retries, 2);
  assert.equal(client.getMetrics().failures, 1);
});

test("HttpClient tidak me-retry error 404 non-retryable", async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    return {
      ok: false,
      status: 404,
      headers: new Headers(),
      body: { cancel: async () => {} },
    };
  };

  const client = new HttpClient({
    minDelayMs: 0,
    maxRetries: 3,
    baseBackoffMs: 5,
    fetchImpl: mockFetch,
  });

  await assert.rejects(
    () => client.getJson("https://example.local/missing"),
    (err) => err instanceof HttpClientError && err.status === 404
  );
  assert.equal(calls, 1);
  assert.equal(client.getMetrics().failures, 1);
});

test("HttpClient membatasi concurrency sesuai konfigurasi", async () => {
  let active = 0;
  let peak = 0;

  const mockFetch = async () => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 25));
    active -= 1;
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ ok: true }),
    };
  };

  const client = new HttpClient({
    concurrency: 2,
    minDelayMs: 0,
    fetchImpl: mockFetch,
  });

  await Promise.all([
    client.getJson("https://example.local/1"),
    client.getJson("https://example.local/2"),
    client.getJson("https://example.local/3"),
    client.getJson("https://example.local/4"),
  ]);

  assert.equal(peak, 2);
});
