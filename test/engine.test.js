import assert from "node:assert/strict";
import test from "node:test";
import {
  RANKS,
  SUITS,
  createDeck,
  createMatch,
  isLegalPlay,
  legalPlays,
  mulberry32,
  pickLanu,
  playCard,
  shuffle,
  startHand,
  startMatch,
  teamOf,
  trickWinner,
} from "../src/engine.js";
import { chooseBotPlay } from "../src/bot.js";

function card(rank, suit) {
  return { rank, suit };
}

function handWith({
  hands,
  lanu = "hearts",
  turn = 0,
  leader = 0,
  lanuBroken = false,
  currentTrick = [],
  teamTricks = [0, 0],
}) {
  return {
    dealer: 3,
    lanu,
    hands,
    leader,
    turn,
    currentTrick,
    completedTricks: [],
    teamTricks,
    lanuBroken,
    winner: null,
    status: "playing",
  };
}

test("a deck has every rank from 2 through ace in four suits", () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  assert.deepEqual(
    [...new Set(deck.map((item) => item.rank))].sort(),
    [...RANKS].sort(),
  );
  assert.equal(new Set(deck.map((item) => `${item.rank}${item.suit}`)).size, 52);
  assert.equal(SUITS.length, 4);
});

test("shuffle and deal give four players 13 unique cards", () => {
  const match = startMatch({ rng: mulberry32(7) });
  const dealt = match.hand.hands.flat();
  assert.equal(dealt.length, 52);
  assert.equal(new Set(dealt.map((item) => `${item.rank}${item.suit}`)).size, 52);
  for (const cards of match.hand.hands) assert.equal(cards.length, 13);
});

test("lanu is one randomly chosen suit", () => {
  const seen = new Set();
  const rng = mulberry32(99);
  for (let i = 0; i < 40; i += 1) seen.add(pickLanu(rng));
  assert.ok(seen.size >= 2);
  for (const suit of seen) {
    assert.ok(SUITS.some((item) => item.id === suit));
  }
  const match = startMatch({ rng: mulberry32(3) });
  assert.ok(SUITS.some((item) => item.id === match.hand.lanu));
});

test("partners sit opposite and share a team", () => {
  assert.equal(teamOf(0), teamOf(2));
  assert.equal(teamOf(1), teamOf(3));
  assert.notEqual(teamOf(0), teamOf(1));
});

test("a player must follow the led suit", () => {
  const hand = handWith({
    hands: [
      [card("A", "clubs")],
      [card("2", "spades"), card("9", "clubs")],
      [],
      [],
    ],
    currentTrick: [{ seat: 0, card: card("A", "clubs") }],
    turn: 1,
  });
  assert.deepEqual(legalPlays(hand, 1), [card("9", "clubs")]);
  assert.equal(isLegalPlay(hand, 1, card("2", "spades")), false);
});

test("lanu cannot be led until it is broken, unless the leader holds only lanu", () => {
  const mixed = handWith({
    hands: [[card("3", "hearts"), card("4", "clubs")], [], [], []],
    lanu: "hearts",
    lanuBroken: false,
  });
  assert.deepEqual(legalPlays(mixed, 0), [card("4", "clubs")]);

  const onlyLanu = handWith({
    hands: [[card("3", "hearts"), card("K", "hearts")], [], [], []],
    lanu: "hearts",
    lanuBroken: false,
  });
  assert.equal(legalPlays(onlyLanu, 0).length, 2);
});

test("the highest lanu wins, otherwise the highest card of the suit led", () => {
  const trumped = trickWinner(
    [
      { seat: 0, card: card("A", "clubs") },
      { seat: 1, card: card("2", "hearts") },
      { seat: 2, card: card("K", "clubs") },
      { seat: 3, card: card("3", "hearts") },
    ],
    "hearts",
  );
  assert.equal(trumped.seat, 3);

  const plain = trickWinner(
    [
      { seat: 0, card: card("9", "spades") },
      { seat: 1, card: card("A", "clubs") },
      { seat: 2, card: card("K", "spades") },
      { seat: 3, card: card("2", "diamonds") },
    ],
    "hearts",
  );
  assert.equal(plain.seat, 2);
});

test("playing lanu on another suit breaks lanu, and a team wins the hand at 7 tricks", () => {
  let match = createMatch({ rng: mulberry32(1), dealer: 3 });
  match = {
    ...match,
    handNumber: 1,
    hand: handWith({
      hands: [
        [card("4", "clubs")],
        [card("2", "hearts")],
        [card("5", "diamonds")],
        [card("6", "spades")],
      ],
      lanu: "hearts",
      teamTricks: [2, 6],
    }),
  };

  match = playCard(match, 0, card("4", "clubs"));
  match = playCard(match, 1, card("2", "hearts"));
  assert.equal(match.hand.lanuBroken, true);
  match = playCard(match, 2, card("5", "diamonds"));
  match = playCard(match, 3, card("6", "spades"));

  assert.equal(match.hand.status, "hand_over");
  assert.equal(match.hand.winner, 1);
  assert.equal(match.hand.teamTricks[1], 7);
  assert.equal(match.handsWon[1], 1);
});

test("bots finish a full hand with only legal plays", () => {
  let match = startMatch({ rng: mulberry32(21) });
  let guard = 0;
  while (match.hand.status === "playing" && guard < 60) {
    const seat = match.hand.turn;
    const choice = chooseBotPlay(match.hand);
    assert.equal(isLegalPlay(match.hand, seat, choice), true);
    match = playCard(match, seat, choice);
    guard += 1;
  }
  assert.equal(match.hand.status, "hand_over");
  assert.ok(match.hand.teamTricks[0] >= 7 || match.hand.teamTricks[1] >= 7);
  assert.ok(guard <= 52);
});

test("shuffle changes order without dropping cards", () => {
  const deck = createDeck();
  const shuffled = shuffle(deck, mulberry32(5));
  assert.notDeepEqual(
    shuffled.map((item) => `${item.rank}${item.suit}`),
    deck.map((item) => `${item.rank}${item.suit}`),
  );
  assert.equal(shuffled.length, 52);
});

test("the next hand can be dealt after a finished hand", () => {
  let match = startMatch({ rng: mulberry32(11) });
  while (match.hand.status === "playing") {
    match = playCard(match, match.hand.turn, chooseBotPlay(match.hand));
  }
  const next = startHand(match);
  assert.equal(next.hand.status, "playing");
  assert.equal(next.handNumber, 2);
  assert.equal(next.hand.hands[0].length, 13);
});
