import {
  SEATS,
  cardCount,
  engineSeatFromScreen,
  explainIllegalPlay,
  isLegalPlay,
  legalPlays,
  screenSeat,
  suitById,
  teamDoes,
  teamTitle,
} from "./engine.js";
import {
  forgetHostedTable,
  loadHostedTable,
  localPlayerId,
  openTableNetwork,
  saveHostedTable,
} from "./net.js";
import {
  MAX_NAME,
  cleanName,
  clearShownTrick,
  createTable,
  deal,
  isBotTurn,
  leave,
  makeTableCode,
  newMatchAtTable,
  nextHandAtTable,
  parseTableCode,
  partnerNames,
  playAtTable,
  playBot,
  rename,
  restoreTable,
  seatName,
  setAway,
  sit,
  snapshotFor,
} from "./table.js";

const app = document.querySelector("#app");

const state = {
  mode: "solo",
  role: null,
  playerId: "solo",
  table: null,
  snapshot: null,
  watchOnly: false,
  busy: false,
  timer: null,
  net: null,
  code: null,
  netStatus: "",
  copyNote: "",
  playerName: loadName(),
  naming: null,
};

function loadName() {
  try {
    return cleanName(localStorage.getItem("talamu-name"));
  } catch {
    return "";
  }
}

function saveName(name) {
  state.playerName = name;
  try {
    localStorage.setItem("talamu-name", name);
  } catch {
    /* Private browsing can refuse storage. The name still works for this visit. */
  }
}

function askName(naming) {
  state.naming = naming;
  render();
}

/** Opens or joins a table, once we know what to call the player. */
function enterTable(code, isNew) {
  if (state.playerName) {
    openSharedTable(code, isNew);
    return;
  }
  askName({
    note: "Your friends will see this name at the table.",
    action: isNew ? "Open table" : "Join table",
    onSave: () => openSharedTable(code, isNew),
    onBack: clearTableParam,
  });
}

function changeName() {
  askName({
    note: "Everyone at the table will see the new name.",
    action: "Save name",
    onSave: () => {
      if (isSharedHost()) {
        state.table = rename(state.table, state.playerId, state.playerName);
        publish();
        return;
      }
      state.net?.send({ type: "name", name: state.playerName });
      render();
    },
    onBack: () => {},
  });
}

function closeNet() {
  try {
    state.net?.close();
  } catch {
    /* ignore */
  }
  state.net = null;
}

function clearTimer() {
  if (state.timer) {
    window.clearTimeout(state.timer);
    state.timer = null;
  }
}

function isSharedHost() {
  return state.mode === "table" && state.role === "host";
}

function isGuest() {
  return state.mode === "table" && state.role === "guest";
}

function currentSnap() {
  if (isGuest()) return state.snapshot;
  if (state.table) return snapshotFor(state.table, state.playerId);
  return null;
}

function mySeatOf(snap) {
  return snap?.mySeat ?? null;
}

function turnMessage(snap) {
  const match = snap?.match;
  const mySeat = mySeatOf(snap);
  const hand = match?.hand;
  if (!hand) return snap?.message || "Deal a hand to begin.";
  if (match.matchWinner !== null) {
    return `${teamDoes(match.matchWinner, "win", mySeat ?? 0)} the match.`;
  }
  if (hand.status === "hand_over") {
    const subject = teamDoes(hand.winner, "take", mySeat ?? 0);
    return `${subject} the hand, ${hand.teamTricks[hand.winner]} tricks to ${hand.teamTricks[1 - hand.winner]}.`;
  }
  if (mySeat !== null && hand.turn === mySeat && !state.watchOnly) {
    const lanu = suitById(hand.lanu);
    if (hand.currentTrick.length === 0) {
      return `Your lead. Lanu is ${lanu.name}, and you may lead it.`;
    }
    return "Your turn.";
  }
  return `${seatName(snap.seats, hand.turn, mySeat)} is playing.`;
}

function visibleTrick(hand, snap) {
  if (snap?.shownTrick?.length > 0) return snap.shownTrick;
  return hand.currentTrick;
}

function collectedTricks(hand, snap) {
  if (snap?.shownTrick?.length > 0) return hand.completedTricks.slice(0, -1);
  return hand.completedTricks;
}

function seatClass(screen) {
  return ["you", "left", "partner", "right"][screen];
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

function renderWonTricks(hand, engineSeat, snap) {
  const won = collectedTricks(hand, snap).filter((trick) => trick.winner === engineSeat);
  const pile = document.createElement("div");
  pile.className = "won-tricks";
  const name = seatName(snap.seats, engineSeat, mySeatOf(snap));
  pile.setAttribute(
    "aria-label",
    `${name} has won ${won.length} ${won.length === 1 ? "trick" : "tricks"}`,
  );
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

function isSmashPlay(play, smash) {
  return Boolean(
    smash &&
      smash.seat === play.seat &&
      smash.rank === play.card.rank &&
      smash.suit === play.card.suit,
  );
}

function tableLink(code) {
  const url = new URL(window.location.href);
  url.hash = "";
  url.search = "";
  url.searchParams.set("table", code);
  return url.toString();
}

function clearTableParam() {
  const url = new URL(window.location.href);
  url.searchParams.delete("table");
  const search = url.searchParams.toString();
  history.replaceState({}, "", `${url.pathname}${search ? `?${search}` : ""}`);
}

function publish() {
  if (isSharedHost() && state.net && state.table) {
    saveHostedTable(state.code, { token: state.token, table: state.table });
    const ids = new Set([state.playerId, ...state.table.seats.filter(Boolean).map((seat) => seat.id)]);
    for (const occupant of state.table.seats) {
      if (occupant) ids.add(occupant.id);
    }
    for (const id of state.knownPlayers ?? []) ids.add(id);
    for (const id of ids) {
      if (id === state.playerId) continue;
      state.net.send({ type: "state", to: id, snapshot: snapshotFor(state.table, id) });
    }
  }
  render();
}

function rememberPlayer(id) {
  if (!id) return;
  if (!state.knownPlayers) state.knownPlayers = new Set();
  state.knownPlayers.add(id);
}

async function copyLink() {
  if (!state.code) return;
  const link = tableLink(state.code);
  try {
    await navigator.clipboard.writeText(link);
    state.copyNote = "Link copied.";
  } catch {
    state.copyNote = link;
  }
  render();
}

function leaveSharedTable() {
  clearTimer();
  if (isSharedHost()) forgetHostedTable(state.code);
  closeNet();
  clearTableParam();
  state.mode = "solo";
  state.role = null;
  state.playerId = "solo";
  state.table = null;
  state.snapshot = null;
  state.code = null;
  state.netStatus = "";
  state.copyNote = "";
  state.knownPlayers = new Set();
  state.busy = false;
  state.watchOnly = false;
  render();
}

/** Moves the hand on after someone leaves or returns, without cutting short a shown trick. */
function resumeTable() {
  if (state.table.phase === "playing" && state.table.shownTrick.length === 0) scheduleBots();
  else publish();
}

function onNetMessage(msg) {
  if (msg.type === "state" && isGuest()) {
    const key = JSON.stringify(msg.snapshot);
    if (state.snapshotKey === key) return;
    state.snapshotKey = key;
    state.snapshot = msg.snapshot;
    render();
    return;
  }
  if (msg.type === "error" && isGuest()) {
    if (state.snapshot) state.snapshot = { ...state.snapshot, message: msg.message };
    else state.netStatus = msg.message;
    render();
    return;
  }
  if (!isSharedHost() || !state.table) return;
  if (msg.type === "hello") {
    rememberPlayer(msg.from);
    const back = setAway(state.table, msg.from, false);
    if (back !== state.table) {
      state.table = back;
      resumeTable();
    } else {
      state.net.send({ type: "state", to: msg.from, snapshot: snapshotFor(state.table, msg.from) });
    }
    return;
  }
  if (msg.type === "host-here") return;
  if (msg.type === "sit") {
    rememberPlayer(msg.from);
    try {
      state.table = sit(state.table, msg.from, msg.seat, msg.name);
      publish();
    } catch (error) {
      state.net.send({ type: "error", to: msg.from, message: error.message });
    }
    return;
  }
  if (msg.type === "name") {
    state.table = rename(state.table, msg.from, msg.name);
    publish();
    return;
  }
  if (msg.type === "play") {
    try {
      const result = playAtTable(state.table, msg.from, msg.card);
      state.table = result.table;
      afterPlay(result.trickJustFinished);
    } catch (error) {
      state.net.send({ type: "error", to: msg.from, message: error.message });
    }
    return;
  }
  if (msg.type === "disconnect" || msg.type === "leave") {
    state.table = msg.type === "leave" ? leave(state.table, msg.from) : setAway(state.table, msg.from, true);
    state.knownPlayers.delete(msg.from);
    resumeTable();
  }
}

function openSharedTable(code, isNew) {
  clearTimer();
  closeNet();
  const saved = isNew ? null : loadHostedTable(code);
  const host = isNew || Boolean(saved);
  state.mode = "table";
  state.role = host ? "host" : "guest";
  state.playerId = localPlayerId();
  state.code = code;
  state.token = saved?.token ?? Math.random().toString(36).slice(2, 12);
  state.table = null;
  state.snapshot = null;
  state.snapshotKey = null;
  state.watchOnly = false;
  state.busy = false;
  state.copyNote = "";
  state.knownPlayers = new Set();
  if (saved) {
    state.table = restoreTable(saved.table);
  } else if (host) {
    state.table = sit(createTable({ code, hostId: state.playerId }), state.playerId, 0, state.playerName);
  }
  history.replaceState({}, "", tableLink(code));
  state.net = openTableNetwork({
    code,
    playerId: state.playerId,
    host,
    token: state.token,
    onMessage: onNetMessage,
    onStatus: (text) => {
      if (state.netStatus === text) return;
      state.netStatus = text;
      render();
    },
  });
  if (host) resumeTable();
  else render();
  if (saved) window.setTimeout(() => coverMissingPlayers(state.net), 20000);
}

/** After the host reloads, friends get time to reconnect before bots cover them. */
function coverMissingPlayers(net) {
  if (!net || state.net !== net || !state.table) return;
  let table = state.table;
  for (const occupant of table.seats) {
    if (occupant && occupant.id !== state.playerId && !state.knownPlayers.has(occupant.id)) {
      table = setAway(table, occupant.id, true);
    }
  }
  if (table === state.table) return;
  state.table = table;
  resumeTable();
}

function hostDeal() {
  if (!isSharedHost() || !state.table) return;
  try {
    state.table = deal(state.table);
    state.table.message = turnMessage(snapshotFor(state.table, state.playerId));
    state.busy = false;
    scheduleBots();
  } catch (error) {
    state.table.message = error.message;
    publish();
  }
}

function afterPlay(trickJustFinished) {
  const snap = snapshotFor(state.table, state.playerId);
  const mySeat = mySeatOf(snap);
  if (trickJustFinished) {
    const finished = state.table.match.hand.completedTricks.at(-1);
    const winner = seatName(snap.seats, finished.winner, mySeat);
    state.table.message = `${winner === "You" ? "You win" : `${winner} wins`} the trick for ${teamTitle(finished.team, mySeat ?? 0)}.`;
    state.busy = true;
    publish();
    state.timer = window.setTimeout(() => {
      state.table = clearShownTrick(state.table);
      if (state.table.match.hand.status !== "playing") {
        state.busy = false;
        state.table.message = turnMessage(snapshotFor(state.table, state.playerId));
        publish();
        return;
      }
      scheduleBots();
    }, 1100);
    return;
  }
  state.table.message = turnMessage(snapshotFor(state.table, state.playerId));
  scheduleBots();
}

function scheduleBots() {
  clearTimer();
  if (!state.table || isGuest()) {
    render();
    return;
  }
  const hand = state.table.match?.hand;
  if (!hand || hand.status !== "playing") {
    state.busy = false;
    state.table.message = turnMessage(snapshotFor(state.table, state.playerId));
    publish();
    return;
  }
  if (state.table.shownTrick.length > 0) {
    publish();
    return;
  }
  if (!isBotTurn(state.table)) {
    state.busy = false;
    state.table.message = turnMessage(snapshotFor(state.table, state.playerId));
    publish();
    return;
  }
  state.busy = true;
  state.table.message = turnMessage(snapshotFor(state.table, state.playerId));
  publish();
  state.timer = window.setTimeout(() => {
    try {
      const result = playBot(state.table);
      state.table = result.table;
      afterPlay(result.trickJustFinished);
    } catch (error) {
      state.busy = false;
      state.table.message = error.message;
      publish();
    }
  }, 650);
}

function onHumanPlay(card) {
  const snap = currentSnap();
  const match = snap?.match;
  const mySeat = mySeatOf(snap);
  const hand = match?.hand;
  if (!hand || mySeat === null || state.watchOnly) return;
  if (snap.shownTrick?.length > 0) return;
  if (isGuest()) {
    if (!isLegalPlay(hand, mySeat, card)) {
      state.snapshot = { ...snap, message: explainIllegalPlay(hand, mySeat, card) };
      render();
      return;
    }
    state.net?.send({ type: "play", card });
    return;
  }
  if (state.busy) return;
  try {
    const result = playAtTable(state.table, state.playerId, card);
    state.table = result.table;
    afterPlay(result.trickJustFinished);
  } catch (error) {
    state.table.message = error.message;
    publish();
  }
}

function onSit(seat) {
  if (isGuest()) {
    state.net?.send({ type: "sit", seat, name: state.playerName });
    return;
  }
  if (!state.table || state.table.phase !== "lobby") return;
  try {
    state.table = sit(state.table, state.playerId, seat, state.playerName);
    publish();
  } catch (error) {
    state.table.message = error.message;
    publish();
  }
}

function newMatch(watchOnly) {
  clearTimer();
  closeNet();
  clearTableParam();
  state.mode = "solo";
  state.role = "host";
  state.playerId = "solo";
  state.watchOnly = watchOnly;
  state.snapshot = null;
  state.code = null;
  state.netStatus = "";
  state.copyNote = "";
  state.knownPlayers = new Set();
  state.busy = false;
  state.table = createTable({ code: null, hostId: "solo" });
  if (!watchOnly) state.table = sit(state.table, "solo", 0, "You");
  state.table = deal(state.table);
  state.table.message = turnMessage(snapshotFor(state.table, "solo"));
  scheduleBots();
}

function nextHand() {
  if (isGuest() || !state.table) return;
  clearTimer();
  try {
    if (state.table.match?.matchWinner !== null) {
      state.table = newMatchAtTable(state.table);
    } else {
      state.table = nextHandAtTable(state.table);
    }
    state.table.message = turnMessage(snapshotFor(state.table, state.playerId));
    state.busy = false;
    scheduleBots();
  } catch (error) {
    state.table.message = error.message;
    publish();
  }
}

function renderLobby(tableEl, snap) {
  const seats = snap?.seats ?? [null, null, null, null];
  const mySeat = mySeatOf(snap);
  const grid = document.createElement("div");
  grid.className = "lobby";
  const title = document.createElement("p");
  title.className = "lobby-lead";
  title.textContent = state.code
    ? "Partners sit under the same team. Empty seats play as bots."
    : "Choose Play with friends to open a table.";
  grid.append(title);
  const slots = document.createElement("div");
  slots.className = "lobby-grid";
  for (const team of [0, 1]) {
    const heading = document.createElement("h2");
    heading.className = "team-heading";
    heading.textContent = mySeat === null ? `Team ${team + 1}` : teamTitle(team, mySeat);
    slots.append(heading);
  }
  for (const seat of SEATS) {
    const slot = document.createElement("div");
    slot.className = `seat-slot ${seatClass(seat.id)}`;
    const occupant = seats[seat.id];
    const mine = occupant && occupant.id === state.playerId;
    const label = document.createElement("div");
    label.className = "seat-name";
    label.append(nameTag(occupant?.name ?? "Open seat", !occupant ? "Bot" : mine ? "You" : occupant.away ? "Away" : ""));
    slot.append(label);
    const action = document.createElement("button");
    action.type = "button";
    if (occupant && !mine && !occupant.away) {
      action.disabled = true;
      action.textContent = "Taken";
    } else if (mine) {
      action.className = "secondary";
      action.textContent = "Your seat";
      action.disabled = true;
    } else {
      action.textContent = "Sit here";
      action.addEventListener("click", () => onSit(seat.id));
    }
    slot.append(action);
    slots.append(slot);
  }
  grid.append(slots);
  if (mySeat !== null) {
    const note = document.createElement("p");
    note.className = "lobby-note";
    note.textContent = "The table turns so your seat is at the bottom once the hand is dealt.";
    grid.append(note);
  }
  tableEl.append(grid);
}

function nameTag(name, pill) {
  const tag = document.createDocumentFragment();
  const nameEl = document.createElement("span");
  nameEl.className = "player-name";
  nameEl.textContent = name;
  tag.append(nameEl);
  if (pill) {
    const pillEl = document.createElement("span");
    pillEl.className = "team-pill";
    pillEl.textContent = pill;
    tag.append(pillEl);
  }
  return tag;
}

function renderNameForm() {
  // The table keeps updating behind the form, and redrawing it would wipe what is being typed.
  if (app.querySelector(".name-form")) return;
  const naming = state.naming;
  app.innerHTML = `
    <div class="shell">
      <h1>Talamu</h1>
      <form class="name-form" novalidate>
        <label for="player-name">What is your name?</label>
        <input id="player-name" type="text" maxlength="${MAX_NAME}" autocomplete="nickname" autocapitalize="words" spellcheck="false" enterkeyhint="done" aria-describedby="name-note" />
        <p id="name-note" role="status">${naming.note}</p>
        <div class="actions">
          <button type="submit">${naming.action}</button>
          <button type="button" class="secondary">Back</button>
        </div>
      </form>
    </div>
  `;
  const form = app.querySelector("form");
  const input = form.querySelector("input");
  input.value = state.playerName;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = cleanName(input.value);
    if (!name) {
      form.querySelector("#name-note").textContent = "Enter your name first.";
      input.focus();
      return;
    }
    saveName(name);
    state.naming = null;
    naming.onSave();
  });
  form.querySelector(".secondary").addEventListener("click", () => {
    state.naming = null;
    naming.onBack();
    render();
  });
  input.focus();
}

function render() {
  if (state.naming) {
    renderNameForm();
    return;
  }
  const snap = currentSnap();
  const match = snap?.match;
  const mySeat = mySeatOf(snap);
  const origin = mySeat ?? 0;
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
  } else if (state.code) {
    lanuBanner.innerHTML = `<span>Table</span><strong>${state.code}</strong><span>${isGuest() ? "Shared table" : "Keep this tab open"}</span>`;
  } else {
    lanuBanner.innerHTML = `<span>Lanu</span><strong>Waiting for the deal</strong>`;
  }
  topbar.append(lanuBanner);
  shell.append(topbar);

  const message = document.createElement("p");
  message.className = "message";
  message.textContent = snap?.message || state.netStatus || "Deal a hand to begin.";
  shell.append(message);

  if (state.netStatus && snap?.message && state.netStatus !== snap.message) {
    const net = document.createElement("p");
    net.className = "net-status";
    net.textContent = state.netStatus;
    shell.append(net);
  }

  const table = document.createElement("section");
  table.className = "table";
  table.setAttribute("aria-label", "Talamu table");

  if (match?.hand) {
    for (const screen of [0, 1, 2, 3]) {
      const engine = engineSeatFromScreen(screen, origin);
      const seatEl = document.createElement("div");
      seatEl.className = `seat ${seatClass(screen)}`;
      const occupant = snap.seats?.[engine];
      const waiting =
        match.hand.status === "playing" && match.hand.turn === engine && (!snap.shownTrick || snap.shownTrick.length === 0);
      const name = document.createElement("div");
      name.className = `seat-name${waiting ? " active" : ""}`;
      const who = !occupant ? "Bot · " : occupant.away ? "Away, bot playing · " : "";
      const side = screen === 2 && mySeat !== null ? "Your partner" : teamTitle(SEATS[engine].team, origin);
      name.append(nameTag(seatName(snap.seats, engine, mySeat), `${who}${side}`));
      const pile = renderWonTricks(match.hand, engine, snap);
      let cards;
      if (screen === 0 && mySeat !== null && !state.watchOnly) {
        cards = document.createElement("div");
        cards.className = "hand";
        const legal = new Set(legalPlays(match.hand, mySeat).map((card) => `${card.rank}${card.suit}`));
        const playable =
          match.hand.status === "playing" &&
          match.hand.turn === mySeat &&
          !state.busy &&
          (!snap.shownTrick || snap.shownTrick.length === 0);
        for (const card of match.hand.hands[mySeat]) {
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
        cards = renderBacks(cardCount(match.hand, engine));
      }

      if (screen === 0 || screen === 2) {
        if (screen === 0) seatEl.append(pile, name, cards);
        else seatEl.append(name, cards, pile);
      } else {
        const row = document.createElement("div");
        row.className = "seat-row";
        if (screen === 1) row.append(cards, pile);
        else row.append(pile, cards);
        seatEl.append(name, row);
      }
      table.append(seatEl);
    }

    const trick = document.createElement("div");
    trick.className = "trick";
    let smashShown = false;
    for (const play of visibleTrick(match.hand, snap)) {
      const slot = document.createElement("div");
      slot.className = `played ${seatClass(screenSeat(play.seat, origin))}`;
      const smash = isSmashPlay(play, snap.smash);
      slot.append(cardFace(play.card, match.hand.lanu, smash ? "smash" : ""));
      if (smash) smashShown = true;
      trick.append(slot);
    }
    table.append(trick);
    if (smashShown) table.classList.add("smash-hit");

    if (match.hand.status === "hand_over" && (!snap.shownTrick || snap.shownTrick.length === 0)) {
      const overlay = document.createElement("div");
      overlay.className = "overlay";
      const dialog = document.createElement("div");
      dialog.className = "dialog";
      const title =
        match.matchWinner !== null
          ? `${teamDoes(match.matchWinner, "win", origin)} the match`
          : `${teamDoes(match.hand.winner, "win", origin)} the hand`;
      dialog.innerHTML = `<h2>${title}</h2><p>${snap.message || turnMessage(snap)}</p>`;
      if (isGuest()) {
        const wait = document.createElement("p");
        wait.textContent = "Waiting for the host to deal.";
        dialog.append(wait);
      } else {
        const again = document.createElement("button");
        again.type = "button";
        again.textContent = match.matchWinner !== null ? "New match" : "Next hand";
        again.addEventListener("click", () => nextHand());
        dialog.append(again);
      }
      overlay.append(dialog);
      table.append(overlay);
    }
  } else if (isGuest() && !snap) {
    const prompt = document.createElement("p");
    prompt.className = "table-prompt";
    prompt.textContent = `Looking for table ${state.code}. You will join as soon as the host is there. If this is an old link, start a new table.`;
    table.append(prompt);
  } else if (state.mode === "table" || snap?.phase === "lobby") {
    renderLobby(table, snap);
  } else {
    const prompt = document.createElement("p");
    prompt.className = "table-prompt";
    prompt.textContent = "Choose Play with bots, or Play with friends to share a table.";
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
      <div class="partners"></div>
      <strong>${tricks[team]} ${tricks[team] === 1 ? "trick" : "tricks"}</strong>
      <div>${handsWon[team]} hands · first to 7 tricks wins the hand, first to 3 hands wins the match</div>
    `;
    const seats = snap?.seats ?? [null, null, null, null];
    score.querySelector(".partners").textContent = `${teamTitle(team, origin)} · ${partnerNames(seats, team, mySeat)}`;
    scores.append(score);
  }
  shell.append(scores);

  const actions = document.createElement("div");
  actions.className = "actions";

  if (state.mode === "table") {
    const first = document.createElement("button");
    first.type = "button";
    if (isGuest() && !snap) {
      first.textContent = "Start a new table";
      first.addEventListener("click", () => enterTable(makeTableCode(), true));
    } else {
      first.textContent = state.copyNote === "Link copied." ? "Link copied" : "Copy link";
      first.addEventListener("click", () => copyLink());
    }
    actions.append(first);
    if (isSharedHost() && (!match?.hand || snap?.phase === "lobby")) {
      const dealBtn = document.createElement("button");
      dealBtn.type = "button";
      dealBtn.textContent = "Deal";
      dealBtn.addEventListener("click", () => hostDeal());
      actions.append(dealBtn);
    }
    if (snap && !match?.hand) {
      const nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "secondary";
      nameBtn.textContent = "Change name";
      nameBtn.addEventListener("click", () => changeName());
      actions.append(nameBtn);
    }
    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "secondary";
    leaveBtn.textContent = "Leave table";
    leaveBtn.addEventListener("click", () => leaveSharedTable());
    actions.append(leaveBtn);
  } else {
    const play = document.createElement("button");
    play.type = "button";
    play.textContent = "Play with bots";
    play.addEventListener("click", () => newMatch(false));
    const friends = document.createElement("button");
    friends.type = "button";
    friends.textContent = "Play with friends";
    friends.addEventListener("click", () => enterTable(makeTableCode(), true));
    const watch = document.createElement("button");
    watch.type = "button";
    watch.className = "secondary";
    watch.textContent = "Watch four bots";
    watch.addEventListener("click", () => newMatch(true));
    actions.append(play, friends, watch);
  }
  // Before the deal the empty table fills a phone screen, so the buttons go above it.
  const placeAction = (el) => (match?.hand ? shell.append(el) : table.before(el));
  if (!match?.hand) actions.classList.add("before-deal");
  placeAction(actions);

  if (state.copyNote && state.copyNote !== "Link copied.") {
    const copied = document.createElement("p");
    copied.className = "copy-fallback";
    copied.textContent = state.copyNote;
    placeAction(copied);
  }

  const rules = document.createElement("section");
  rules.className = "rules";
  rules.innerHTML = `
    <h2>How this table plays</h2>
    <ul>
      <li>Four players, partners sitting opposite: You with Partner, Left with Right.</li>
      <li>Play with friends opens a table. Enter your name, then send the link. Empty seats play as bots.</li>
      <li>The person who opens the table should come back to this page after sending the link. The game waits while they are away.</li>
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
}

const pendingCode = parseTableCode(new URLSearchParams(window.location.search).get("table"));
if (pendingCode) {
  enterTable(pendingCode, false);
} else {
  render();
}
