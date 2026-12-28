// The page's side of a live room (server: Tools/ServiceKit/rooms.mjs). The same file lies in tracker, boards and wiki: rooms_gate.mjs
// compares.
//   const room = openRoom({ api, token, room: "board:12", onMessage(message, fromId), onPeople(people), onState("open" | "closed") });
//   room.send({ x, y });  room.close();
// Without the room the page works as before, by polling: every failure here ends in onState("closed") and another try later.
const PROTOCOL = "studio-live";
const PING_MS = 25000;
const FIRST_RETRY_MS = 1000;
const LONGEST_RETRY_MS = 30000;
const NOT_THERE_MS = 300000;

export function openRoom({ api, token, room, onMessage = () => {}, onPeople = () => {}, onState = () => {} }) {
  let socket = null;
  let closed = false;
  let retryMs = FIRST_RETRY_MS;
  let retryTimer = 0;
  let pingTimer = 0;
  let mine = "";

  const later = delay => {
    clearTimeout(retryTimer);
    if (!closed) {
      retryTimer = setTimeout(connect, delay);
    }
  };

  async function askTicket() {
    const given = typeof token === "function" ? token() : token;
    const response = await fetch(`${api}/v1/live_ticket`, { method: "POST", body: JSON.stringify({ room }),
      headers: { "Content-Type": "application/json", ...(given ? { Authorization: `Bearer ${given}` } : {}) } });
    return response.ok ? (await response.json()).ticket : "";
  }

  async function connect() {
    let ticket;
    try {
      ticket = await askTicket();
    } catch {
      growRetry();
      return;
    }
    if (closed) {
      return;
    }
    if (!ticket) {
      later(NOT_THERE_MS);
      return;
    }
    const opened = new WebSocket(`${api.replace(/^http/, "ws")}/v1/live/${encodeURIComponent(room)}`, [PROTOCOL, ticket]);
    socket = opened;
    opened.onopen = () => {
      retryMs = FIRST_RETRY_MS;
      pingTimer = setInterval(() => opened.readyState === WebSocket.OPEN && opened.send("ping"), PING_MS);
      onState("open");
    };
    opened.onmessage = event => receive(event.data);
    opened.onclose = () => {
      clearInterval(pingTimer);
      if (socket === opened) {
        socket = null;
        onPeople([]);
        onState("closed");
        growRetry();
      }
    };
  }

  function growRetry() {
    later(retryMs * (0.75 + Math.random() / 2));
    retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
  }

  function receive(text) {
    if (text === "pong") {
      return;
    }
    const data = JSON.parse(text);
    if (data.you) {
      mine = data.you;
    } else if (data.people) {
      onPeople(data.people.filter(person => person.connection !== mine));
    } else {
      onMessage(data.message, data.from);
    }
  }

  const wake = () => {
    if (!socket && !closed) {
      retryMs = FIRST_RETRY_MS;
      later(0);
    }
  };
  addEventListener("online", wake);
  later(0);

  return {
    send(message) {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
        return true;
      }
      return false;
    },
    close() {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      removeEventListener("online", wake);
      const last = socket;
      socket = null;
      last?.close();
    },
  };
}
