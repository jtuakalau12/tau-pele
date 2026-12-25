import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import puppeteer from "puppeteer-core";

const TYPES = { html: "text/html", js: "text/javascript", css: "text/css" };
const root = new URL("../../", import.meta.url);
let server;
let browser;
let home;

before(async () => {
  server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname.slice(1) || "index.html";
    try {
      const body = await readFile(new URL(path, root));
      response.setHeader("content-type", TYPES[path.split(".").at(-1)] ?? "application/octet-stream");
      response.end(body);
    } catch {
      response.statusCode = 404;
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  home = `http://127.0.0.1:${server.address().port}/`;
  browser = await puppeteer.launch({ channel: "chrome", args: ["--no-sandbox"] });
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** Players share one browser, so they reach each other without the relays or any other outside service. */
async function openPlayers(t, count) {
  const context = await browser.createBrowserContext();
  const errors = [];
  const pages = [];
  for (let i = 0; i < count; i += 1) {
    const page = await context.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    page.on("request", (request) => (request.url().startsWith(home) ? request.continue() : request.abort()));
    page.on("pageerror", (error) => errors.push(error.message));
    await page.evaluateOnNewDocument(() => {
      window.screenLocks = 0;
      const request = async () => {
        window.screenLocks += 1;
        const lock = new EventTarget();
        lock.release = async () => {
          window.screenLocks -= 1;
        };
        return lock;
      };
      Object.defineProperty(navigator, "wakeLock", { value: { request } });
    });
    pages.push(page);
  }
  t.after(() => context.close());
  return { pages, errors };
}

const waitFor = (page, check, ...args) => page.waitForFunction(check, { polling: 100, timeout: 20000 }, ...args);

async function tap(page, label) {
  await waitFor(page, (text) => [...document.querySelectorAll("button:not(:disabled)")].some((b) => b.textContent === text), label);
  await page.evaluate((text) => {
    [...document.querySelectorAll("button:not(:disabled)")].find((b) => b.textContent === text).click();
  }, label);
}

async function enterName(page, name, action) {
  await page.waitForSelector("#player-name");
  await page.$eval("#player-name", (input) => {
    input.value = "";
  });
  await page.type("#player-name", name);
  await tap(page, action);
}

/** Pages in one browser share the remembered name, so each friend starts by forgetting it. */
async function joinTable(page, link, name) {
  await page.goto(home);
  await page.evaluate(() => localStorage.clear());
  await page.goto(link);
  await enterName(page, name, "Join table");
}

async function openTable(page, name) {
  await page.goto(home);
  await tap(page, "Play with friends");
  await enterName(page, name, "Open table");
  await tap(page, "Copy link");
  return page.url();
}

async function takeSeat(page, seat) {
  await waitFor(page, () => document.querySelectorAll(".seat-slot").length === 4);
  await page.evaluate((index) => document.querySelectorAll(".seat-slot button")[index].click(), seat);
  await waitFor(page, () => [...document.querySelectorAll(".seat-slot button")].some((b) => b.textContent === "Your seat"));
}

const text = (page, selector) => page.$$eval(selector, (found) => found.map((el) => el.textContent.replace(/\s+/g, " ").trim()));

async function playHand(pages) {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const over = await Promise.all(pages.map((page) => page.$(".dialog")));
    if (over.every(Boolean)) return;
    for (const page of pages) {
      await page.evaluate(() => document.querySelector(".seat.you .hand button.card:not(:disabled)")?.click());
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail("The hand did not finish.");
}

test("one player finishes a hand with bots", async (t) => {
  const { pages, errors } = await openPlayers(t, 1);
  await pages[0].goto(home);
  await tap(pages[0], "Play with bots");
  await playHand(pages);
  assert.deepEqual(errors, []);
});

test("friends play a hand, one joins late, and the host closes the table", async (t) => {
  const { pages, errors } = await openPlayers(t, 3);
  const [host, friend, late] = pages;
  const link = await openTable(host, "Mele");
  await joinTable(friend, link, "Sione");
  await takeSeat(friend, 2);
  await tap(host, "Deal");
  await waitFor(friend, () => document.querySelectorAll(".seat.you .hand .card").length > 0);
  assert.equal((await text(host, ".partners"))[0], "Your team · You and Sione");
  for (const page of [friend, host]) {
    await page.bringToFront();
    await waitFor(page, () => window.screenLocks === 1);
  }

  await joinTable(late, link, "Ana");
  await tap(late, "Sit here");
  await waitFor(late, () => document.querySelectorAll(".seat.you .hand .card").length > 0);
  await waitFor(host, () => document.querySelector(".seat.left").textContent.includes("Ana"));

  await playHand(pages);
  const wins = async (page) => (await text(page, ".score strong")).sort();
  assert.deepEqual(await wins(friend), await wins(host));
  assert.deepEqual(await wins(late), await wins(host));

  await tap(host, "Close table");
  for (const page of [friend, late]) {
    await waitFor(page, () => document.querySelector(".table-prompt")?.textContent.startsWith("Mele closed this table."));
    assert.equal(await page.evaluate(() => window.screenLocks), 0);
  }
  await tap(friend, "Start a new table");
  await tap(friend, "Deal");
  await waitFor(friend, () => document.querySelectorAll(".seat.you .hand .card").length === 13);
  assert.deepEqual(errors, []);
});
