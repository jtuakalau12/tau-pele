const CHANNEL_PREFIX = "talamu-table-";
const PEER_PREFIX = "talamu-";
const HOSTED_PREFIX = "talamu-hosted-";
const TICK_MS = 2000;
const RETRY_MS = 6000;
const HOST_LOST_MS = 7000;
const GUEST_LOST_MS = 7000;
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

/** Tables this tab opened. Kept per tab so a reload resumes hosting, and nobody else can host. */
export function loadHostedTable(code) {
  try {
    return JSON.parse(sessionStorage.getItem(`${HOSTED_PREFIX}${code}`));
  } catch {
    return null;
  }
}

export function saveHostedTable(code, saved) {
  try {
    sessionStorage.setItem(`${HOSTED_PREFIX}${code}`, JSON.stringify(saved));
  } catch {
    /* Private browsing can refuse storage. The table still works until a reload. */
  }
}

export function forgetHostedTable(code) {
  try {
    sessionStorage.removeItem(`${HOSTED_PREFIX}${code}`);
  } catch {
    /* ignore */
  }
}

export function openTableNetwork({ code, playerId, host, token, onMessage, onStatus }) {
  const channel = new BroadcastChannel(`${CHANNEL_PREFIX}${code}`);
  const hostPeerId = `${PEER_PREFIX}${code}`;
  const connections = new Set();
  const connPlayer = new Map();
  const guestSeenAt = new Map();
  let peer = null;
  let loading = false;
  let guestConn = null;
  let lastHostAt = 0;
  let lastAttemptAt = 0;
  let lastTickAt = 0;
  let hiddenAt = 0;
  let closed = false;
  const openedAt = Date.now();

  function status(text) {
    if (!closed) onStatus(text);
  }

  function deliver(msg) {
    if (closed || !msg || typeof msg !== "object") return;
    if (msg.from === playerId) return;
    if (msg.to && msg.to !== playerId) return;
    if (!host && (msg.type === "state" || msg.type === "host-here")) {
      const wasLost = !lastHostAt;
      lastHostAt = Date.now();
      status("");
      if (wasLost && msg.type === "host-here") send({ type: "hello" });
    }
    if (host && msg.from) {
      const known = guestSeenAt.has(msg.from);
      if (msg.type === "disconnect" || msg.type === "leave") guestSeenAt.delete(msg.from);
      else guestSeenAt.set(msg.from, Date.now());
      if (msg.type === "guest-here") {
        if (!known) onMessage({ ...msg, type: "hello" });
        return;
      }
    }
    onMessage(msg);
  }

  function dropSilentGuests(now) {
    // If this phone was paused, the silence was ours, so give everyone a fresh start.
    const wasPaused = now - lastTickAt > TICK_MS * 2;
    lastTickAt = now;
    for (const [id, seenAt] of [...guestSeenAt]) {
      if (wasPaused) guestSeenAt.set(id, now);
      else if (now - seenAt > GUEST_LOST_MS) deliver({ type: "disconnect", from: id });
    }
  }

  function send(msg) {
    const packed = { ...msg, from: playerId };
    try {
      channel.postMessage(packed);
    } catch {
      /* ignore */
    }
    for (const conn of connections) {
      const player = connPlayer.get(conn);
      // A snapshot holds one player's hand, so it only goes to that player's phone.
      if (!conn.open || (packed.to && player && player !== packed.to)) continue;
      try {
        conn.send(packed);
      } catch {
        /* ignore */
      }
    }
  }

  function bindConn(conn) {
    connections.add(conn);
    conn.on("data", (data) => {
      if (data?.from) connPlayer.set(conn, data.from);
      deliver(data);
    });
    conn.on("close", () => {
      const left = connPlayer.get(conn);
      connections.delete(conn);
      connPlayer.delete(conn);
      if (conn === guestConn) {
        guestConn = null;
        lastHostAt = 0;
      }
      // After a reconnect the old connection closes late. The player is still here.
      const stillHere = [...connPlayer].some(([other, id]) => id === left && other.open);
      if (left && !stillHere) deliver({ type: "disconnect", from: left });
    });
    conn.on("error", () => {});
  }

  function connectToHost() {
    lastAttemptAt = Date.now();
    const old = guestConn;
    guestConn = peer.connect(hostPeerId, { reliable: true });
    old?.close();
    if (!guestConn) return;
    bindConn(guestConn);
    guestConn.on("open", () => send({ type: "hello" }));
  }

  function createPeer(Peer) {
    // The same token lets the host take its id back after a reload.
    peer = host ? new Peer(hostPeerId, { debug: 0, token }) : new Peer({ debug: 0 });
    peer.on("open", () => {
      if (host) status("Your table is open. Send the link.");
      else tick();
    });
    if (host) peer.on("connection", bindConn);
    peer.on("error", (error) => {
      if (error?.type === "peer-unavailable") lastAttemptAt = Date.now() - RETRY_MS + TICK_MS;
      if (error?.type === "unavailable-id") status("This table is busy. Trying again…");
    });
  }

  function ensurePeer() {
    if (peer && !peer.destroyed) {
      if (peer.disconnected) peer.reconnect();
      return;
    }
    if (loading) return;
    loading = true;
    loadPeer()
      .then((Peer) => {
        if (!closed) createPeer(Peer);
      })
      .catch(() => status("Could not reach the internet. Trying again…"))
      .finally(() => {
        loading = false;
      });
  }

  function tick() {
    if (closed) return;
    ensurePeer();
    const now = Date.now();
    if (host) {
      dropSilentGuests(now);
      send({ type: "host-here" });
      return;
    }
    if (now - lastHostAt < HOST_LOST_MS) {
      send({ type: "guest-here" });
      return;
    }
    lastHostAt = 0;
    send({ type: "hello" });
    if (now - openedAt > HOST_LOST_MS) status("Waiting for the host. Ask them to go back to Talamu.");
    if (peer?.open && now - lastAttemptAt >= RETRY_MS) connectToHost();
  }

  function onVisible() {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      return;
    }
    // A paused phone can hold a dead socket that still looks open.
    if (hiddenAt && Date.now() - hiddenAt > 3000 && peer?.open) peer.disconnect();
    hiddenAt = 0;
    tick();
  }

  channel.onmessage = (event) => deliver(event.data);
  document.addEventListener("visibilitychange", onVisible);
  const timer = window.setInterval(tick, TICK_MS);
  status(host ? "Your table is open. Send the link." : "Opening the table…");
  tick();

  return {
    send,
    close() {
      if (closed) return;
      send({ type: "leave" });
      closed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      channel.close();
      // Leaves time for the goodbye to go out.
      window.setTimeout(() => peer?.destroy(), 300);
    },
  };
}
