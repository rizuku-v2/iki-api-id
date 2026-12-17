import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { CheckpointManager } from "../src/core/checkpoint.js";
import { writeJsonAtomic } from "../src/core/fs-utils.js";

test("CheckpointManager menormalisasi checkpoint parsial tanpa crash", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-cp-partial-"));
  try {
    await writeJsonAtomic(path.join(tmpDir, "parsial.checkpoint.json"), {});
    const manager = new CheckpointManager(tmpDir);
    const loaded = await manager.load("parsial");
    assert.deepEqual(loaded.completedKeys, []);
    assert.deepEqual(loaded.failedKeys, {});
    assert.equal(loaded.stats.processed, 0);
    await manager.markKeyDone("parsial", "010100");
    await manager.markKeyFailed("parsial", "010200", "boom");
    const after = await manager.load("parsial");
    assert.deepEqual(after.completedKeys, ["010100"]);
    assert.equal(after.failedKeys["010200"].attempts, 1);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("CheckpointManager mendukung save, resume, fail tracking, dan reset", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-cp-"));
  try {
    const manager = new CheckpointManager(tmpDir);

    await manager.markStarted("schools-jabar", { province: "32" });
    await manager.markKeyDone("schools-jabar", "327601");
    await manager.markKeyFailed("schools-jabar", "327602", "HTTP 503");

    let state = await manager.load("schools-jabar");
    assert.equal(state.status, "running");
    assert.deepEqual(state.completedKeys, ["327601"]);
    assert.equal(state.failedKeys["327602"].attempts, 1);

    await manager.markKeyDone("schools-jabar", "327602");
    state = await manager.markCompleted("schools-jabar");
    assert.equal(state.status, "completed");
    assert.equal(state.stats.succeeded, 2);
    assert.equal(state.stats.failed, 0);

    const list = await manager.listJobs();
    assert.equal(list.length, 1);

    await manager.reset("schools-jabar");
    const afterReset = await manager.listJobs();
    assert.equal(afterReset.length, 0);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("CheckpointManager aman dari race condition saat update paralel", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "iki-api-cp-race-"));
  try {
    const manager = new CheckpointManager(tmpDir);
    const keys = Array.from({ length: 12 }, (_, idx) => `3276${String(idx + 1).padStart(2, "0")}`);

    await Promise.all(keys.map((k) => manager.markKeyDone("parallel-job", k)));

    const state = await manager.load("parallel-job");
    assert.equal(state.completedKeys.length, 12);
    assert.equal(state.stats.succeeded, 12);
    assert.equal(state.stats.processed, 12);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
