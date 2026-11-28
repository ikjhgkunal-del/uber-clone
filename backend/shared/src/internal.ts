import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyRequest, FastifyReply } from "fastify";
import { ServiceError } from "./errors.js";
export async function requireInternal(
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const expected = process.env.INTERNAL_SERVICE_TOKEN;
  const actual = request.headers["x-service-token"];
  if (
    !expected ||
    expected.length < 32 ||
    typeof actual !== "string" ||
    !timingSafeEqual(
      createHash("sha256").update(actual).digest(),
      createHash("sha256").update(expected).digest(),
    )
  )
    return reply
      .code(401)
      .send({ message: "Service authentication required." });
}
export async function internalRequest(
  base: string,
  path: string,
  method = "GET",
  body?: unknown,
) {
  const secret = process.env.INTERNAL_SERVICE_TOKEN;
  if (!secret || secret.length < 32)
    throw new ServiceError(
      "Internal service authentication is not configured.",
      503,
    );
  let response: Response;
  try {
    response = await fetch(base.replace(/\/$/, "") + path, {
      method,
      headers: {
        "x-service-token": secret,
        "x-requested-with": "uber-clone",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    throw new ServiceError(
      "A required service is temporarily unavailable. Try again.",
      503,
    );
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ServiceError(
      response.status >= 500
        ? "A required service is temporarily unavailable. Try again."
        : (result.message ?? "The service request could not be completed."),
      response.status >= 500 ? 503 : response.status,
    );
  return result;
}
