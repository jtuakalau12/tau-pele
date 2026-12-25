import assert from "node:assert/strict";
import test from "node:test";
import { relaySecrets, seal, unseal } from "../src/relay.js";

test("relay messages open only with the same table code", async () => {
  const mine = await relaySecrets("ABCDEFGH");
  const friend = await relaySecrets("ABCDEFGH");
  const stranger = await relaySecrets("ABCDEFGJ");
  const msg = { type: "play", card: { rank: "A", suit: "S" } };
  const sealed = await seal(mine.key, msg);

  assert.equal(friend.topic, mine.topic);
  assert.deepEqual(await unseal(friend.key, sealed), msg);
  assert.notEqual(stranger.topic, mine.topic);
  await assert.rejects(unseal(stranger.key, sealed));
  assert.ok(!mine.topic.includes("ABCDEFGH"));
});
