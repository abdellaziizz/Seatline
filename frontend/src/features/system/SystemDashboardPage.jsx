import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  SYSTEM_POLL_MS,
  getHealth,
  getSummary,
  systemKeys,
} from "../../api/system.js";
import usePageTitle from "../../hooks/usePageTitle.js";
import Alert from "../../components/Alert.jsx";
import Badge from "../../components/Badge.jsx";
import Button from "../../components/Button.jsx";
import Card from "../../components/Card.jsx";
import ErrorState from "../../components/ErrorState.jsx";
import Skeleton from "../../components/Skeleton.jsx";
import {
  addSample,
  formatCount,
  formatMs,
  formatPercent,
  formatRate,
  toPoints,
} from "../../lib/systemSamples.js";
import SystemHeader from "./SystemHeader.jsx";
import LineChart from "./LineChart.jsx";

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

const CHART_NOTE = "Sampled every 5 s since you opened this page";

function Tile({ label, value, note }) {
  return (
    <Card as="article" className="flex flex-col gap-1.5 p-5">
      <span className="font-label text-label-sm text-on-surface-variant">
        {label}
      </span>
      <span className="font-mono text-mono-lg tabular-nums text-on-surface">
        {value}
      </span>
      <span className="font-mono text-mono-sm text-primary">{note}</span>
    </Card>
  );
}

function ChartCard({ title, latest, points, formatValue, emptyText }) {
  return (
    <Card as="article" className="flex min-w-0 flex-col gap-4 p-6">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-headline text-headline-md text-on-surface">
            {title}
          </h2>
          <p className="font-body text-body-sm text-on-surface-variant">
            {CHART_NOTE}
          </p>
        </div>
        <span className="shrink-0 font-mono text-mono-md tabular-nums text-primary">
          {latest}
        </span>
      </header>
      <LineChart
        points={points}
        formatValue={formatValue}
        label={title}
        emptyText={emptyText}
      />
    </Card>
  );
}

// "ok" | "unreachable" | undefined (we don't know)
const SERVICE_BADGE = {
  ok: { tone: "primary", icon: "check_circle", text: "Healthy" },
  unreachable: { tone: "error", icon: "error", text: "Unreachable" },
  unknown: { tone: "neutral", icon: "help", text: "Unknown" },
};

function ServiceCard({ name, state, checkedAt }) {
  const badge = SERVICE_BADGE[state] ?? SERVICE_BADGE.unknown;
  return (
    <Card as="article" className="flex items-center justify-between gap-4 p-5">
      <div className="flex flex-col gap-0.5">
        <h2 className="font-title text-title-md text-on-surface">{name}</h2>
        <span className="font-mono text-mono-sm tabular-nums text-on-surface-variant">
          {checkedAt ? `Checked ${clock.format(checkedAt)}` : "Not checked yet"}
        </span>
      </div>
      <Badge tone={badge.tone} icon={badge.icon} mono>
        {badge.text}
      </Badge>
    </Card>
  );
}

function HoldRow({ label, value, help }) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 py-4">
      <div className="flex flex-col gap-0.5">
        <span className="font-label text-label-lg text-on-surface">
          {label}
        </span>
        <span className="font-body text-body-sm text-on-surface-variant">
          {help}
        </span>
      </div>
      <span className="font-mono text-mono-lg tabular-nums text-on-surface">
        {value}
      </span>
    </div>
  );
}

export default function SystemDashboardPage() {
  usePageTitle("System dashboard");
  // Only what THIS page has seen: a fresh list every time it opens.
  const [samples, setSamples] = useState([]);

  const summary = useQuery({
    queryKey: systemKeys.summary,
    queryFn: async () => {
      const data = await getSummary();
      setSamples((list) => addSample(list, { at: Date.now(), summary: data }));
      return data;
    },
    refetchInterval: SYSTEM_POLL_MS,
    staleTime: 0,
    gcTime: 0, // never show old numbers from a previous visit
    retry: false,
  });
  const health = useQuery({
    queryKey: systemKeys.health,
    queryFn: getHealth,
    refetchInterval: SYSTEM_POLL_MS,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const points = toPoints(samples);
  const traffic = points.map((p) => ({ at: p.at, value: p.requestsPerSecond }));
  const latency = points.map((p) => ({ at: p.at, value: p.p95Ms }));
  const lastTraffic = traffic.at(-1)?.value ?? null;
  const lastLatency = [...latency].reverse().find((p) => p.value !== null);

  const data = summary.data;
  const apiState = summary.isError ? "unreachable" : data ? "ok" : undefined;
  const services = health.isError ? {} : (health.data?.services ?? {});
  const healthCheckedAt = health.dataUpdatedAt || null;

  return (
    <div className="flex flex-col gap-8">
      <SystemHeader
        title="System dashboard"
        badge={
          <Badge tone="primary" icon="sensors" mono>
            Live
          </Badge>
        }
      >
        Real numbers from this API process, refreshed every 5 seconds. Totals
        count from the moment the API started.
      </SystemHeader>

      {summary.isError && data && (
        <Alert tone="warning" title="Live data paused">
          The last update was at {clock.format(summary.dataUpdatedAt)}.{" "}
          {summary.error.message} We keep trying every 5 seconds.
        </Alert>
      )}

      {summary.isPending ? (
        <div role="status" className="flex flex-col gap-6">
          <span className="sr-only">Loading system numbers…</span>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
        </div>
      ) : !data ? (
        <ErrorState
          title="We couldn't load the system numbers"
          code={summary.error?.code}
          actions={<Button onClick={() => summary.refetch()}>Try again</Button>}
        >
          {summary.error?.message}
        </ErrorState>
      ) : (
        <>
          <section
            aria-label="Key system numbers"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
          >
            <Tile
              label="Requests"
              value={formatCount(data.requests.total)}
              note="Since the API started"
            />
            <Tile
              label="p95 latency"
              value={formatMs(data.latency.p95Ms)}
              note="Since the API started"
            />
            <Tile
              label="Server error rate (5xx)"
              value={formatPercent(data.requests.serverErrorRate, 2)}
              note={`${formatCount(data.requests.serverErrors)} of ${formatCount(data.requests.total)} requests`}
            />
            <Tile
              label="Cache hit rate"
              value={formatPercent(data.cache.hitRate)}
              note={`${formatCount(data.cache.hits)} hits, ${formatCount(data.cache.misses)} misses`}
            />
            <Tile
              label="Active holds"
              value={formatCount(data.holds.active)}
              note="Right now"
            />
          </section>

          <section
            aria-label="Charts"
            className="grid grid-cols-1 gap-6 lg:grid-cols-2"
          >
            <ChartCard
              title="Latency (p95, ms)"
              latest={formatMs(lastLatency?.value ?? null)}
              points={latency}
              formatValue={formatMs}
              emptyText={
                points.length === 0
                  ? "The first point appears after the second sample (5 s)."
                  : "No requests since you opened this page. Browse a few events in another tab."
              }
            />
            <ChartCard
              title="Traffic (req/s)"
              latest={formatRate(lastTraffic)}
              points={traffic}
              formatValue={formatRate}
              emptyText="The first point appears after the second sample (5 s)."
            />
          </section>
        </>
      )}

      <section
        aria-label="Service health"
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
      >
        <ServiceCard
          name="Express API"
          state={apiState}
          checkedAt={summary.dataUpdatedAt || summary.errorUpdatedAt || null}
        />
        <ServiceCard
          name="PostgreSQL"
          state={services.postgres}
          checkedAt={healthCheckedAt}
        />
        <ServiceCard
          name="Redis"
          state={services.redis}
          checkedAt={healthCheckedAt}
        />
      </section>

      {data && (
        <Card aria-labelledby="holds-heading" className="overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-6 py-4">
            <h2
              id="holds-heading"
              className="font-headline text-headline-md text-on-surface"
            >
              Seat holds
            </h2>
            <span className="font-mono text-mono-sm text-on-surface-variant">
              Since the API started
            </span>
          </header>
          <div className="divide-y divide-outline-variant">
            <HoldRow
              label="Won"
              value={formatCount(data.holds.succeeded)}
              help="The seats were free and are now held for the buyer."
            />
            <HoldRow
              label="Lost to another buyer (409)"
              value={formatCount(data.holds.conflicted)}
              help="Someone held a seat first. This is the system working: no seat is ever sold twice."
            />
            <HoldRow
              label="Rate limited (429)"
              value={formatCount(data.rateLimited)}
              help="Too many hold or release requests from one user in a short time."
            />
          </div>
        </Card>
      )}
    </div>
  );
}
