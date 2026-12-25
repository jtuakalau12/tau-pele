const RELAYS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt"];
const EVERYONE = "all";

/** The relays are public, so the table code becomes both a topic nobody can guess and the key that hides the cards. */
export async function relaySecrets(code) {
  const text = new TextEncoder();
  const secret = await crypto.subtle.importKey("raw", text.encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: text.encode("talamu-relay"), iterations: 100000 },
    secret,
    512,
  );
  const topic = [...new Uint8Array(bits, 32, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const key = await crypto.subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]);
  return { topic: `talamu/${topic}`, key };
}

export async function seal(key, msg) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(msg)));
  return btoa([...iv, ...new Uint8Array(body)].map((byte) => String.fromCharCode(byte)).join(""));
}

export async function unseal(key, sealed) {
  const bytes = Uint8Array.from(atob(sealed), (char) => char.charCodeAt(0));
  const body = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(body));
}

/** Carries the table over ordinary web connections, for phones that cannot reach each other directly. */
export async function openRelay({ mqtt, code, playerId, onMessage, onOpen }) {
  const { topic, key } = await relaySecrets(code);
  let clients = [];

  function connect() {
    clients = RELAYS.map((url) => {
      const client = mqtt.connect(url, { keepalive: 15, reconnectPeriod: 2000, connectTimeout: 10000, queueQoSZero: false });
      client.on("connect", () => {
        client.subscribe([`${topic}/${EVERYONE}`, `${topic}/${playerId}`], (error) => {
          if (!error) onOpen();
        });
      });
      client.on("message", (_topic, payload) => {
        // Anything that does not decrypt was not sent by this table.
        unseal(key, payload.toString()).then(onMessage, () => {});
      });
      client.on("error", () => {});
      return client;
    });
  }

  function disconnect() {
    for (const client of clients) client.end(true);
    clients = [];
  }

  connect();

  return {
    isOpen: () => clients.some((client) => client.connected),
    async send(msg) {
      const sealed = await seal(key, msg);
      for (const client of clients) {
        if (client.connected) client.publish(`${topic}/${msg.to ?? EVERYONE}`, sealed);
      }
    },
    refresh() {
      disconnect();
      connect();
    },
    close: disconnect,
  };
}
