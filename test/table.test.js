import assert from "node:assert/strict";
import test from "node:test";
import {
  engineSeatFromScreen,
  legalPlays,
  mulberry32,
  screenSeat,
  startMatch,
  teamDoes,
  teamTitle,
  viewForSeat,
} from "../src/engine.js";
import {
  clearShownTrick,
  createTable,
  deal,
  isBotTurn,
  leave,
  cleanName,
  makeTableCode,
  messageFor,
  nextHandAtTable,
  parseTableCode,
  partnerNames,
  rename,
  seatName,
  playAtTable,
  playBot,
  restoreTable,
  setAway,
  sit,
  snapshotFor,
} from "../src/table.js";

test("a table code is eight letters or digits, too many to guess", () => {
  const code = makeTableCode();
  assert.equal(code.length, 8);
  assert.equal(parseTableCode(code), code);
  assert.equal(parseTableCode(" pele "), "PELE");
  assert.equal(parseTableCode("ab"), null);
});

test("partners stay opposite when the table is turned to a seat", () => {
  assert.equal(screenSeat(1, 1), 0);
  assert.equal(engineSeatFromScreen(0, 1), 1);
  assert.equal(screenSeat(3, 1), 2);
  assert.equal(teamTitle(1, 1), "Your team");
  assert.equal(teamTitle(0, 1), "Opponents");
  assert.equal(`${teamDoes(1, "win", 1)} the hand`, "Your team wins the hand");
  assert.equal(`${teamDoes(0, "win", 1)} the hand`, "The opponents win the hand");
});

test("a seated player cannot see the other hands", () => {
  let table = createTable({ code: "PELE", hostId: "host" });
  table = sit(table, "host", 0, "Host");
  table = sit(table, "guest", 2, "Sione");
  table = deal(table, { rng: mulberry32(8) });
  const hostView = snapshotFor(table, "host");
  const guestView = snapshotFor(table, "guest");
  assert.equal(hostView.mySeat, 0);
  assert.equal(guestView.mySeat, 2);
  assert.equal(hostView.match.hand.hands[0].length, 13);
  assert.equal(hostView.match.hand.hands[2].length, 0);
  assert.equal(guestView.match.hand.hands[2].length, 13);
  assert.equal(guestView.match.hand.hands[0].length, 0);
  assert.deepEqual(guestView.match.hand.handCounts, [13, 13, 13, 13]);
  const packed = JSON.stringify(guestView);
  for (const card of table.match.hand.hands[0]) {
    assert.equal(packed.includes(`"rank":"${card.rank}","suit":"${card.suit}"`), false);
  }
});

test("empty seats are bots, and a taken seat cannot be stolen", () => {
  let table = createTable({ code: "KORA", hostId: "host" });
  table = sit(table, "host", 0, "Host");
  assert.throws(() => sit(table, "guest", 0), /taken/i);
  table = sit(table, "guest", 1, "Sione");
  table = deal(table, { rng: mulberry32(3) });
  assert.equal(isBotTurn(table), table.match.hand.turn !== 0 && table.match.hand.turn !== 1);
  table = leave(table, "guest");
  assert.equal(table.seats[1], null);
});

test("each seat gets its own turn line, not the host's", () => {
  let table = createTable({ code: "PELE", hostId: "host" });
  table = sit(table, "host", 0, "Host");
  table = sit(table, "guest", 2, "Sione");
  table = deal(table, { rng: mulberry32(8) });
  assert.equal(table.match.hand.turn, 0);
  assert.match(messageFor(table, "host"), /Your lead/);
  assert.match(messageFor(table, "guest"), /Host is playing/);
  assert.match(snapshotFor(table, "guest").message, /Host is playing/);
});

test("an away player keeps the seat and a bot covers until they return", () => {
  let table = createTable({ code: "PELE", hostId: "host" });
  table = sit(table, "host", 0, "Host");
  table = sit(table, "guest", 2, "Sione");
  table = deal(table, { rng: mulberry32(8) });
  table = { ...table, match: { ...table.match, hand: { ...table.match.hand, turn: 2 } } };
  assert.equal(isBotTurn(table), false);
  const away = setAway(table, "guest", true);
  assert.equal(isBotTurn(away), true);
  assert.equal(snapshotFor(away, "guest").mySeat, 2);
  assert.equal(isBotTurn(setAway(away, "guest", false)), false);
});

test("a saved table can be restored and dealt again", () => {
  let table = sit(createTable({ code: "PELE", hostId: "host" }), "host", 0, "Host");
  table = deal(table);
  while (table.match.hand.status === "playing") {
    table = clearShownTrick(table);
    table = playBot(setAway(table, "host", true)).table;
  }
  const back = restoreTable(JSON.parse(JSON.stringify(table)));
  assert.deepEqual(back.match.handsWon, table.match.handsWon);
  assert.deepEqual(back.shownTrick, []);
  assert.equal(nextHandAtTable(back).match.hand.hands[0].length, 13);
});

test("viewForSeat strips the rng and other hands from a local match", () => {
  const match = startMatch({ rng: mulberry32(1) });
  const view = viewForSeat(match, 0);
  assert.equal(view.hand.hands[0].length, 13);
  assert.equal(view.hand.hands[1].length, 0);
  assert.equal(Object.hasOwn(view, "rng"), false);
});

test("a host and a friend can play with bots filling the other seats", () => {
  let table = createTable({ code: "LANU", hostId: "host" });
  table = sit(table, "host", 0, "Host");
  table = sit(table, "friend", 2, "Sione");
  table = deal(table, { rng: mulberry32(21) });
  let guard = 0;
  while (table.match.hand.status === "playing" && guard < 80) {
    if (table.shownTrick.length > 0) table = clearShownTrick(table);
    if (table.match.hand.status !== "playing") break;
    if (isBotTurn(table)) {
      const result = playBot(table);
      table = result.table;
    } else {
      const seat = table.match.hand.turn;
      const player = table.seats[seat].id;
      const card = legalPlays(table.match.hand, seat)[0];
      const result = playAtTable(table, player, card);
      table = result.table;
    }
    guard += 1;
  }
  assert.equal(table.match.hand.status, "hand_over");
  assert.ok(guard <= 60);
});

test("each player sees who their partner is by name", () => {
  let table = createTable({ code: "PELE", hostId: "host" });
  table = sit(table, "host", 0, "Mele");
  table = sit(table, "friend", 2, "Sione");
  table = sit(table, "rival", 1, "Ana");

  assert.equal(partnerNames(table.seats, 0, 0), "You and Sione");
  assert.equal(partnerNames(table.seats, 1, 0), "Ana and Right");
  assert.equal(partnerNames(table.seats, 0, 2), "You and Mele");
  assert.equal(partnerNames(table.seats, 1, 1), "You and Partner");
  assert.equal(seatName(table.seats, 0, 1), "Mele");

  table = rename(table, "friend", "Tevita");
  assert.equal(partnerNames(table.seats, 0, 0), "You and Tevita");
  assert.equal(rename(table, "friend", "  "), table);
});

test("names are trimmed to something that fits a seat", () => {
  assert.equal(cleanName("  Mele \n  Pele "), "Mele Pele");
  assert.equal(cleanName("A very long name indeed"), "A very long na");
  assert.equal(cleanName(null), "");
  const table = sit(createTable({ code: "PELE", hostId: "host" }), "old-phone", 1, undefined);
  assert.equal(table.seats[1].name, "Friend");
});

test("a late friend takes over a bot's hand but not a player's", () => {
  let table = createTable({ code: "PELE", hostId: "host" });
  table = sit(table, "host", 0, "Mele");
  table = sit(table, "friend", 2, "Sione");
  table = deal(table, { rng: mulberry32(8) });
  const botHand = table.match.hand.hands[1];

  const joined = sit(table, "late", 1, "Ana");
  const view = snapshotFor(joined, "late");
  assert.equal(view.mySeat, 1);
  assert.deepEqual(view.match.hand.hands[1], botHand);
  assert.equal(joined.message, table.message);

  assert.throws(() => sit(table, "late", 2, "Ana"), /taken/);
  assert.throws(() => sit(table, "friend", 1, "Sione"), /cannot change seats/);
  assert.equal(snapshotFor(sit(setAway(table, "friend", true), "late", 2, "Ana"), "late").mySeat, 2);
});

test("someone watching sees numbered teams and bots, not a side of their own", () => {
  let table = sit(createTable({ code: "PELE", hostId: "host" }), "host", 0, "Mele");
  table = deal(table, { rng: mulberry32(8) });
  assert.equal(teamTitle(1, null), "Team 2");
  assert.equal(`${teamDoes(0, "win", null)} the hand`, "Team 1 wins the hand");
  assert.equal(partnerNames(table.seats, 0, null), "Mele and Bot 3");
  assert.equal(messageFor(table, "watcher"), "Mele is playing.");
});
