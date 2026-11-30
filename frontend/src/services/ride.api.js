import { api } from "./api";
const request = (path, method = "GET", body, headers) =>
  api("/rides" + path, {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
    ...(headers ? { headers } : {}),
  });
export const createQuote = (body) => request("/quotes", "POST", body);
export const bookRide = (quoteId, key) =>
  request("/", "POST", { quoteId }, { "Idempotency-Key": key });
export const getActiveRide = () => request("/active");
export const getRide = (id) => request("/" + id);
export const getRideHistory = (cursor) =>
  request("/history" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
export const getRideOffers = () => request("/offers");
export const acceptRide = (id) => request("/" + id + "/accept", "POST");
export const declineOffer = (id) =>
  request("/offers/" + id + "/decline", "POST");
export const rideAction = (id, action, version, reason) =>
  request("/" + id + "/" + action, "POST", {
    version,
    ...(reason ? { reason } : {}),
  });

export const createQuoteOptions = body => request("/quote-options", "POST", body);
