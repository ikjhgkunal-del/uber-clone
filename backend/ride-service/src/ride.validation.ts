const point = {
  type: "object",
  additionalProperties: false,
  required: ["label", "latitude", "longitude"],
  properties: {
    label: { type: "string", minLength: 3, maxLength: 300, pattern: "\\S" },
    latitude: { type: "number", minimum: -90, maximum: 90 },
    longitude: { type: "number", minimum: -180, maximum: 180 },
  },
};
export const quoteBody = {
  type: "object",
  additionalProperties: false,
  required: ["pickup", "destination", "passengers"],
  properties: {
    pickup: point,
    destination: point,
    passengers: { type: "integer", minimum: 1, maximum: 6 },
    rideType: { type: "string", enum: ["car", "sedan", "xl", "auto", "bike"] },
  },
};
export const bookingBody = {
  type: "object",
  additionalProperties: false,
  required: ["quoteId"],
  properties: { quoteId: { type: "string", format: "uuid" } },
};
export const bookingHeaders = {
  type: "object",
  required: ["idempotency-key"],
  properties: { "idempotency-key": { type: "string", format: "uuid" } },
};
export const idParams = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: { type: "string", format: "uuid" } },
};
export const versionBody = {
  type: "object",
  additionalProperties: false,
  required: ["version"],
  properties: { version: { type: "integer", minimum: 1 } },
};
export const cancelBody = {
  ...versionBody,
  required: ["version", "reason"],
  properties: {
    ...versionBody.properties,
    reason: { type: "string", minLength: 3, maxLength: 200, pattern: "\\S" },
  },
};
export const historyQuery = {
  type: "object",
  additionalProperties: false,
  properties: { cursor: { type: "string", format: "uuid" } },
};
