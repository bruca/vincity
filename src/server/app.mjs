import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import {
  CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES,
  CREATOR_IMAGE_MEDIA_TYPES,
} from "../game/creatorContribution.mjs";
import { createSoloState, validateSoloState } from "../game/soloRealm.mjs";
import { NHA_TRANG_CORE_RELEASE } from "../world/releases/nhaTrangCore.mjs";
import { createCreatorContributionService } from "./creatorContributionService.mjs";
import { createMemoryStateStore } from "./stateStore.mjs";

const SESSION_COOKIE = "vincity_session";
const SESSION_PATTERN = /^[0-9a-f-]{36}$/i;

function parseCookies(header = "") {
  const cookies = {};
  for (const rawPart of header.split(";")) {
    const part = rawPart.trim();
    const separator = part.indexOf("=");
    if (separator <= 0) continue;
    const key = part.slice(0, separator);
    try {
      cookies[key] = decodeURIComponent(part.slice(separator + 1));
    } catch {
      continue;
    }
  }
  return cookies;
}

function sendError(response, status, code, message) {
  response.status(status).json({ error: { code, message } });
}

function defaultStaticRoot() {
  const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
  const built = path.join(projectRoot, "public");
  const intermediate = path.join(projectRoot, ".build", "client");
  return fs.existsSync(path.join(built, "index.html")) ? built : intermediate;
}

export function createApp({
  store = createMemoryStateStore(),
  creatorContributionService = createCreatorContributionService(),
  sessionIdFactory = randomUUID,
  staticRoot = defaultStaticRoot(),
  production = process.env.NODE_ENV === "production",
} = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb", strict: true }));
  const creatorImageBody = express.raw({
    type: CREATOR_IMAGE_MEDIA_TYPES,
    limit: CREATOR_CONTRIBUTION_MAX_IMAGE_BYTES,
  });

  function sessionFor(request, response) {
    const candidate = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    if (candidate && SESSION_PATTERN.test(candidate)) return candidate;
    const sessionId = sessionIdFactory();
    if (!SESSION_PATTERN.test(sessionId)) {
      throw new Error("sessionIdFactory returned an invalid session id");
    }
    response.cookie(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      sameSite: "lax",
      secure: production,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    return sessionId;
  }

  app.get("/api/health", (_request, response) => {
    response.json({ ok: true, service: "vincity-core-api", version: "0.1.0" });
  });

  app.get("/api/v1/world-releases/:releaseId/manifest", (request, response) => {
    if (request.params.releaseId !== NHA_TRANG_CORE_RELEASE.id) {
      sendError(
        response,
        404,
        "world_release_not_found",
        "World release not found.",
      );
      return;
    }
    response.json({ release: NHA_TRANG_CORE_RELEASE });
  });

  app.get("/api/v1/player-state", (request, response) => {
    const sessionId = sessionFor(request, response);
    let state = store.get(sessionId);
    if (state === undefined) {
      state = createSoloState();
      store.set(sessionId, state);
    }
    response.json({ state });
  });

  app.put("/api/v1/player-state", (request, response) => {
    if (!request.is("application/json")) {
      sendError(
        response,
        415,
        "unsupported_media_type",
        "Use application/json.",
      );
      return;
    }
    if (
      !request.body ||
      Object.keys(request.body).length !== 1 ||
      !validateSoloState(request.body.state)
    ) {
      sendError(
        response,
        400,
        "invalid_player_state",
        "Player state is invalid.",
      );
      return;
    }
    const sessionId = sessionFor(request, response);
    store.set(sessionId, request.body.state);
    response.json({ state: store.get(sessionId) });
  });

  function sendCreatorResult(response, result, successStatus) {
    response.set("Cache-Control", "private, no-store");
    if (!result.ok) {
      sendError(
        response,
        result.httpStatus,
        result.error.code,
        result.error.message,
      );
      return;
    }
    response.status(successStatus).json({ contribution: result.contribution });
  }

  app.post("/api/v1/creator-contributions", (request, response) => {
    if (!request.is("application/json")) {
      sendError(
        response,
        415,
        "unsupported_media_type",
        "Use application/json.",
      );
      return;
    }
    const sessionId = sessionFor(request, response);
    sendCreatorResult(
      response,
      creatorContributionService.create(sessionId, request.body),
      201,
    );
  });

  app.put(
    "/api/v1/creator-contributions/:contributionId/source-image",
    creatorImageBody,
    (request, response) => {
      const mediaType = request
        .get("content-type")
        ?.split(";", 1)[0]
        .trim()
        .toLowerCase();
      if (!mediaType || !CREATOR_IMAGE_MEDIA_TYPES.includes(mediaType)) {
        sendError(
          response,
          415,
          "unsupported_creator_image_type",
          "Use a JPEG, PNG, or WebP source image.",
        );
        return;
      }
      const sessionId = sessionFor(request, response);
      sendCreatorResult(
        response,
        creatorContributionService.attachSourceImage(
          sessionId,
          request.params.contributionId,
          mediaType,
          request.body,
        ),
        200,
      );
    },
  );

  app.post(
    "/api/v1/creator-contributions/:contributionId/submit",
    (request, response) => {
      if (!request.is("application/json")) {
        sendError(
          response,
          415,
          "unsupported_media_type",
          "Use application/json.",
        );
        return;
      }
      const sessionId = sessionFor(request, response);
      sendCreatorResult(
        response,
        creatorContributionService.submit(
          sessionId,
          request.params.contributionId,
          request.body,
        ),
        202,
      );
    },
  );

  app.get(
    "/api/v1/creator-contributions/:contributionId",
    (request, response) => {
      const sessionId = sessionFor(request, response);
      sendCreatorResult(
        response,
        creatorContributionService.get(
          sessionId,
          request.params.contributionId,
        ),
        200,
      );
    },
  );

  app.delete(
    "/api/v1/creator-contributions/:contributionId",
    (request, response) => {
      const sessionId = sessionFor(request, response);
      const result = creatorContributionService.delete(
        sessionId,
        request.params.contributionId,
      );
      response.set("Cache-Control", "private, no-store");
      if (!result.ok) {
        sendError(
          response,
          result.httpStatus,
          result.error.code,
          result.error.message,
        );
        return;
      }
      response.status(204).end();
    },
  );

  app.use("/api", (_request, response) => {
    sendError(response, 404, "api_not_found", "API route not found.");
  });

  if (fs.existsSync(staticRoot)) app.use(express.static(staticRoot));
  app.use((request, response, next) => {
    const indexPath = path.join(staticRoot, "index.html");
    if (request.method === "GET" && fs.existsSync(indexPath)) {
      response.sendFile(indexPath);
      return;
    }
    next();
  });

  app.use((error, _request, response, _next) => {
    if (error?.type === "entity.parse.failed") {
      sendError(
        response,
        400,
        "malformed_json",
        "Request body is not valid JSON.",
      );
      return;
    }
    if (error?.type === "entity.too.large") {
      sendError(
        response,
        413,
        "payload_too_large",
        "Request body is too large.",
      );
      return;
    }
    sendError(response, 500, "internal_error", "An internal error occurred.");
  });

  return app;
}
