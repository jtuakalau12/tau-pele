# Talamu

Play the public table at https://jtuakalau12.github.io/tau-pele/. No sign-in is required.

Talamu is a four-player partnership card game, played 2 vs 2. It is close to Spades and Whist: players take tricks, and one randomly chosen suit, the lanu, beats every other suit.

## Rules on this table

- Four players. Partners sit opposite.
- The deck is shuffled and dealt evenly: 13 cards each.
- Ranks run 2, 3, 4, 5, 6, 7, 8, 9, 10, jack, queen, king, ace.
- After the deal, one suit is chosen at random. That lanu is the priority suit.
- The player left of the dealer leads. Play continues to the left.
- Follow the led suit if you can. If you cannot, play any card.
- The highest lanu wins the trick. If no lanu was played, the highest card of the suit led wins. Ace is high.
- Lanu may be led. A lanu card beats every card of the other suits.
- A lanu card smashes onto the table when it is played.
- Each won trick is covered and stacked. Those stacks sit side by side in front of the player who won them.
- A team wins the hand as soon as it takes 7 tricks. Partners add their tricks together.
- The first team to win 3 hands wins the match.

There is no bidding.

## Play online

Anyone can open the public table at https://jtuakalau12.github.io/tau-pele/. No sign-in is required. **Play with bots** seats you with a partner against two opponents. **Play with friends** asks for your name and opens a shared table: copy the link, sit any seats, and empty seats play as bots. The host should come back to the page after sending the link. **Watch four bots** plays the hand out on its own.

GitHub Pages publishes this table from the `main` branch. **Play with bots** still deals a match in that browser only. **Play with friends** seats people who open the same table link. The host tab is the table. If the host switches apps or the page reloads, friends reconnect when the host is back. If the host tab is closed for good, friends need a new link. Friends who open the link after the deal can take over a seat a bot is playing. The table asks phones to keep the screen on.

Phones connect directly when they can. Many mobile networks block that, so the table also goes through two free public relays (`broker.emqx.io` and `broker.hivemq.com`). Those messages are encrypted with a key made from the table code.

## Play locally

```bash
npm test
npm start
```

Open `http://127.0.0.1:4173`.

After changing a file in `src`, run `npm run stamp`. It updates the version in `index.html`, so phones never mix old and new files. `npm test` fails if you forget.

To play the game in Chrome automatically, run `npm install` once and then `npm run test:browser`. GitHub runs both sets of tests on every pull request.
