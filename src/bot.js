import {
  RANK_VALUE,
  legalPlays,
  partnerOf,
  teamOf,
  trickWinner,
} from "./engine.js";

function lowest(cards) {
  return [...cards].sort((a, b) => RANK_VALUE[a.rank] - RANK_VALUE[b.rank])[0];
}

function highest(cards) {
  return [...cards].sort((a, b) => RANK_VALUE[b.rank] - RANK_VALUE[a.rank])[0];
}

function winningCards(hand, legal) {
  const trialBase = hand.currentTrick;
  return legal.filter((card) => {
    const winner = trickWinner([...trialBase, { seat: hand.turn, card }], hand.lanu);
    return winner.card.rank === card.rank && winner.card.suit === card.suit;
  });
}

export function chooseBotPlay(hand) {
  const legal = legalPlays(hand, hand.turn);
  if (legal.length === 0) {
    throw new Error("Bot has no legal play.");
  }
  if (legal.length === 1) return legal[0];

  const seat = hand.turn;
  const lanu = hand.lanu;
  const side = legal.filter((card) => card.suit !== lanu);
  const trumps = legal.filter((card) => card.suit === lanu);

  if (hand.currentTrick.length === 0) {
    const aces = side.filter((card) => card.rank === "A");
    if (aces.length > 0) return aces[0];
    if (side.length > 0) {
      const bySuit = new Map();
      for (const card of side) {
        const list = bySuit.get(card.suit) ?? [];
        list.push(card);
        bySuit.set(card.suit, list);
      }
      const longest = [...bySuit.values()].sort((a, b) => b.length - a.length)[0];
      return highest(longest.filter((card) => RANK_VALUE[card.rank] <= 10)) ?? lowest(longest);
    }
    return lowest(trumps);
  }

  const current = trickWinner(hand.currentTrick, lanu);
  const partnerWinning = current && partnerOf(seat) === current.seat;
  const lastToPlay = hand.currentTrick.length === 3;
  const winners = winningCards(hand, legal);

  if (partnerWinning && lastToPlay) {
    return lowest(legal);
  }

  if (winners.length > 0 && (!partnerWinning || !lastToPlay)) {
    const cheapSide = winners.filter((card) => card.suit !== lanu);
    if (cheapSide.length > 0) return lowest(cheapSide);
    if (!partnerWinning) return lowest(winners);
  }

  if (side.length > 0) return lowest(side);
  if (partnerWinning) return lowest(legal);
  return lowest(trumps.length > 0 ? trumps : legal);
}

export function teamLabel(seat) {
  return teamOf(seat) === 0 ? "Your team" : "Opponents";
}
