// k6 flash-sale scenario (Day 12). Started by runFlashSale.js, which passes:
//   BASE_URL, EVENT_ID, SEATS (N), BUYERS (M),
//   DATA_FILE (JSON array of M + 1 tokens: M buyers + 1 bot)
//
// scenario "flash_sale": every buyer is its own VU and they all start at
//   the same moment. Buyer i targets seat ((i - 1) % N) + 1, so with
//   1,200 buyers and 100 seats every seat has exactly 12 competitors.
//   The single winner per seat checks out (idempotency key sent TWICE, to
//   prove the replay returns the same order), then polls until the fake
//   provider's webhook marks the order paid.
// scenario "bot": one client hammers POST /holds to show the rate limiter
//   (429 + Retry-After). It asks for a seat that does not exist, so it can
//   never take a seat away from a real buyer.
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";
import { SharedArray } from "k6/data";
import exec from "k6/execution";

const BASE_URL = __ENV.BASE_URL;
const EVENT_ID = __ENV.EVENT_ID;
const SEATS = Number(__ENV.SEATS);
const BUYERS = Number(__ENV.BUYERS);

// 409 (seat taken) and 429 (rate limited) are CORRECT answers in a flash
// sale: don't let k6 count them in http_req_failed (that metric should only
// show real failures: 5xx, timeouts, refused connections).
http.setResponseCallback(http.expectedStatuses(200, 201, 202, 409, 429));

const buyers = new SharedArray("buyers", () =>
  JSON.parse(open(__ENV.DATA_FILE)),
);

const holdsWon = new Counter("holds_won");
const holdsLost = new Counter("holds_lost"); // 409 SEATS_UNAVAILABLE
const holdsOther = new Counter("holds_unexpected"); // anything else
const ordersPaid = new Counter("orders_paid");
const replaysSame = new Counter("checkout_replays_same_order");
const botLimited = new Counter("bot_rate_limited");
const timeToPaid = new Trend("time_to_paid", true);

export const options = {
  scenarios: {
    flash_sale: {
      executor: "per-vu-iterations",
      vus: BUYERS,
      iterations: 1,
      maxDuration: "2m",
      exec: "buyer",
    },
    bot: {
      executor: "per-vu-iterations",
      vus: 1,
      iterations: 1,
      maxDuration: "1m",
      exec: "bot",
    },
  },
  thresholds: {
    holds_won: [`count==${SEATS}`], // exactly one winner per seat
    holds_unexpected: ["count==0"], // only 201 or 409, never a 5xx
    orders_paid: [`count==${SEATS}`],
    checkout_replays_same_order: [`count==${SEATS}`],
    "http_req_duration{name:hold}": ["p(95)<2000"],
    checks: ["rate==1"],
    http_req_failed: ["rate==0"],
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
};

const auth = (token, extra = {}) => ({
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
    ...extra,
  },
});

export function buyer() {
  // 0..BUYERS-1, unique per buyer (__VU is shared with the bot scenario).
  const i = exec.scenario.iterationInTest;
  const token = buyers[i];
  const seatId = (i % SEATS) + 1;

  const hold = http.post(
    `${BASE_URL}/api/events/${EVENT_ID}/holds`,
    JSON.stringify({ seatIds: [seatId] }),
    { ...auth(token), tags: { name: "hold" } },
  );

  if (hold.status === 409) {
    holdsLost.add(1);
    check(hold, {
      "loser gets SEATS_UNAVAILABLE": (r) =>
        r.json("code") === "SEATS_UNAVAILABLE",
    });
    return;
  }
  if (hold.status !== 201) {
    holdsOther.add(1);
    check(hold, { "hold is 201 or 409": () => false });
    return;
  }
  holdsWon.add(1);
  const holdId = hold.json("data.holdId");

  // Checkout, then replay the SAME request with the SAME key.
  const key = `load-${EVENT_ID}-buyer-${i}`;
  const body = JSON.stringify({ holdId, paymentMethod: "fake_ok" });
  const params = {
    ...auth(token, { "Idempotency-Key": key }),
    tags: { name: "checkout" },
  };
  const first = http.post(`${BASE_URL}/api/orders`, body, params);
  const replay = http.post(`${BASE_URL}/api/orders`, body, params);
  const orderId = first.json("data.order.id");
  check(first, { "checkout is 202 pending": (r) => r.status === 202 });
  const same = check(replay, {
    "replay is 200 with the same order": (r) =>
      r.status === 200 && r.json("data.order.id") === orderId,
  });
  if (same) replaysSame.add(1);

  // The fake provider sends the signed webhook ~2 s later.
  const start = Date.now();
  for (let attempt = 0; attempt < 60; attempt++) {
    sleep(0.5);
    const res = http.get(`${BASE_URL}/api/orders/${orderId}`, {
      ...auth(token),
      tags: { name: "poll_order" },
    });
    if (res.status === 200 && res.json("data.order.status") === "paid") {
      ordersPaid.add(1);
      timeToPaid.add(Date.now() - start);
      return;
    }
  }
  check(null, { "order paid within 30 s": () => false });
}

export function bot() {
  // The bot is the LAST token in the file (index BUYERS: no buyer uses it).
  const token = buyers[BUYERS];
  for (let n = 0; n < 30; n++) {
    const res = http.post(
      `${BASE_URL}/api/events/${EVENT_ID}/holds`,
      JSON.stringify({ seatIds: [SEATS + 1000] }), // no such seat
      { ...auth(token), tags: { name: "bot_hold" } },
    );
    if (res.status === 429) {
      botLimited.add(1);
      check(res, {
        "429 carries Retry-After": (r) => Number(r.headers["Retry-After"]) > 0,
      });
    }
  }
}
