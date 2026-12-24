import {
  SEATS,
  TEAM_NAMES,
  explainIllegalPlay,
  isLegalPlay,
  legalPlays,
  playCard,
  startHand,
  startMatch,
  suitById,
} from "./engine.js";
import { chooseBotPlay } from "./bot.js";

const app = document.querySelector("#app");

const state = {
  match: null,
  message: "Deal a hand to begin.",
  busy: false,
  watchOnly: false,
  timer: null,
  shownTrick: [],
  smash: null,
};

function seatClass(seat) {
  return ["you", "left", "partner", "right"][seat];
}

function cardFace(card, lanu, extraClass = "") {
  const suit = suitById(card.suit);
  const face = document.createElement("div");
  face.className = `card locked ${suit.color}${card.suit === lanu ? " lanu" : ""}${extraClass ? ` ${extraClass}` : ""}`;
  face.setAttribute("aria-label", `${card.rank} of ${suit.name}`);
  face.innerHTML = `<span class="rank">${card.rank}</span><span class="suit">${suit.symbol}</span>`;
  return face;
}

function cardButton(card, { playable, lanu, onClick, disabled }) {
  const suit = suitById(card.suit);
  const button = document.createElement("button");
  button.type = "button";
  button.className = `card ${suit.color}${card.suit === lanu ? " lanu" : ""}`;
  button.disabled = Boolean(disabled);
  button.setAttribute("aria-label", `${card.rank} of ${suit.name}`);
  button.innerHTML = `<span class="rank">${card.rank}</span><span class="suit">${suit.symbol}</span>`;
  if (playable && onClick) button.addEventListener("click", onClick);
  return button;
}

function renderBacks(count) {
  const wrap = document.createElement("div");
  wrap.className = "backs";
  wrap.setAttribute("aria-label", `${count} cards`);
  const shown = Math.min(count, 7);
  for (let i = 0; i < shown; i += 1) {
    const back = document.createElement("div");
    back.className = "back";
    wrap.append(back);
  }
  if (count > shown) {
    const extra = document.createElement("span");
    extra.className = "back-count";
    extra.textContent = `${count}`;
    wrap.append(extra);
  }
  return wrap;
}

function teamWins(team, prize) {
  return team === 0 ? `Your team wins the ${prize}.` : `The opponents win the ${prize}.`;
}

function turnMessage(match) {
  const hand = match.hand;
  if (!hand) return "Deal a hand to begin.";
  if (match.matchWinner !== null) {
    return teamWins(match.matchWinner, "match");
  }
  if (hand.status === "hand_over") {
    const subject = hand.winner === 0 ? "Your team takes" : "The opponents take";
    return `${subject} the hand, ${hand.teamTricks[hand.winner]} tricks to ${hand.teamTricks[1 - hand.winner]}.`;
  }
  if (hand.turn === 0 && !state.watchOnly) {
    const lanu = suitById(hand.lanu);
    if (hand.currentTrick.length === 0) {
      return `Your lead. Lanu is ${lanu.name}, and you may lead it.`;
    }
    return "Your turn.";
  }
  const name = SEATS[hand.turn].name;
  return name === "You" ? "You are playing." : `${name} is playing.`;
}

function visibleTrick(hand) {
  if (state.shownTrick.length > 0) return state.shownTrick;
  return hand.currentTrick;
}

function collectedTricks(hand) {
  if (state.shownTrick.length > 0) return hand.completedTricks.slice(0, -1);
  return hand.completedTricks;
}

function renderWonTricks(hand, seat) {
  const won = collectedTricks(hand).filter((trick) => trick.winner === seat);
  const pile = document.createElement("div");
  pile.className = "won-tricks";
  pile.setAttribute("aria-label", `${SEATS[seat].name} has won ${won.length} ${won.length === 1 ? "trick" : "tricks"}`);

  if (won.length === 0) return pile;

  for (const trick of won) {
    const stack = document.createElement("div");
    stack.className = "won-trick";
    stack.title = trick.plays
      .map((play) => `${play.card.rank} of ${suitById(play.card.suit).name}`)
      .join(", ");
    stack.setAttribute("aria-label", "Covered trick");
    for (let i = 0; i < trick.plays.length; i += 1) {
      const back = document.createElement("div");
      back.className = "back covered";
      back.style.setProperty("--cover", String(i));
      stack.append(back);
    }
    pile.append(stack);
  }
  return pile;
}

function render() {
  const match = state.match;
  app.innerHTML = "";

  const shell = document.createElement("div");
  shell.className = "shell";

  const topbar = document.createElement("header");
  topbar.className = "topbar";
  topbar.innerHTML = `
    <div>
      <h1>Talamu</h1>
      <p class="subtitle">Four players, two teams. The random lanu suit beats every other card.</p>
    </div>
  `;

  const lanuBanner = document.createElement("div");
  lanuBanner.className = "lanu-banner";
  if (match?.hand) {
    const lanu = suitById(match.hand.lanu);
    lanuBanner.innerHTML = `
      <span>Lanu</span>
      <strong class="${lanu.color}">${lanu.symbol} ${lanu.name}</strong>
      <span>Priority suit — lanu may be led</span>
    `;
  } else {
    lanuBanner.innerHTML = `<span>Lanu</span><strong>Waiting for the deal</strong>`;
  }
  topbar.append(lanuBanner);
  shell.append(topbar);

  const message = document.createElement("p");
  message.className = "message";
  message.textContent = state.message;
  shell.append(message);

  const table = document.createElement("section");
  table.className = "table";
  table.setAttribute("aria-label", "Talamu table");

  if (match?.hand) {
    for (const seat of SEATS) {
      const seatEl = document.createElement("div");
      seatEl.className = `seat ${seatClass(seat.id)}`;

      const name = document.createElement("div");
      const waiting = match.hand.status === "playing" && match.hand.turn === seat.id && state.shownTrick.length === 0;
      name.className = `seat-name${waiting ? " active" : ""}`;
      name.innerHTML = `<span>${seat.name}</span><span class="team-pill">${TEAM_NAMES[seat.team]}</span>`;
      const pile = renderWonTricks(match.hand, seat.id);
      let cards;
      if (seat.id === 0 && !state.watchOnly) {
        cards = document.createElement("div");
        cards.className = "hand";
        const legal = new Set(
          legalPlays(match.hand, 0).map((card) => `${card.rank}${card.suit}`),
        );
        for (const card of match.hand.hands[0]) {
          const playable =
            match.hand.status === "playing" &&
            match.hand.turn === 0 &&
            !state.busy &&
            state.shownTrick.length === 0;
          cards.append(
            cardButton(card, {
              playable,
              lanu: match.hand.lanu,
              disabled: !playable || !legal.has(`${card.rank}${card.suit}`),
              onClick: () => onHumanPlay(card),
            }),
          );
        }
      } else {
        cards = renderBacks(match.hand.hands[seat.id].length);
      }

      if (seat.id === 0 || seat.id === 2) {
        if (seat.id === 0) seatEl.append(pile, name, cards);
        else seatEl.append(name, cards, pile);
      } else {
        const row = document.createElement("div");
        row.className = "seat-row";
        if (seat.id === 1) row.append(cards, pile);
        else row.append(pile, cards);
        seatEl.append(name, row);
      }
      table.append(seatEl);
    }

    const trick = document.createElement("div");
    trick.className = "trick";
    let smashShown = false;
    for (const play of visibleTrick(match.hand)) {
      const slot = document.createElement("div");
      slot.className = `played ${seatClass(play.seat)}`;
      const smash = isSmashPlay(play);
      slot.append(cardFace(play.card, match.hand.lanu, smash ? "smash" : ""));
      if (smash) smashShown = true;
      trick.append(slot);
    }
    table.append(trick);
    if (smashShown) table.classList.add("smash-hit");

    if (match.hand.status === "hand_over" && state.shownTrick.length === 0) {
      const overlay = document.createElement("div");
      overlay.className = "overlay";
      const dialog = document.createElement("div");
      dialog.className = "dialog";
      const title =
        match.matchWinner !== null
          ? teamWins(match.matchWinner, "match").replace(/\.$/, "")
          : teamWins(match.hand.winner, "hand").replace(/\.$/, "");
      dialog.innerHTML = `<h2>${title}</h2><p>${state.message}</p>`;
      const again = document.createElement("button");
      again.type = "button";
      again.textContent = match.matchWinner !== null ? "New match" : "Next hand";
      again.addEventListener("click", () => {
        if (match.matchWinner !== null) newMatch(state.watchOnly);
        else nextHand();
      });
      dialog.append(again);
      overlay.append(dialog);
      table.append(overlay);
    }
  }

  if (!match?.hand) {
    const prompt = document.createElement("p");
    prompt.className = "table-prompt";
    prompt.textContent = "Choose Play with bots to deal the first hand.";
    table.append(prompt);
  }

  shell.append(table);

  const scores = document.createElement("div");
  scores.className = "scoreboard";
  const tricks = match?.hand?.teamTricks ?? [0, 0];
  const handsWon = match?.handsWon ?? [0, 0];
  for (const team of [0, 1]) {
    const score = document.createElement("div");
    score.className = "score";
    score.innerHTML = `
      <div>${TEAM_NAMES[team]} · partners ${team === 0 ? "You and Partner" : "Left and Right"}</div>
      <strong>${tricks[team]} ${tricks[team] === 1 ? "trick" : "tricks"}</strong>
      <div>${handsWon[team]} hands · first to 7 tricks wins the hand, first to 3 hands wins the match</div>
    `;
    scores.append(score);
  }
  shell.append(scores);

  const actions = document.createElement("div");
  actions.className = "actions";
  const play = document.createElement("button");
  play.type = "button";
  play.textContent = "Play with bots";
  play.addEventListener("click", () => newMatch(false));
  const watch = document.createElement("button");
  watch.type = "button";
  watch.className = "secondary";
  watch.textContent = "Watch four bots";
  watch.addEventListener("click", () => newMatch(true));
  actions.append(play, watch);
  shell.append(actions);

  const rules = document.createElement("section");
  rules.className = "rules";
  rules.innerHTML = `
    <h2>How this table plays</h2>
    <ul>
      <li>Four players, partners sitting opposite: You with Partner, Left with Right.</li>
      <li>The deck is shuffled and each player gets 13 cards: 2 through 10, jack, queen, king, ace.</li>
      <li>One suit is chosen at random. That lanu is the priority suit and beats every other suit.</li>
      <li>Follow the led suit if you can. If you cannot, play any card, including lanu.</li>
      <li>The highest lanu wins the trick. If nobody played lanu, the highest card of the suit led wins. Ace is high.</li>
      <li>Lanu may be led, and a lanu card beats every card of the other suits.</li>
      <li>A lanu card smashes onto the table when it is played.</li>
      <li>Each won trick is covered and stacked. Those stacks sit side by side in front of the player who won them.</li>
      <li>The hand ends as soon as a team takes 7 tricks.</li>
    </ul>
  `;
  shell.append(rules);

  app.append(shell);
  state.smash = null;
}

function clearTimer() {
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
}

function noteLanuPlay(seat, card, lanu) {
  state.smash = card.suit === lanu ? { seat, rank: card.rank, suit: card.suit } : null;
}

function isSmashPlay(play) {
  const smash = state.smash;
  return Boolean(
    smash &&
      smash.seat === play.seat &&
      smash.rank === play.card.rank &&
      smash.suit === play.card.suit,
  );
}

function afterPlay(previousTrickCount) {
  const hand = state.match.hand;
  const trickJustFinished = hand.completedTricks.length > previousTrickCount;
  if (trickJustFinished) {
    const finished = hand.completedTricks[hand.completedTricks.length - 1];
    state.shownTrick = finished.plays;
    state.busy = true;
    const winner = SEATS[finished.winner].name;
    state.message = `${winner === "You" ? "You win" : `${winner} wins`} the trick for ${TEAM_NAMES[finished.team]}.`;
    render();
    state.timer = setTimeout(() => {
      state.shownTrick = [];
      state.message = turnMessage(state.match);
      if (state.match.hand.status !== "playing") {
        state.busy = false;
        render();
        return;
      }
      scheduleBots();
    }, 1100);
    return;
  }
  state.message = turnMessage(state.match);
  scheduleBots();
}

function scheduleBots() {
  clearTimer();
  const hand = state.match?.hand;
  if (!hand || hand.status !== "playing") {
    state.busy = false;
    if (state.match) state.message = turnMessage(state.match);
    render();
    return;
  }
  const humanTurn = hand.turn === 0 && !state.watchOnly;
  if (humanTurn) {
    state.busy = false;
    state.message = turnMessage(state.match);
    render();
    return;
  }
  state.busy = true;
  state.message = turnMessage(state.match);
  render();
  state.timer = setTimeout(() => {
    try {
      const previousTrickCount = state.match.hand.completedTricks.length;
      const seat = state.match.hand.turn;
      const lanu = state.match.hand.lanu;
      const card = chooseBotPlay(state.match.hand);
      state.match = playCard(state.match, seat, card);
      noteLanuPlay(seat, card, lanu);
      afterPlay(previousTrickCount);
    } catch (error) {
      state.busy = false;
      state.message = error.message;
      render();
    }
  }, 650);
}

function onHumanPlay(card) {
  const hand = state.match?.hand;
  if (!hand || state.busy || state.watchOnly || state.shownTrick.length > 0) return;
  if (!isLegalPlay(hand, 0, card)) {
    state.message = explainIllegalPlay(hand, 0, card);
    render();
    return;
  }
  const previousTrickCount = hand.completedTricks.length;
  state.match = playCard(state.match, 0, card);
  noteLanuPlay(0, card, hand.lanu);
  afterPlay(previousTrickCount);
}

function newMatch(watchOnly) {
  clearTimer();
  state.watchOnly = watchOnly;
  state.shownTrick = [];
  state.smash = null;
  state.match = startMatch();
  state.message = turnMessage(state.match);
  state.busy = false;
  render();
  scheduleBots();
}

function nextHand() {
  clearTimer();
  state.shownTrick = [];
  state.smash = null;
  state.match = startHand(state.match);
  state.message = turnMessage(state.match);
  state.busy = false;
  render();
  scheduleBots();
}

render();
