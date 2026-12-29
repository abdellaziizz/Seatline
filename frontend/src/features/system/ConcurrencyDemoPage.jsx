import { memo, useEffect, useRef, useState } from "react";
import usePageTitle from "../../hooks/usePageTitle.js";
import Badge from "../../components/Badge.jsx";
import Button from "../../components/Button.jsx";
import Card from "../../components/Card.jsx";
import Icon from "../../components/Icon.jsx";
import {
  LOADTEST_REPORT_URL,
  RECORDED_RUN,
  STRESS_RUN,
  buildReplay,
} from "../../lib/loadtest.js";
import { formatCount } from "../../lib/systemSamples.js";

// The report writes "1,169 ms": show the recorded figure exactly.
const ms = (value) => `${formatCount(value)} ms`;
import SystemHeader from "./SystemHeader.jsx";

const DURATION_MS = 4000;
const { buyers: BUYERS, seats: SEATS } = RECORDED_RUN;

// Computed once: the answer order, who won, and how many had won after k answers.
const { order, won } = buildReplay();
const position = new Array(BUYERS);
order.forEach((buyer, i) => {
  position[buyer] = i;
});
const soldAfter = [0];
order.forEach((buyer) =>
  soldAfter.push(soldAfter.at(-1) + (won[buyer] ? 1 : 0)),
);

const DOT = {
  waiting: "border border-outline-variant bg-transparent",
  won: "bg-primary",
  lost: "bg-seat-sold",
};

// 1,200 dots re-render only when their own state changes.
const Dot = memo(function Dot({ state }) {
  return (
    <span
      className={`block aspect-square w-full max-w-[10px] rounded-full ${DOT[state]}`}
    />
  );
});

const prefersReducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function ResultRow({ label, value, highlight = false }) {
  return (
    <div
      className={`flex items-center justify-between gap-4 rounded border p-4 ${
        highlight
          ? "border-primary bg-primary-container"
          : "border-outline-variant bg-surface"
      }`}
    >
      <span
        className={`font-label text-label-lg ${highlight ? "text-on-primary-container" : "text-on-surface"}`}
      >
        {label}
      </span>
      <span className="text-right font-mono text-mono-lg tabular-nums text-primary">
        {value}
      </span>
    </div>
  );
}

function Fact({ label, value }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="font-body text-body-sm text-on-surface-variant">
        {label}
      </dt>
      <dd className="text-right font-mono text-mono-sm tabular-nums text-on-surface">
        {value}
      </dd>
    </div>
  );
}

export default function ConcurrencyDemoPage() {
  usePageTitle("Concurrency demo");
  // How many holds have been answered. Starts finished: the recorded result.
  const [answered, setAnswered] = useState(BUYERS);
  const [playing, setPlaying] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const frame = useRef(0);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const sold = soldAfter[answered];
  const rejected = answered - sold;
  const finishedText = `Replay finished: ${formatCount(soldAfter[BUYERS])} seats sold, ${formatCount(BUYERS - soldAfter[BUYERS])} rejected, ${RECORDED_RUN.duplicates} double bookings.`;

  const replay = () => {
    cancelAnimationFrame(frame.current);
    setAnnouncement("");
    if (prefersReducedMotion()) {
      setAnswered(BUYERS);
      setAnnouncement(finishedText);
      return;
    }
    setAnswered(0);
    setPlaying(true);
    const start = performance.now();
    const tick = (now) => {
      const progress = Math.min((now - start) / DURATION_MS, 1);
      setAnswered(Math.round(progress * BUYERS));
      if (progress < 1) {
        frame.current = requestAnimationFrame(tick);
      } else {
        setPlaying(false);
        setAnnouncement(finishedText);
      }
    };
    frame.current = requestAnimationFrame(tick);
  };

  return (
    <div className="flex flex-col gap-8">
      <SystemHeader
        title={`${formatCount(BUYERS)} buyers, ${formatCount(SEATS)} seats`}
        badge={
          <Badge tone="neutral" icon="history" mono>
            Replay of a recorded load test
          </Badge>
        }
      >
        {formatCount(BUYERS)} buyers pressed “hold” in the same instant,{" "}
        {BUYERS / SEATS} for every seat. This page replays the recorded result;
        it sends no requests.
      </SystemHeader>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <Card
          aria-label={`${formatCount(BUYERS)} buyers`}
          className="flex min-w-0 flex-col gap-6 p-6 lg:col-span-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline-variant pb-4">
            <ul
              className="flex flex-wrap items-center gap-5"
              aria-label="Legend"
            >
              <li className="inline-flex items-center gap-2">
                <span className="h-3.5 w-3.5 rounded-full bg-primary" />
                <span className="font-label text-label-sm text-on-surface">
                  Won a seat ({formatCount(sold)})
                </span>
              </li>
              <li className="inline-flex items-center gap-2">
                <span className="h-3.5 w-3.5 rounded-full bg-seat-sold" />
                <span className="font-label text-label-sm text-on-surface">
                  Seat taken, 409 ({formatCount(rejected)})
                </span>
              </li>
              {answered < BUYERS && (
                <li className="inline-flex items-center gap-2">
                  <span className="h-3.5 w-3.5 rounded-full border border-outline-variant" />
                  <span className="font-label text-label-sm text-on-surface">
                    Waiting ({formatCount(BUYERS - answered)})
                  </span>
                </li>
              )}
            </ul>
            <Button onClick={replay} disabled={playing}>
              <Icon name={playing ? "hourglass_top" : "replay"} />
              {playing ? "Replaying…" : "Replay"}
            </Button>
          </div>

          <div
            aria-hidden="true"
            className="grid grid-cols-[repeat(20,minmax(0,1fr))] justify-items-center gap-1.5 sm:grid-cols-[repeat(40,minmax(0,1fr))]"
          >
            {Array.from({ length: BUYERS }, (_, buyer) => (
              <Dot
                key={buyer}
                state={
                  position[buyer] < answered
                    ? won[buyer]
                      ? "won"
                      : "lost"
                    : "waiting"
                }
              />
            ))}
          </div>
          <p className="font-body text-body-sm text-on-surface-variant">
            Each dot is one buyer. For every seat, the first hold to reach the
            database wins and the others get 409 “seat taken”. Which buyer won
            which seat is illustrative; the totals are the recorded ones.
          </p>
          <p className="sr-only" aria-live="polite">
            {announcement}
          </p>
        </Card>

        <aside className="flex flex-col gap-6 lg:col-span-4">
          <Card as="article" className="flex flex-col gap-5 p-6">
            <header className="border-b border-outline-variant pb-4">
              <h2 className="font-headline text-headline-md text-on-surface">
                Result
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                {formatCount(BUYERS)} holds at the same moment
              </p>
            </header>
            <div className="flex flex-col gap-4">
              <ResultRow
                label="Seats sold"
                value={`${formatCount(sold)} of ${formatCount(SEATS)}`}
                highlight
              />
              <ResultRow label="Rejected (409)" value={formatCount(rejected)} />
              <ResultRow
                label="Double bookings"
                value={formatCount(RECORDED_RUN.duplicates)}
              />
            </div>
          </Card>

          <Card as="article" className="flex flex-col gap-3 p-6">
            <h2 className="font-title text-title-md text-on-surface">
              From the recorded run
            </h2>
            <dl className="divide-y divide-outline-variant">
              <Fact
                label="Tickets issued"
                value={formatCount(RECORDED_RUN.tickets)}
              />
              <Fact label="Hold p50" value={ms(RECORDED_RUN.holdP50Ms)} />
              <Fact label="Hold p95" value={ms(RECORDED_RUN.holdP95Ms)} />
              <Fact
                label="Failed requests (5xx, timeouts)"
                value={formatCount(RECORDED_RUN.failedRequests)}
              />
              <Fact
                label="Bot burst: got 429"
                value={`${RECORDED_RUN.bot.rateLimited} of ${RECORDED_RUN.bot.sent}`}
              />
            </dl>
            <p className="font-body text-body-sm text-on-surface-variant">
              Every winner's checkout was sent twice with the same
              Idempotency-Key and got the same order back. At{" "}
              {formatCount(STRESS_RUN.buyers)} buyers: still {STRESS_RUN.sold}{" "}
              sold and {STRESS_RUN.duplicates} duplicates, with a hold p95 of{" "}
              {ms(STRESS_RUN.holdP95Ms)}.
            </p>
            <a
              href={LOADTEST_REPORT_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 self-start rounded-sm font-label text-label-lg text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Read the load test report
              <Icon name="open_in_new" size={16} />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Card>
        </aside>
      </div>
    </div>
  );
}
