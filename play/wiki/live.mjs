// The page's side of a live room (server: Tools/ServiceKit/rooms.mjs).
// Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
//   const room = openRoom({ api, token, room: "board:12", onMessage(message, fromId), onPeople(people), onState("open" | "closed") });
//   room.send({ x, y });  room.me();  room.close();        me() = the number of this connection, "" before the room said it
// Without the room the page works as before, by polling: every failure here ends in onState("closed") and another try later.
const PROTOCOL = "studio-live";
const PING_MS = 25000;
const FIRST_RETRY_MS = 1000;
const LONGEST_RETRY_MS = 30000;
const NOT_THERE_MS = 300000;
const RENEW_PART = 0.8;
const RENEW_AGAIN_MS = 3000;

export function openRoom({ api, token, room, onMessage = () => {}, onPeople = () => {}, onState = () => {} }) {
  let socket = null;
  let closed = false;
  let retryMs = FIRST_RETRY_MS;
  let retryTimer = 0;
  let pingTimer = 0;
  let renewTimer = 0;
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
      if (socket === opened) {
        clearInterval(pingTimer);
        socket = null;
        onPeople([]);
        onState("closed");
        growRetry();
      }
    };
  }

  // The visit is short: a fresh ticket makes it longer, the connection (and a call in it) goes on. No ticket = no right any more.
  function renewLater(renewMs) {
    clearTimeout(renewTimer);
    renewTimer = setTimeout(renew, renewMs * RENEW_PART);
  }

  async function renew() {
    const current = socket;
    if (closed || !current) {
      return;
    }
    try {
      const ticket = await askTicket();
      if (socket !== current) {
        return;
      }
      if (ticket) {
        current.send(JSON.stringify({ renew: ticket }));
      } else {
        leaveUntil(NOT_THERE_MS);
      }
    } catch {
      renewTimer = setTimeout(renew, RENEW_AGAIN_MS);
    }
  }

  function leaveUntil(delay) {
    const last = socket;
    socket = null;
    clearInterval(pingTimer);
    last.close();
    onPeople([]);
    onState("closed");
    later(delay);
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
      if (data.renewMs !== undefined) {
        renewLater(data.renewMs);
      }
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
    me: () => mine,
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
      clearTimeout(renewTimer);
      removeEventListener("online", wake);
      const last = socket;
      socket = null;
      last?.close();
    },
  };
}
