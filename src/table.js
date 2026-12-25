import { chooseBotPlay } from "./bot.js";
import {
  SEATS,
  engineSeatFromScreen,
  explainIllegalPlay,
  isLegalPlay,
  partnerOf,
  playCard,
  screenSeat,
  startHand,
  startMatch,
  suitById,
  teamDoes,
  teamOf,
  teamTitle,
  viewForSeat,
} from "./engine.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function makeTableCode() {
  let code = "";
  for (let i = 0; i < 8; i += 1) {
    code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return code;
}

export function parseTableCode(raw) {
  if (!raw) return null;
  const code = String(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  return code.length >= 4 ? code : null;
}

export const MAX_NAME = 14;

export function cleanName(raw) {
  const name = String(raw ?? "")
    .replace(/[\p{C}\s]+/gu, " ")
    .trim();
  return [...name].slice(0, MAX_NAME).join("").trim();
}

export function createTable({ code, hostId }) {
  return {
    code,
    hostId,
    seats: [null, null, null, null],
    phase: "lobby",
    match: null,
    shownTrick: [],
    smash: null,
    message: "Sit a seat. Empty seats play as bots.",
  };
}

export function seatOf(table, playerId) {
  return table.seats.findIndex((seat) => seat && seat.id === playerId);
}

export function humanCount(table) {
  return table.seats.filter(Boolean).length;
}

function lobbyMessage(table) {
  const humans = humanCount(table);
  const bots = 4 - humans;
  return `${humans} seated, ${bots} bot${bots === 1 ? "" : "s"}. Deal when you are ready.`;
}

export function sit(table, playerId, seat, name) {
  if (!Number.isInteger(seat) || seat < 0 || seat > 3) {
    throw new Error("That seat is not on this table.");
  }
  if (table.phase === "playing" && seatOf(table, playerId) >= 0) {
    throw new Error("You cannot change seats after the deal.");
  }
  const taken = table.seats[seat];
  if (taken && taken.id !== playerId && !taken.away) {
    throw new Error("That seat is taken.");
  }
  const seats = table.seats.map((occupant) => (occupant && occupant.id === playerId ? null : occupant));
  seats[seat] = { id: playerId, name: cleanName(name) || "Friend" };
  return { ...table, seats, message: table.phase === "lobby" ? lobbyMessage({ ...table, seats }) : table.message };
}

export function rename(table, playerId, name) {
  const seat = seatOf(table, playerId);
  const next = cleanName(name);
  if (seat < 0 || !next) return table;
  const seats = [...table.seats];
  seats[seat] = { ...seats[seat], name: next };
  return { ...table, seats };
}

export function leave(table, playerId) {
  const seats = table.seats.map((occupant) => (occupant && occupant.id === playerId ? null : occupant));
  return {
    ...table,
    seats,
    message: table.phase === "lobby" ? lobbyMessage({ ...table, seats }) : table.message,
  };
}

/** An away player keeps the seat. A bot plays it until they are back. */
export function setAway(table, playerId, away) {
  const seat = seatOf(table, playerId);
  if (seat < 0 || Boolean(table.seats[seat].away) === away) return table;
  const seats = [...table.seats];
  seats[seat] = { ...seats[seat], away };
  return { ...table, seats };
}

/** Rebuilds a table saved as JSON, which drops the random source and the trick timer. */
export function restoreTable(saved) {
  const match = saved.match ? { ...saved.match, rng: Math.random } : null;
  return clearShownTrick({ ...saved, match });
}

export function deal(table, options = {}) {
  if (table.phase === "playing" && table.match?.hand?.status === "playing") {
    throw new Error("A hand is already in play.");
  }
  return {
    ...table,
    phase: "playing",
    match: startMatch(options),
    shownTrick: [],
    smash: null,
    message: "The hand is on.",
  };
}

export function nextHandAtTable(table) {
  if (!table.match || table.match.matchWinner !== null) {
    throw new Error("There is no next hand to deal.");
  }
  if (table.match.hand?.status !== "hand_over") {
    throw new Error("This hand is still being played.");
  }
  return {
    ...table,
    match: startHand(table.match),
    shownTrick: [],
    smash: null,
    message: "The next hand is on.",
  };
}

export function newMatchAtTable(table, options = {}) {
  return deal(
    {
      ...table,
      phase: "lobby",
      match: null,
      shownTrick: [],
      smash: null,
    },
    options,
  );
}

function applyPlay(table, seat, card) {
  const match = table.match;
  if (!match?.hand) throw new Error("No hand is in play.");
  if (table.shownTrick.length > 0) throw new Error("Wait for the trick to be covered.");
  const previousTrickCount = match.hand.completedTricks.length;
  const lanu = match.hand.lanu;
  const nextMatch = playCard(match, seat, card);
  const smash = card.suit === lanu ? { seat, rank: card.rank, suit: card.suit } : null;
  const trickJustFinished = nextMatch.hand.completedTricks.length > previousTrickCount;
  return {
    table: {
      ...table,
      match: nextMatch,
      smash,
      shownTrick: trickJustFinished
        ? nextMatch.hand.completedTricks[nextMatch.hand.completedTricks.length - 1].plays
        : [],
    },
    trickJustFinished,
  };
}

export function playAtTable(table, playerId, card) {
  const seat = seatOf(table, playerId);
  if (seat < 0) throw new Error("You are not seated.");
  const match = table.match;
  if (!match?.hand) throw new Error("No hand is in play.");
  if (!isLegalPlay(match.hand, seat, card)) {
    throw new Error(explainIllegalPlay(match.hand, seat, card));
  }
  return applyPlay(table, seat, card);
}

export function isBotTurn(table) {
  const hand = table.match?.hand;
  if (!hand || hand.status !== "playing") return false;
  if (table.shownTrick.length > 0) return false;
  const occupant = table.seats[hand.turn];
  return !occupant || Boolean(occupant.away);
}

export function playBot(table) {
  if (!isBotTurn(table)) throw new Error("It is not a bot seat's turn.");
  const seat = table.match.hand.turn;
  const card = chooseBotPlay(table.match.hand);
  return applyPlay(table, seat, card);
}

export function clearShownTrick(table) {
  return { ...table, shownTrick: [], smash: null };
}

/** The name to show for a seat: "You", the player's name, or the bot's position. Watchers see bots by number. */
export function seatName(seats, seat, mySeat) {
  if (seat === mySeat) return "You";
  if (seats[seat]) return seats[seat].name;
  return mySeat === null ? `Bot ${seat + 1}` : SEATS[screenSeat(seat, mySeat)].name;
}

export function partnerNames(seats, team, mySeat) {
  const first = teamOf(mySeat ?? 0) === team ? (mySeat ?? 0) : engineSeatFromScreen(1, mySeat ?? 0);
  return `${seatName(seats, first, mySeat)} and ${seatName(seats, partnerOf(first), mySeat)}`;
}

export function messageFor(table, playerId) {
  const seat = seatOf(table, playerId);
  const mySeat = seat >= 0 ? seat : null;
  const match = table.match;
  const hand = match?.hand;
  if (!hand) return table.message;
  if (match.matchWinner !== null && table.shownTrick.length === 0) {
    return `${teamDoes(match.matchWinner, "win", mySeat)} the match.`;
  }
  if (hand.status === "hand_over" && table.shownTrick.length === 0) {
    return `${teamDoes(hand.winner, "take", mySeat)} the hand, ${hand.teamTricks[hand.winner]} tricks to ${hand.teamTricks[1 - hand.winner]}.`;
  }
  if (table.shownTrick.length > 0) {
    const finished = hand.completedTricks[hand.completedTricks.length - 1];
    if (finished) {
      const winner = seatName(table.seats, finished.winner, mySeat);
      return `${winner === "You" ? "You win" : `${winner} wins`} the trick for ${teamTitle(finished.team, mySeat)}.`;
    }
  }
  if (hand.turn === mySeat) {
    const lanu = suitById(hand.lanu);
    if (hand.currentTrick.length === 0) {
      return `Your lead. Lanu is ${lanu.name}, and you may lead it.`;
    }
    return "Your turn.";
  }
  return `${seatName(table.seats, hand.turn, mySeat)} is playing.`;
}

export function snapshotFor(table, playerId) {
  const mySeat = seatOf(table, playerId);
  return {
    code: table.code,
    hostId: table.hostId,
    phase: table.phase,
    seats: table.seats.map((occupant) => (occupant ? { id: occupant.id, name: occupant.name, away: Boolean(occupant.away) } : null)),
    mySeat: mySeat >= 0 ? mySeat : null,
    match: viewForSeat(table.match, mySeat >= 0 ? mySeat : null),
    shownTrick: table.shownTrick.map((play) => ({
      seat: play.seat,
      card: { ...play.card },
    })),
    smash: table.smash ? { ...table.smash } : null,
    message: messageFor(table, playerId),
  };
}
