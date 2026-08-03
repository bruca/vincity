// @ts-check

import { cloneJson } from "../engine/contracts.mjs";

const DEFAULT_MAX_RECORDS_PER_SESSION = 20;
const DEFAULT_MAX_BYTES_PER_SESSION = 32 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 128 * 1024 * 1024;

function keyFor(sessionId, contributionId) {
  return `${sessionId}\u0000${contributionId}`;
}

function copyState(state) {
  return cloneJson(state, "creator contribution state");
}

/**
 * Development-only quarantine adapter. Raw bytes never leave this port through
 * a public read API and are copied on both write and read.
 */
export function createMemoryCreatorContributionStore({
  maxRecordsPerSession = DEFAULT_MAX_RECORDS_PER_SESSION,
  maxBytesPerSession = DEFAULT_MAX_BYTES_PER_SESSION,
  maxTotalBytes = DEFAULT_MAX_TOTAL_BYTES,
} = {}) {
  const records = new Map();

  function recordsForSession(sessionId) {
    let count = 0;
    for (const record of records.values()) {
      if (record.sessionId === sessionId) count += 1;
    }
    return count;
  }

  function bytesForSession(sessionId) {
    let bytes = 0;
    for (const record of records.values()) {
      if (record.sessionId === sessionId) bytes += record.sourceBytes.length;
    }
    return bytes;
  }

  function totalBytes() {
    let bytes = 0;
    for (const record of records.values()) bytes += record.sourceBytes.length;
    return bytes;
  }

  return Object.freeze({
    create(sessionId, contributionId, state) {
      const key = keyFor(sessionId, contributionId);
      if (
        records.has(key) ||
        [...records.values()].some(
          (record) => record.contributionId === contributionId,
        )
      ) {
        return Object.freeze({ ok: false, code: "contribution_id_conflict" });
      }
      if (recordsForSession(sessionId) >= maxRecordsPerSession) {
        return Object.freeze({
          ok: false,
          code: "contribution_quota_exceeded",
        });
      }
      records.set(key, {
        sessionId,
        contributionId,
        state: copyState(state),
        sourceBytes: Buffer.alloc(0),
      });
      return Object.freeze({ ok: true });
    },

    get(sessionId, contributionId) {
      const record = records.get(keyFor(sessionId, contributionId));
      return record ? copyState(record.state) : undefined;
    },

    set(sessionId, contributionId, state) {
      const record = records.get(keyFor(sessionId, contributionId));
      if (!record) return false;
      record.state = copyState(state);
      return true;
    },

    putSource(sessionId, contributionId, sourceBytes, state) {
      const record = records.get(keyFor(sessionId, contributionId));
      if (!record) {
        return Object.freeze({ ok: false, code: "contribution_not_found" });
      }
      const bytes = Buffer.from(sourceBytes);
      const replacingBytes = record.sourceBytes.length;
      if (
        bytesForSession(sessionId) - replacingBytes + bytes.length >
          maxBytesPerSession ||
        totalBytes() - replacingBytes + bytes.length > maxTotalBytes
      ) {
        return Object.freeze({ ok: false, code: "quarantine_quota_exceeded" });
      }
      record.sourceBytes = bytes;
      record.state = copyState(state);
      return Object.freeze({ ok: true });
    },

    getSource(sessionId, contributionId) {
      const record = records.get(keyFor(sessionId, contributionId));
      if (!record || record.sourceBytes.length === 0) return undefined;
      return Buffer.from(record.sourceBytes);
    },

    delete(sessionId, contributionId) {
      const key = keyFor(sessionId, contributionId);
      const record = records.get(key);
      if (!record) return false;
      record.sourceBytes.fill(0);
      records.delete(key);
      return true;
    },
  });
}
