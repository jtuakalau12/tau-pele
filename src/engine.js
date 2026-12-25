/** Talamu rules engine: 4 players, 2 vs 2, lanu as the priority suit. */

export const SUITS = [
  { id: "hearts", name: "Hearts", symbol: "♥", color: "red" },
  { id: "diamonds", name: "Diamonds", symbol: "♦", color: "red" },
  { id: "clubs", name: "Clubs", symbol: "♣", color: "black" },
  { id: "spades", name: "Spades", symbol: "♠", color: "black" },
];

export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

export const RANK_VALUE = Object.fromEntries(RANKS.map((rank, index) => [rank, index + 2]));

export const SEATS = [
  { id: 0, name: "You", short: "You", team: 0 },
  { id: 1, name: "Left", short: "Left", team: 1 },
  { id: 2, name: "Partner", short: "Partner", team: 0 },
  { id: 3, name: "Right", short: "Right", team: 1 },
];

export const TEAM_NAMES = ["Your team", "Opponents"];

export const TRICKS_TO_WIN = 7;
export const HANDS_TO_WIN_MATCH = 3;

export function suitById(id) {
  return SUITS.find((suit) => suit.id === id);
}

export function cardId(card) {
  return `${card.rank}${card.suit}`;
}

export function sameCard(a, b) {
  return a.rank === b.rank && a.suit === b.suit;
}

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit: suit.id, rank });
    }
  }
  return deck;
}

export function shuffle(deck, rng = Math.random) {
  const next = deck.map((card) => ({ ...card }));
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

export function mulberry32(seed) {
  let t = seed >>> 0;
  return function rng() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function partnerOf(seat) {
  return (seat + 2) % 4;
}

export function teamOf(seat) {
  return seat % 2;
}

export function nextSeat(seat) {
  return (seat + 1) % 4;
}

function sortHand(hand) {
  const suitOrder = Object.fromEntries(SUITS.map((suit, index) => [suit.id, index]));
  return [...hand].sort((a, b) => {
    if (a.suit !== b.suit) return suitOrder[a.suit] - suitOrder[b.suit];
    return RANK_VALUE[a.rank] - RANK_VALUE[b.rank];
  });
}

function dealHands(deck, dealer) {
  const hands = [[], [], [], []];
  let seat = nextSeat(dealer);
  for (const card of deck) {
    hands[seat].push(card);
    seat = nextSeat(seat);
  }
  return hands.map(sortHand);
}

export function pickLanu(rng = Math.random) {
  return SUITS[Math.floor(rng() * SUITS.length)].id;
}

export function createMatch(options = {}) {
  const rng = options.rng ?? Math.random;
  return {
    rng,
    dealer: options.dealer ?? 3,
    handsWon: [0, 0],
    handNumber: 0,
    matchWinner: null,
    hand: null,
  };
}

export function startHand(match) {
  if (match.matchWinner !== null) {
    throw new Error("The match is already over.");
  }
  const deck = shuffle(createDeck(), match.rng);
  const lanu = pickLanu(match.rng);
  const dealer = match.dealer;
  const leader = nextSeat(dealer);
  const hand = {
    dealer,
    lanu,
    hands: dealHands(deck, dealer),
    leader,
    turn: leader,
    currentTrick: [],
    completedTricks: [],
    teamTricks: [0, 0],
    lanuBroken: false,
    winner: null,
    status: "playing",
  };
  return {
    ...match,
    handNumber: match.handNumber + 1,
    hand,
  };
}

export function startMatch(options = {}) {
  return startHand(createMatch(options));
}

function cloneHand(hand) {
  return {
    ...hand,
    hands: hand.hands.map((cards) => cards.map((card) => ({ ...card }))),
    currentTrick: hand.currentTrick.map((play) => ({
      seat: play.seat,
      card: { ...play.card },
    })),
    completedTricks: hand.completedTricks.map((trick) => ({
      ...trick,
      plays: trick.plays.map((play) => ({
        seat: play.seat,
        card: { ...play.card },
      })),
    })),
    teamTricks: [...hand.teamTricks],
  };
}

export function screenSeat(engineSeat, mySeat = 0) {
  return (((engineSeat - mySeat) % 4) + 4) % 4;
}

export function engineSeatFromScreen(screen, mySeat = 0) {
  return (screen + mySeat) % 4;
}

/** Someone without a seat is on neither side, so they see team numbers. */
export function teamTitle(team, mySeat = 0) {
  if (mySeat === null) return `Team ${team + 1}`;
  return team === teamOf(mySeat) ? "Your team" : "Opponents";
}

/** "Your team wins the hand" or "The opponents win the hand". */
export function teamDoes(team, verb, mySeat = 0) {
  if (mySeat === null) return `Team ${team + 1} ${verb}s`;
  return team === teamOf(mySeat) ? `Your team ${verb}s` : `The opponents ${verb}`;
}

export function cardCount(hand, seat) {
  if (!hand) return 0;
  if (Array.isArray(hand.handCounts)) return hand.handCounts[seat] ?? 0;
  return hand.hands[seat]?.length ?? 0;
}

/** Match snapshot for one seat. Other hands are empty; counts stay visible. */
export function viewForSeat(match, seat) {
  if (!match) return null;
  const rest = {
    dealer: match.dealer,
    handsWon: [...match.handsWon],
    handNumber: match.handNumber,
    matchWinner: match.matchWinner,
  };
  if (!match.hand) return { ...rest, hand: null };
  const cloned = cloneHand(match.hand);
  const handCounts = cloned.hands.map((cards) => cards.length);
  const hands = [[], [], [], []];
  if (Number.isInteger(seat) && seat >= 0 && seat <= 3) {
    hands[seat] = cloned.hands[seat];
  }
  return {
    ...rest,
    hand: {
      ...cloned,
      hands,
      handCounts,
    },
  };
}

export function ledSuit(hand) {
  return hand.currentTrick[0]?.card.suit ?? null;
}

export function hasSuit(cards, suit) {
  return cards.some((card) => card.suit === suit);
}

export function legalPlays(hand, seat) {
  if (hand.status !== "playing" || hand.turn !== seat) return [];
  const cards = hand.hands[seat];
  const lead = ledSuit(hand);

  if (!lead) return [...cards];

  if (hasSuit(cards, lead)) {
    return cards.filter((card) => card.suit === lead);
  }
  return [...cards];
}

export function isLegalPlay(hand, seat, card) {
  return legalPlays(hand, seat).some((legal) => sameCard(legal, card));
}

export function trickWinner(plays, lanu) {
  if (plays.length === 0) return null;
  const lead = plays[0].card.suit;
  const lanuPlays = plays.filter((play) => play.card.suit === lanu);
  const pool = lanuPlays.length > 0 ? lanuPlays : plays.filter((play) => play.card.suit === lead);
  return pool.reduce((best, play) =>
    RANK_VALUE[play.card.rank] > RANK_VALUE[best.card.rank] ? play : best,
  );
}

function breaksLanu(hand, card) {
  const lead = ledSuit(hand);
  return Boolean(lead && lead !== hand.lanu && card.suit === hand.lanu);
}

export function playCard(match, seat, card) {
  const hand = match.hand;
  if (!hand || hand.status !== "playing") {
    throw new Error("No hand is in play.");
  }
  if (hand.turn !== seat) {
    throw new Error("It is not this player's turn.");
  }
  if (!isLegalPlay(hand, seat, card)) {
    throw new Error("That card cannot be played now.");
  }

  const next = cloneHand(hand);
  next.hands[seat] = next.hands[seat].filter((held) => !sameCard(held, card));
  if (breaksLanu(next, card) || (next.currentTrick.length === 0 && card.suit === next.lanu)) {
    next.lanuBroken = true;
  }
  next.currentTrick.push({ seat, card: { ...card } });

  if (next.currentTrick.length < 4) {
    next.turn = nextSeat(seat);
    return { ...match, hand: next };
  }

  const winnerPlay = trickWinner(next.currentTrick, next.lanu);
  const winningTeam = teamOf(winnerPlay.seat);
  next.teamTricks[winningTeam] += 1;
  next.completedTricks.push({
    plays: next.currentTrick,
    winner: winnerPlay.seat,
    team: winningTeam,
    lead: next.currentTrick[0].card.suit,
  });
  next.currentTrick = [];
  next.leader = winnerPlay.seat;
  next.turn = winnerPlay.seat;

  if (next.teamTricks[winningTeam] >= TRICKS_TO_WIN) {
    next.status = "hand_over";
    next.winner = winningTeam;
    const handsWon = [...match.handsWon];
    handsWon[winningTeam] += 1;
    const matchWinner = handsWon[winningTeam] >= HANDS_TO_WIN_MATCH ? winningTeam : null;
    return {
      ...match,
      handsWon,
      matchWinner,
      dealer: nextSeat(match.dealer),
      hand: next,
    };
  }

  return { ...match, hand: next };
}

export function explainIllegalPlay(hand, seat, card) {
  if (hand.turn !== seat) return "Wait for your turn.";
  const lead = ledSuit(hand);
  if (lead && hasSuit(hand.hands[seat], lead) && card.suit !== lead) {
    return `Follow ${suitById(lead).name}.`;
  }
  return "That card cannot be played now.";
}
