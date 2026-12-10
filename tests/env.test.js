import test from "node:test";
import assert from "node:assert/strict";
import { parseDotEnv } from "../src/config/env.js";

test("parseDotEnv mendukung UTF-8 BOM, CRLF, export prefix, dan tanda kutip", () => {
  const sample = "\uFEFF# komentar\r\nexport IKI_CONCURRENCY=5\r\nIKI_USER_AGENT=\"IkiApi/1.0\"\r\nEMPTY_KEY='ok'\r\n";
  const parsed = parseDotEnv(sample);
  assert.equal(parsed.IKI_CONCURRENCY, "5");
  assert.equal(parsed.IKI_USER_AGENT, "IkiApi/1.0");
  assert.equal(parsed.EMPTY_KEY, "ok");
});
