const CHANNEL_PREFIX = "talamu-table-";
const PEER_PREFIX = "talamu-";
const HOST_KEY_PREFIX = "talamu-host-";
const HOST_TTL_MS = 8000;
const PEER_SOURCES = [
  "https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js",
  "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js",
];

export function localPlayerId() {
  const key = "talamu-player-id";
  try {
    let id = sessionStorage.getItem(key);
    if (!id) {
      id = `p-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      sessionStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `p-${Math.random().toString(36).slice(2, 12)}`;
  }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Peer) {
      resolve(window.Peer);
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => (window.Peer ? resolve(window.Peer) : reject(new Error("PeerJS did not load.")));
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(script);
  });
}

async function loadPeer() {
  if (window.Peer) return window.Peer;
  let lastError = null;
  for (const src of PEER_SOURCES) {
    try {
      return await loadScript(src);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("PeerJS did not load.");
}

function hostStorageKey(code) {
  return `${HOST_KEY_PREFIX}${code}`;
}

function readLocalHost(code) {
  try {
    const raw = localStorage.getItem(hostStorageKey(code));
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data?.id || Date.now() - data.at > HOST_TTL_MS) return null;
    return data.id;
  } catch {
    return null;
  }
}

function writeLocalHost(code, playerId) {
  try {
    localStorage.setItem(hostStorageKey(code), JSON.stringify({ id: playerId, at: Date.now() }));
  } catch {
    /* ignore */
  }
}

function releaseLocalHost(code, playerId) {
  try {
    const current = readLocalHost(code);
    if (current === playerId) localStorage.removeItem(hostStorageKey(code));
  } catch {
    /* ignore */
  }
}

function claimLocalHost(code, playerId) {
  const existing = readLocalHost(code);
  if (existing && existing !== playerId) return false;
  writeLocalHost(code, playerId);
  return readLocalHost(code) === playerId;
}

export async function openTableNetwork({ code, playerId, preferHost, onMessage, onStatus, onRole }) {
  const channel = new BroadcastChannel(`${CHANNEL_PREFIX}${code}`);
  const pending = new Set();
  const connections = new Set();
  const connPlayer = new Map();
  let peer = null;
  let guestConn = null;
  let closed = false;
  let role = null;
  let heartbeat = null;
  let guestRetry = null;

  function status(text) {
    if (!closed) onStatus?.(text);
  }

  function setRole(next) {
    if (closed || role === next) return;
    role = next;
    onRole?.(next);
  }

  function stopGuestRetry() {
    if (guestRetry) {
      window.clearInterval(guestRetry);
      guestRetry = null;
    }
  }

  function deliver(msg) {
    if (closed || !msg || typeof msg !== "object") return;
    if (msg.from === playerId) return;
    if (msg.to && msg.to !== "*" && msg.to !== playerId) return;
    if (msg.type === "state" || msg.type === "host-here") stopGuestRetry();
    onMessage(msg);
  }

  channel.onmessage = (event) => deliver(event.data);

  function sendOnConnections(packed) {
    if (guestConn?.open) {
      try {
        guestConn.send(packed);
      } catch {
        /* ignore */
      }
    }
    for (const conn of connections) {
      if (!conn.open) continue;
      try {
        conn.send(packed);
      } catch {
        /* ignore */
      }
    }
    for (const conn of pending) {
      if (!conn.open) continue;
      try {
        conn.send(packed);
      } catch {
        /* ignore */
      }
    }
  }

  function send(msg) {
    const packed = {
      ...msg,
      id: msg.id ?? `${playerId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      from: playerId,
    };
    try {
      channel.postMessage(packed);
    } catch {
      /* ignore */
    }
    sendOnConnections(packed);
    return packed;
  }

  function bindConn(conn) {
    conn.on("data", (data) => {
      if (data?.from) connPlayer.set(conn, data.from);
      deliver(data);
    });
    conn.on("close", () => {
      pending.delete(conn);
      connections.delete(conn);
      if (guestConn === conn) guestConn = null;
      const left = connPlayer.get(conn);
      connPlayer.delete(conn);
      if (left) deliver({ type: "disconnect", from: left });
    });
    conn.on("error", () => {});
  }

  function stopHeartbeat() {
    if (heartbeat) {
      window.clearInterval(heartbeat);
      heartbeat = null;
    }
  }

  function startHeartbeat() {
    stopHeartbeat();
    writeLocalHost(code, playerId);
    heartbeat = window.setInterval(() => {
      if (closed || role !== "host") return;
      writeLocalHost(code, playerId);
      send({ type: "host-here" });
    }, 2000);
  }

  async function startHost() {
    if (closed) return;
    if (!claimLocalHost(code, playerId) && !preferHost) return;
    setRole("host");
    startHeartbeat();
    status("Your table is open. Send the link.");
    loadPeer()
      .then((Peer) => {
        if (closed || role !== "host") return;
        peer = new Peer(`${PEER_PREFIX}${code}`, { debug: 0 });
        peer.on("open", () => status("Your table is open. Send the link."));
        peer.on("connection", (conn) => {
          pending.add(conn);
          bindConn(conn);
          conn.on("open", () => {
            pending.delete(conn);
            connections.add(conn);
          });
        });
        peer.on("error", (error) => {
          if (error?.type === "unavailable-id") {
            releaseLocalHost(code, playerId);
            stopHeartbeat();
            status("This table already has a host. Joining…");
            startGuest();
          }
        });
      })
      .catch(() => {
        if (!closed && role === "host") {
          status("Friends on this same device can still join. Phones need the host tab kept open.");
        }
      });
  }

  function connectToHostPeer() {
    if (closed || role !== "guest" || !peer) return;
    try {
      guestConn?.close();
    } catch {
      /* ignore */
    }
    guestConn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
    bindConn(guestConn);
    guestConn.on("open", () => {
      status("Connected. Sit a seat.");
      send({ type: "hello" });
    });
  }

  async function startGuest() {
    if (closed) return;
    setRole("guest");
    stopHeartbeat();
    status("Opening the table…");
    send({ type: "hello" });
    loadPeer()
      .then((Peer) => {
        if (closed || role !== "guest") return;
        peer = new Peer({ debug: 0 });
        peer.on("open", () => connectToHostPeer());
        peer.on("error", (error) => {
          if (error?.type === "peer-unavailable") status("Waiting for the host…");
        });
        stopGuestRetry();
        guestRetry = window.setInterval(() => {
          if (closed || role !== "guest") return;
          if (!guestConn?.open) connectToHostPeer();
        }, 4000);
      })
      .catch(() => {
        if (!closed && role === "guest") status("Looking for a host on this device…");
      });
  }

  const shouldHost = preferHost || !readLocalHost(code) || readLocalHost(code) === playerId;
  if (shouldHost && (preferHost || claimLocalHost(code, playerId))) {
    await startHost();
  } else {
    await startGuest();
    window.setTimeout(() => {
      if (closed || role === "host") return;
      if (claimLocalHost(code, playerId)) startHost();
    }, 2800);
  }

  return {
    send,
    isHost() {
      return role === "host";
    },
    close() {
      closed = true;
      stopHeartbeat();
      stopGuestRetry();
      try {
        channel.close();
      } catch {
        /* ignore */
      }
      try {
        guestConn?.close();
      } catch {
        /* ignore */
      }
      for (const conn of connections) {
        try {
          conn.close();
        } catch {
          /* ignore */
        }
      }
      try {
        peer?.destroy();
      } catch {
        /* ignore */
      }
      if (role === "host") releaseLocalHost(code, playerId);
    },
  };
}
