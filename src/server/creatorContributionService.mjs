// @ts-check

import { createHash } from "node:crypto";
import {
  CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES,
  CREATOR_IMAGE_MEDIA_TYPES,
  applyCreatorContributionDecision,
  createCreatorContributionState,
  decideCreatorContribution,
  isCreatorContributionId,
  validateCreatorContributionCreate,
  validateCreatorContributionSubmit,
} from "../game/creatorContribution.mjs";
import { cloneJson, deepFreeze } from "../engine/contracts.mjs";
import { createMemoryCreatorContributionStore } from "./creatorContributionStore.mjs";
import { createMemoryCreatorContributionQueue } from "./creatorContributionQueue.mjs";
import { createDeterministicCreatorMockPlanner } from "./creatorMockPlanner.mjs";
import { createUlid } from "./ulid.mjs";

const IMAGE_SIGNATURES = Object.freeze({
  "image/jpeg": Buffer.from([0xff, 0xd8, 0xff]),
  "image/png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/webp": Buffer.from("RIFF", "ascii"),
});

function resultError(httpStatus, code, message) {
  return deepFreeze({ ok: false, httpStatus, error: { code, message } });
}

function publicState(state) {
  return deepFreeze(cloneJson(state, "creator contribution response"));
}

function hasPrefix(bytes, prefix) {
  return (
    bytes.length >= prefix.length &&
    prefix.every((byte, index) => bytes[index] === byte)
  );
}

function magicMatches(mediaType, bytes) {
  if (!hasPrefix(bytes, IMAGE_SIGNATURES[mediaType])) return false;
  if (mediaType === "image/webp") {
    return (
      bytes.length >= 12 && bytes.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return true;
}

/** Validates a quarantined image boundary without decoding or publishing it. */
export function inspectCreatorSourceImage(mediaType, sourceBytes) {
  if (!CREATOR_IMAGE_MEDIA_TYPES.includes(mediaType)) {
    return resultError(
      415,
      "unsupported_creator_image_type",
      "Use a JPEG, PNG, or WebP source image.",
    );
  }
  if (!Buffer.isBuffer(sourceBytes)) {
    return resultError(
      400,
      "invalid_creator_image",
      "Source image bytes are required.",
    );
  }
  if (
    sourceBytes.length === 0 ||
    sourceBytes.length > CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES
  ) {
    return resultError(
      sourceBytes.length > CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES ? 413 : 400,
      sourceBytes.length > CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES
        ? "creator_image_too_large"
        : "invalid_creator_image",
      sourceBytes.length > CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES
        ? "Source image must be no larger than 8 MiB."
        : "Source image bytes are required.",
    );
  }
  if (!magicMatches(mediaType, sourceBytes)) {
    return resultError(
      400,
      "creator_image_signature_mismatch",
      "Source image bytes do not match the declared media type.",
    );
  }
  return deepFreeze({
    ok: true,
    metadata: {
      mediaType,
      bytes: sourceBytes.length,
      sha256: createHash("sha256").update(sourceBytes).digest("hex"),
    },
  });
}

function currentTimestamp(clock) {
  const value = clock();
  return value instanceof Date ? value.toISOString() : value;
}

export function createCreatorContributionService({
  store = createMemoryCreatorContributionStore(),
  queue = createMemoryCreatorContributionQueue(),
  planner = createDeterministicCreatorMockPlanner(),
  clock = () => new Date().toISOString(),
  contributionIdFactory = createUlid,
  candidateIdFactory = createUlid,
} = {}) {
  async function processContribution(sessionId, contributionId) {
    let state = store.get(sessionId, contributionId);
    if (!state || state.status !== "queued") return;
    try {
      const startDecision = decideCreatorContribution(state, {
        type: "start-generation",
        recordedAt: currentTimestamp(clock),
      });
      if (!startDecision.ok) return;
      state = applyCreatorContributionDecision(state, startDecision);
      store.set(sessionId, contributionId, state);

      const sourceImage = store.getSource(sessionId, contributionId);
      if (!sourceImage) throw new Error("Quarantined source image is missing.");
      // Core API planning receives only validated public metadata and the
      // source digest. Raw media stays inside quarantine; model inference is a
      // separately reviewed world-builder concern.
      const candidate = await planner.plan({
        candidateId: candidateIdFactory(),
        contribution: publicState(state),
      });
      const completeDecision = decideCreatorContribution(state, {
        type: "complete-generation",
        candidate,
        recordedAt: currentTimestamp(clock),
      });
      if (!completeDecision.ok) {
        throw new Error("Generator returned invalid candidate metadata.");
      }
      state = applyCreatorContributionDecision(state, completeDecision);
      store.set(sessionId, contributionId, state);
    } catch {
      const latest = store.get(sessionId, contributionId);
      if (!latest || !["queued", "generating"].includes(latest.status)) return;
      const failureDecision = decideCreatorContribution(latest, {
        type: "fail-generation",
        code: "generation_adapter_failed",
        recordedAt: currentTimestamp(clock),
      });
      if (failureDecision.ok) {
        store.set(
          sessionId,
          contributionId,
          applyCreatorContributionDecision(latest, failureDecision),
        );
      }
    }
  }

  return Object.freeze({
    create(sessionId, input) {
      const validated = validateCreatorContributionCreate(input);
      if (!validated.ok) {
        return resultError(400, validated.error.code, validated.error.message);
      }
      const stateResult = createCreatorContributionState({
        contributionId: contributionIdFactory(),
        request: validated.value,
        recordedAt: currentTimestamp(clock),
      });
      if (!stateResult.ok) {
        throw new TypeError(stateResult.error.message);
      }
      const stored = store.create(
        sessionId,
        stateResult.state.contributionId,
        stateResult.state,
      );
      if (!stored.ok) {
        return resultError(
          stored.code === "contribution_quota_exceeded" ? 429 : 409,
          stored.code,
          stored.code === "contribution_quota_exceeded"
            ? "Creator contribution quota reached for this session."
            : "Contribution identifier conflicts with an existing record.",
        );
      }
      return deepFreeze({
        ok: true,
        contribution: publicState(stateResult.state),
      });
    },

    attachSourceImage(sessionId, contributionId, mediaType, sourceBytes) {
      if (!isCreatorContributionId(contributionId)) {
        return resultError(
          404,
          "creator_contribution_not_found",
          "Creator contribution not found.",
        );
      }
      const state = store.get(sessionId, contributionId);
      if (!state) {
        return resultError(
          404,
          "creator_contribution_not_found",
          "Creator contribution not found.",
        );
      }
      const inspected = inspectCreatorSourceImage(mediaType, sourceBytes);
      if (!inspected.ok) return inspected;
      const decision = decideCreatorContribution(state, {
        type: "source-image-attached",
        sourceImage: inspected.metadata,
        recordedAt: currentTimestamp(clock),
      });
      if (!decision.ok) {
        return resultError(409, decision.error.code, decision.error.message);
      }
      const next = applyCreatorContributionDecision(state, decision);
      const stored = store.putSource(
        sessionId,
        contributionId,
        sourceBytes,
        next,
      );
      if (!stored.ok) {
        return resultError(
          stored.code === "quarantine_quota_exceeded" ? 429 : 404,
          stored.code,
          stored.code === "quarantine_quota_exceeded"
            ? "Quarantined image quota reached for this session."
            : "Creator contribution not found.",
        );
      }
      return deepFreeze({ ok: true, contribution: publicState(next) });
    },

    submit(sessionId, contributionId, input) {
      const validated = validateCreatorContributionSubmit(input);
      if (!validated.ok) {
        return resultError(400, validated.error.code, validated.error.message);
      }
      if (!isCreatorContributionId(contributionId)) {
        return resultError(
          404,
          "creator_contribution_not_found",
          "Creator contribution not found.",
        );
      }
      const state = store.get(sessionId, contributionId);
      if (!state) {
        return resultError(
          404,
          "creator_contribution_not_found",
          "Creator contribution not found.",
        );
      }
      const decision = decideCreatorContribution(state, {
        type: "submit",
        recordedAt: currentTimestamp(clock),
      });
      if (!decision.ok) {
        return resultError(409, decision.error.code, decision.error.message);
      }
      if (decision.events.length === 0) {
        return deepFreeze({ ok: true, contribution: publicState(state) });
      }
      const queuedState = applyCreatorContributionDecision(state, decision);
      store.set(sessionId, contributionId, queuedState);
      try {
        queue.enqueue(() => processContribution(sessionId, contributionId));
      } catch {
        const failureDecision = decideCreatorContribution(queuedState, {
          type: "fail-generation",
          code: "queue_unavailable",
          recordedAt: currentTimestamp(clock),
        });
        if (failureDecision.ok) {
          store.set(
            sessionId,
            contributionId,
            applyCreatorContributionDecision(queuedState, failureDecision),
          );
        }
        return resultError(
          503,
          "creator_queue_unavailable",
          "Creator generation queue is temporarily unavailable.",
        );
      }
      return deepFreeze({
        ok: true,
        contribution: publicState(queuedState),
      });
    },

    get(sessionId, contributionId) {
      if (!isCreatorContributionId(contributionId)) {
        return resultError(
          404,
          "creator_contribution_not_found",
          "Creator contribution not found.",
        );
      }
      const state = store.get(sessionId, contributionId);
      if (!state) {
        return resultError(
          404,
          "creator_contribution_not_found",
          "Creator contribution not found.",
        );
      }
      return deepFreeze({ ok: true, contribution: publicState(state) });
    },

    delete(sessionId, contributionId) {
      if (
        !isCreatorContributionId(contributionId) ||
        !store.delete(sessionId, contributionId)
      ) {
        return resultError(
          404,
          "creator_contribution_not_found",
          "Creator contribution not found.",
        );
      }
      return deepFreeze({ ok: true });
    },
  });
}
