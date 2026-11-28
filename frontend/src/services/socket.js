import { realtimeToken, refreshSession } from "./api";
// Tokens stay in memory and travel in the first frame, never in URLs or storage.
export function subscribeRide({ rideId, onSnapshot, onStatus }) {
  let stopped = false,
    socket,
    timer,
    attempts = 0;
  async function connect() {
    try {
      const token = await realtimeToken();
      if (stopped) return;
      socket = new WebSocket(
        `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws`,
      );
      socket.onopen = () =>
        socket.send(JSON.stringify({ type: "authenticate", token, rideId }));
      socket.onmessage = ({ data }) => {
        try {
          const message = JSON.parse(data);
          if (message.type === "snapshot") {
            attempts = 0;
            onStatus?.("live");
            onSnapshot(message);
          } else if (message.type === "ready") onStatus?.("live");
          else if (message.type === "unavailable") onStatus?.("fallback");
        } catch {
          onStatus?.("fallback");
        }
      };
      socket.onclose = async ({ code }) => {
        onStatus?.("fallback");
        if (code === 4401 && !stopped) {
          try {
            await refreshSession();
          } catch {
            return;
          }
        }
        if (!stopped && code !== 4403)
          timer = setTimeout(
            connect,
            Math.min(30000, 1000 * 2 ** Math.min(attempts++, 5)) +
              Math.random() * 500,
          );
      };
      socket.onerror = () => socket.close();
    } catch {
      if (!stopped) {
        onStatus?.("fallback");
        timer = setTimeout(connect, 15000);
      }
    }
  }
  void connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
  };
}
