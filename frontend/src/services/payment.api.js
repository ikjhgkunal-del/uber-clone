import { api } from "./api";
const request = (path, method = "GET", body, headers) =>
  api("/payments" + path, {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
    ...(headers ? { headers } : {}),
  });
export const getPaymentPreferences = () => request("/preferences");
export const savePaymentPreferences = (body) =>
  request("/preferences", "PUT", body);
export const getPaymentHistory = (cursor) =>
  request("/history" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
export const getRidePayment = (rideId) => request("/rides/" + rideId);
export const getPayment = (id) => request("/" + id);
export const retryPayment = (id, version, key) =>
  request("/" + id + "/retry", "POST", { version }, { "Idempotency-Key": key });
export const getReceipt = (id) => request("/" + id + "/receipt");
