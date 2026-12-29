// Figures from the RECORDED load test in docs/loadtest.md (run 1,200 x 100).
// The concurrency demo replays these numbers; it sends no requests.
// If the load test is run again, update these together with the report.
export const LOADTEST_REPORT_URL =
  "https://github.com/abdellaziizz/Seatline/blob/main/docs/loadtest.md";

export const RECORDED_RUN = {
  buyers: 1200,
  seats: 100,
  sold: 100,
  tickets: 100,
  duplicates: 0,
  holdP50Ms: 779,
  holdP95Ms: 1169,
  failedRequests: 0,
  bot: { sent: 30, rateLimited: 20 },
};

export const STRESS_RUN = {
  buyers: 5000,
  seats: 100,
  sold: 100,
  duplicates: 0,
  holdP95Ms: 3406,
};

// Buyer i aims at seat (i mod seats) + 1, as in the k6 scenario, so every
// seat has buyers / seats competitors at the same moment.
export const seatOfBuyer = (buyer, seats = RECORDED_RUN.seats) =>
  (buyer % seats) + 1;

// Small seeded PRNG (mulberry32), so the replay looks the same every time.
const mulberry32 = (seed) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// The order in which the buyers' holds are answered, and who won. Like the
// database: for each seat the FIRST request to get the row lock wins, every
// later one re-checks the WHERE, matches 0 rows and gets 409. Returns
// { order: buyer[], won: boolean[] (by buyer) }. Who won which seat is
// illustrative; the totals are the recorded ones.
export const buildReplay = ({
  buyers = RECORDED_RUN.buyers,
  seats = RECORDED_RUN.seats,
  seed = 1200,
} = {}) => {
  const random = mulberry32(seed);
  const order = Array.from({ length: buyers }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const taken = new Set();
  const won = new Array(buyers).fill(false);
  for (const buyer of order) {
    const seat = seatOfBuyer(buyer, seats);
    if (!taken.has(seat)) {
      taken.add(seat);
      won[buyer] = true;
    }
  }
  return { order, won };
};
