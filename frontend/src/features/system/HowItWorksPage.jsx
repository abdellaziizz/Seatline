import { Link } from "react-router";
import usePageTitle from "../../hooks/usePageTitle.js";
import Card from "../../components/Card.jsx";
import Icon from "../../components/Icon.jsx";
import SystemHeader from "./SystemHeader.jsx";

// The wording follows docs/decisions.md. Three statements in the design were
// wrong and are corrected here: holds use ONE atomic conditional UPDATE (not
// SELECT FOR UPDATE), expiry is LAZY (the sweeper only cleans up), and Redis
// NEVER caches seat counts.

function Code({ children }) {
  return (
    <code className="font-mono text-mono-sm text-on-surface">{children}</code>
  );
}

const GUARANTEES = [
  {
    title: "Atomic seat holds",
    problem:
      "Two buyers clicking the same seat at the same moment can both pass a naive “is it free?” check and double-book.",
    solution: (
      <>
        A hold is <strong>one atomic conditional</strong> <Code>UPDATE</Code>:
        it takes a seat only if it is available or its hold has expired. Buyers
        of the same seat queue on its row lock. The first one wins; the others
        re-check the condition, match 0 rows and get <Code>409</Code>.{" "}
        <Code>UNIQUE (event_id, seat_id)</Code> on tickets is the last line of
        defence.
      </>
    ),
  },
  {
    title: "Lazy hold expiry",
    problem:
      "Abandoned checkouts can leave seats held for ever, blocking real buyers.",
    solution: (
      <>
        Every hold has an <Code>expires_at</Code>. Expiry is{" "}
        <strong>lazy</strong>: every query already counts an expired hold as
        available, on the database clock, so the seat is free the moment the
        hold ends. The sweeper only cleans up old rows later; correctness never
        depends on it.
      </>
    ),
  },
  {
    title: "Idempotent checkout",
    problem:
      "Network retries or double clicks during payment can create two orders for one purchase.",
    solution: (
      <>
        The client sends an <Code>Idempotency-Key</Code>, scoped to the user. A
        retry with the same key returns the same order; the same key with a
        different body is rejected with <Code>422</Code>. One hold can only ever
        have one order.
      </>
    ),
  },
  {
    title: "Signed webhooks",
    problem:
      "Spoofed callbacks or repeated deliveries from the payment provider can corrupt order states.",
    solution: (
      <>
        Each webhook is signed with HMAC-SHA256 over its timestamp and raw body,
        checked in constant time, and refused when it is too old. Every provider
        event is stored once, so a duplicate changes nothing. An order only
        moves from pending to paid or failed.
      </>
    ),
  },
  {
    title: "Redis caching",
    problem: "High-traffic event browsing can overload the primary database.",
    solution: (
      <>
        Redis caches the event list and event details, with a short TTL plus
        jitter, and the keys are deleted after every write.{" "}
        <strong>Seat counts are never cached</strong>: seats, holds and orders
        are always read from PostgreSQL, the only source of truth.
      </>
    ),
  },
  {
    title: "Rate limiting",
    problem:
      "Bots can flood the hold endpoint and lock out real buyers in seconds.",
    solution: (
      <>
        A sliding-window log in one atomic Lua script limits holds and releases
        per user and answers <Code>429</Code> with <Code>Retry-After</Code>. If
        Redis is down it fails open: it slows floods down, it never decides who
        gets a seat.
      </>
    ),
  },
];

const BACKENDS = [
  { icon: "database", name: "PostgreSQL", role: "Seats, holds, orders" },
  { icon: "bolt", name: "Redis", role: "Event cache, rate limits" },
  {
    icon: "payments",
    name: "Payment provider",
    role: "Signed webhooks (fake)",
  },
];

function Arrow() {
  return (
    <div className="flex items-center justify-center text-on-surface-variant md:col-span-1">
      <Icon name="arrow_forward" size={24} className="rotate-90 md:rotate-0" />
    </div>
  );
}

export default function HowItWorksPage() {
  usePageTitle("How it works");
  return (
    <div className="flex flex-col gap-8">
      <SystemHeader title="How Seatline works">
        How two people can never buy the same seat, even when a thousand try at
        once.{" "}
        <Link
          to="/system/demo"
          className="text-primary underline-offset-4 hover:underline"
        >
          See the recorded load test
        </Link>
        .
      </SystemHeader>

      <Card
        aria-labelledby="architecture-heading"
        className="flex flex-col gap-5 p-6 md:p-8"
      >
        <h2
          id="architecture-heading"
          className="font-headline text-headline-md text-on-surface"
        >
          Request and locking architecture
        </h2>
        <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-11">
          <div className="flex flex-col items-center gap-1.5 rounded border border-outline-variant bg-surface p-4 text-center md:col-span-2">
            <Icon name="devices" size={24} className="text-primary" />
            <span className="font-title text-title-md text-on-surface">
              Client
            </span>
            <span className="font-mono text-mono-sm text-on-surface-variant">
              Browser UI
            </span>
          </div>
          <Arrow />
          <div className="flex flex-col items-center gap-1.5 rounded border border-primary bg-primary-container p-5 text-center md:col-span-3">
            <Icon name="dns" size={24} className="text-primary" />
            <span className="font-title text-title-md text-on-primary-container">
              Express API
            </span>
            <span className="font-mono text-mono-sm text-on-primary-container">
              Auth + idempotency
            </span>
          </div>
          <Arrow />
          <ul className="flex flex-col gap-3 md:col-span-4">
            {BACKENDS.map((b) => (
              <li
                key={b.name}
                className="flex items-center justify-between gap-3 rounded border border-outline-variant bg-surface p-3.5"
              >
                <span className="flex items-center gap-2.5">
                  <Icon name={b.icon} size={20} className="text-primary" />
                  <span className="font-title text-title-md text-on-surface">
                    {b.name}
                  </span>
                </span>
                <span className="text-right font-mono text-mono-sm text-on-surface-variant">
                  {b.role}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      <section
        aria-label="Guarantees"
        className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2 lg:grid-cols-3"
      >
        {GUARANTEES.map((g) => (
          <Card
            as="article"
            key={g.title}
            className="flex h-full flex-col gap-4 p-6"
          >
            <h2 className="font-headline text-headline-md text-on-surface">
              {g.title}
            </h2>
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-on-surface-variant">
                The problem
              </span>
              <p className="font-body text-body-sm text-on-surface">
                {g.problem}
              </p>
            </div>
            <div className="flex flex-col gap-1 border-t border-outline-variant pt-3">
              <span className="font-label text-label-sm text-primary">
                How Seatline solves it
              </span>
              <p className="font-body text-body-sm text-on-surface-variant">
                {g.solution}
              </p>
            </div>
          </Card>
        ))}
      </section>
    </div>
  );
}
