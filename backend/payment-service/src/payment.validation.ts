export const idParams = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: { type: "string", format: "uuid" } },
};
export const rideParams = {
  type: "object",
  additionalProperties: false,
  required: ["rideId"],
  properties: { rideId: { type: "string", format: "uuid" } },
};
export const preferencesBody = {
  type: "object",
  additionalProperties: false,
  required: ["method", "scenario", "version"],
  properties: {
    method: { enum: ["demo_card", "demo_upi"] },
    scenario: { enum: ["success", "decline"] },
    version: { type: "integer", minimum: 1 },
  },
};
export const retryBody = {
  type: "object",
  additionalProperties: false,
  required: ["version"],
  properties: { version: { type: "integer", minimum: 1 } },
};
export const retryHeaders = {
  type: "object",
  required: ["idempotency-key"],
  properties: { "idempotency-key": { type: "string", format: "uuid" } },
};
export const eventBody = {
  type: "object",
  additionalProperties: false,
  required: ["eventId", "rideId", "type"],
  properties: {
    eventId: { type: "string", format: "uuid" },
    rideId: { type: "string", format: "uuid" },
    type: { const: "ride.completed" },
  },
};
export const historyQuery = {
  type: "object",
  additionalProperties: false,
  properties: { cursor: { type: "string", format: "uuid" } },
};
