import { api } from "./api";
export const getNotifications = ({ cursor, unread = false } = {}) =>
  api(
    "/notifications/?" +
      new URLSearchParams({
        unread: String(unread),
        ...(cursor ? { cursor } : {}),
      }),
  );
export const readNotification = (id) =>
  api("/notifications/" + id + "/read", { method: "POST" });
export const readAllNotifications = (before) =>
  api("/notifications/read-all", {
    method: "POST",
    body: JSON.stringify({ before }),
  });
export const getNotificationPreferences = () =>
  api("/notifications/preferences");
export const setNotificationPreferences = (emailEnabled) =>
  api("/notifications/preferences", {
    method: "PUT",
    body: JSON.stringify({ emailEnabled }),
  });
export const notifyInboxChanged = () =>
  window.dispatchEvent(new Event("notifications-changed"));
