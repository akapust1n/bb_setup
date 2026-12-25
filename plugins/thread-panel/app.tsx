// Thread Panel: вкладка правой панели треда в духе Claude Desktop —
// контекст с Compact и недельной статистикой, задачи с фоновыми задачами, лимиты с прогнозом и окружение.
import { useEffect, useRef, useState } from "react";
import { type Agent, followLaunch, useRunningAgents } from "./running-agents";
import type { ReactNode } from "react";
import {
  definePluginApp,
  experimental_Icon as Icon,
  experimental_threadDisplayTitle,
  experimental_useAppPanel,
  experimental_useEnvironment,
  experimental_useThread,
  useBbNavigate,
  useRpc,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "./server";

type Sdk = ReturnType<typeof useSdk>;
type HeadState = Awaited<ReturnType<Sdk["threads"]["experimental_headState"]>>;
type Usage = Awaited<ReturnType<Sdk["system"]["usageLimits"]>>;
type Tasks = Awaited<ReturnType<Sdk["threads"]["experimental_backgroundTasks"]["list"]>>;
type UsageEntry = Usage[string];
type LimitWindow = Extract<UsageEntry, { status: "ok" }>["windows"][number];
type WeekStats = { ready: boolean; chat: number; today: number; week: number };

const COLORS = ["#4f7ee8", "#d0734e", "#3f9e7d", "#c99a2e", "#7b5ed6", "#c75a86", "#4aa3c4", "#8a8f98"];
const BLUE = COLORS[0];
const HOUR = 3_600_000;

// shortcut: опрос раз в N секунд, перейти на realtime-сигнал, если bb начнёт его отдавать.
function usePoll<T>(load: () => Promise<T>, ms: number, deps: unknown[]): [T | null, () => void] {
  const [value, setValue] = useState<T | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const run = () => load().then((v) => alive && setValue(v), () => {});
    run();
    const id = setInterval(run, ms);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return [value, () => setTick((t) => t + 1)];
}

const k = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 1 : 2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(Math.round(n));
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const day = (ms: number) => new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });

// shortcut: длину окна лимита bb не отдаёт, угадываем по названию; добавить поле, если появится в API.
function windowLength(w: LimitWindow): number | null {
  if (/week/i.test(w.label)) return 7 * 24 * HOUR;
  if (/session|5.?h/i.test(w.label)) return 5 * HOUR;
  if (w.resetsAt && Date.parse(w.resetsAt) - Date.now() > 5 * HOUR) return 7 * 24 * HOUR; // окна по моделям (Fable) недельные
  return null;
}

/** Когда окно дойдёт до 100% при текущем темпе; null, если успеет сброситься раньше. */
function fullAt(w: LimitWindow): number | null {
  const len = windowLength(w);
  if (!len || !w.resetsAt || w.usedPercent <= 0) return null;
  const reset = Date.parse(w.resetsAt);
  const start = reset - len;
  const elapsed = Date.now() - start;
  if (elapsed <= 0) return null;
  const at = start + (elapsed * 100) / w.usedPercent;
  return at < reset ? at : null;
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-border py-4 last:border-b-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

// При изменении порядка категорий Codex цвет остаётся привязанным к категории.
const CONTEXT_COLORS = new Map([
  ["Tool results", "#567CE8"], ["Reasoning", "#9774DE"], ["Messages", "#32AC9B"],
  ["Tool calls", "#E5A346"], ["Instructions", "#DE7285"], ["Tools", "#54AECE"], ["System prompt", "#B18A6E"],
]);

type Cat = { id: string; label: string; tokens: number; kind?: "used" | "reserved" | "deferred" | "free" };
const MAX_VISIBLE_CATEGORIES = 5;
const MIN_USED_SHARE = 0.05;
const OTHER_COLOR = "#8B97AC";
const OTHER_ID = "context:other";

function percent(tokens: number, total: number) {
  const share = (tokens / total) * 100;
  if (share > 0 && share < 0.01) return "<0.01%";
  return `${share.toFixed(share > 0 && share < 1 ? 2 : 1)}%`;
}

function ContextChart({ cats, total, used, free }: { cats: Cat[]; total: number; used: number; free: number }) {
  const [active, setActive] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  // Отложенные инструменты ещё не занимают окно. Резерв, наоборот, уже недоступен.
  const sorted = cats.filter((x) => x.tokens > 0).sort((a, b) => b.tokens - a.tokens);
  const deferred = sorted.filter((x) => x.kind === "deferred");
  const occupied = sorted.filter((x) => x.kind !== "deferred");
  const parts = occupied.slice(0, MAX_VISIBLE_CATEGORIES)
    .filter((part, index) => index === 0 || part.tokens >= used * MIN_USED_SHARE)
    .map((part, i) => ({ ...part, color: CONTEXT_COLORS.get(part.id) ?? COLORS[i] }));
  const other = occupied.slice(parts.length);
  const otherTokens = other.reduce((sum, x) => sum + x.tokens, 0);
  const hasMore = other.length > 0 || deferred.length > 0;

  const segments: { id: string; tokens: number; color: string }[] = [...parts];
  if (otherTokens) segments.push({ id: OTHER_ID, tokens: otherTokens, color: OTHER_COLOR });
  // Не теряем известные сектора, если провайдер прислал неполную разбивку.
  const covered = segments.reduce((sum, part) => sum + part.tokens, 0);
  const occupiedTokens = total - free;
  if (occupiedTokens - covered >= 1) segments.push({ id: "unreported", tokens: occupiedTokens - covered, color: BLUE });
  const scale = covered > occupiedTokens ? occupiedTokens / covered : 1;
  if (free > 0) segments.push({ id: "free", tokens: free, color: "color-mix(in oklab, var(--foreground) 12%, transparent)" });
  let offset = 0;
  return (
    <>
      <div className="mt-2.5 flex flex-col items-center gap-2 @min-[296px]:flex-row @min-[352px]:gap-4">
        <div className={parts.length || hasMore
          ? "flex items-center justify-center gap-2 @min-[296px]:flex-col @min-[296px]:gap-1"
          : "flex w-full items-center justify-center gap-4"}>
          <div className="relative grid aspect-square w-[clamp(96px,100cqw-222px,108px)] shrink-0 place-items-center">
            <svg viewBox="0 0 100 100" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
              {segments.map(({ id, tokens, color }) => {
                const size = (tokens * (id === "free" ? 1 : scale) / total) * 100;
                // На узких секторах сужаем зазор, чтобы не потерять даже доли процента.
                const gap = segments.length === 1 ? 0 : Math.min(0.6, size / 3);
                const start = offset + gap / 2;
                offset += size;
                return (
                  <circle key={id} cx="50" cy="50" r="44" pathLength="100" fill="none" stroke={color}
                    strokeDasharray={`${size - gap} 100`} strokeDashoffset={-start} strokeWidth={active === id ? 12 : 10}
                    opacity={active && active !== id ? 0.4 : 1}
                    onMouseEnter={() => setActive(id)} onMouseLeave={() => setActive(null)}
                    className="motion-safe:transition-opacity" />
                );
              })}
            </svg>
            <div className="pointer-events-none max-w-[75%] text-center">
              <div className="text-[clamp(16px,5cqw,19px)] font-semibold leading-tight tracking-tight">{k(free)}</div>
              <div className="text-[11px] leading-4 text-muted-foreground @min-[340px]:text-xs">{percent(free, total)} free</div>
            </div>
          </div>
          <div className="text-center text-[11px] leading-4 text-muted-foreground @min-[330px]:text-xs" title="Tokens used / context window">
            <span className="font-medium text-foreground">{k(used)}</span> / {k(total)}
          </div>
        </div>
        {(parts.length > 0 || hasMore) && (
          <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] gap-x-1.5 text-xs leading-4 @min-[296px]:flex-1 @min-[340px]:gap-x-2.5 @min-[340px]:text-[13px]">
            <ul aria-label="Context breakdown" className="col-span-full grid grid-cols-subgrid">
              {parts.map((part) => (
                <li key={part.id} className="col-span-full grid grid-cols-subgrid items-start rounded py-0.5"
                  style={{ background: active === part.id ? `color-mix(in oklab, ${part.color} 12%, transparent)` : undefined }}
                  onMouseEnter={() => setActive(part.id)} onMouseLeave={() => setActive(null)}>
                  <span className="min-w-0" title={part.label}>
                    <span className="block truncate">{part.label === "Autocompact buffer" ? "Compact buffer" : part.label}</span>
                    <span className="mt-px flex h-[3px] rounded-full bg-foreground/5" aria-hidden="true">
                      <span className="min-w-[3px] rounded-full" style={{ width: `${part.tokens / parts[0].tokens * 100}%`, background: part.color }} />
                    </span>
                  </span>
                  <span className="text-right font-medium">{k(part.tokens)}</span>
                  <span className="text-right text-muted-foreground">{percent(part.tokens, total)}</span>
                </li>
              ))}
            </ul>
            {hasMore && (
              <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
                className="col-span-full mt-1 grid grid-cols-subgrid items-center rounded-md py-1 text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                style={{ background: active === OTHER_ID ? `color-mix(in oklab, ${OTHER_COLOR} 15%, transparent)` : undefined }}
                onMouseEnter={() => otherTokens && setActive(OTHER_ID)} onMouseLeave={() => setActive(null)}>
                <span className="flex items-center gap-1 font-medium">
                  <svg viewBox="0 0 16 16" className={expanded ? "size-3.5 rotate-180" : "size-3.5"} aria-hidden="true">
                    <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {expanded ? "Less" : "More"}
                </span>
                {otherTokens > 0 && <>
                  <span className="text-right">{k(otherTokens)}</span>
                  <span className="text-right">{percent(otherTokens, total)}</span>
                </>}
              </button>
            )}
          </div>
        )}
      </div>
      {expanded && hasMore && (
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-1.5 border-t border-border pt-1 text-xs leading-5 @min-[340px]:gap-x-2.5 @min-[340px]:text-[13px]">
          <DetailRows title="Other usage" items={other} total={total} />
          <DetailRows title="Deferred · outside context" items={deferred} total={total} />
        </div>
      )}
    </>
  );
}

function DetailRows({ title, items, total }: { title: string; items: Cat[]; total: number }) {
  if (!items.length) return null;
  return (
    <div className="col-span-full grid grid-cols-subgrid">
      <h4 className="col-span-full mb-0.5 mt-1 text-xs font-medium text-muted-foreground">{title}</h4>
      {items.map((item) => (
        <div key={item.id} className="col-span-full grid grid-cols-subgrid">
          <span className="[overflow-wrap:anywhere]">{item.label.replace(/ \(deferred\)$/i, "")}</span>
          <span className="text-right font-medium">{k(item.tokens)}</span>
          <span className="text-right text-muted-foreground">{percent(item.tokens, total)}</span>
        </div>
      ))}
    </div>
  );
}

/** Категории контекста: снимок провайдера, для Codex — оценка по журналу сессии. */
function useCategories(threadId: string, head: HeadState | null, providerId: string | undefined): Cat[] {
  const rpc = useRpc<typeof rpcContract>();
  const usage = head?.contextWindowUsage;
  const snapshot = usage?.snapshot?.categories;
  const [weights] = usePoll(
    () => (providerId === "codex" && !snapshot ? rpc.call("codex_breakdown", { threadId }) : Promise.resolve(null)),
    15_000,
    [threadId, providerId, !!snapshot],
  );
  if (!usage) return [];
  if (snapshot) return snapshot.filter((x) => x.kind !== "free");
  const w = Object.entries(weights?.weights ?? {}).filter(([, v]) => v > 0);
  const sum = w.reduce((a, [, v]) => a + v, 0);
  return w.map(([label, v]) => ({ id: label, label, tokens: (usage.usedTokens * v) / sum }));
}

function WeekTiles({ stats, weekly }: { stats: WeekStats | null; weekly: LimitWindow | undefined }) {
  if (!stats?.ready || !weekly?.resetsAt || weekly.usedPercent <= 0 || stats.week <= 0) return null;
  const reset = Date.parse(weekly.resetsAt);
  const start = reset - 7 * 24 * HOUR;
  // Сколько токенов в 100% недельного лимита — по локальным журналам и проценту от провайдера.
  const limit = stats.week / (weekly.usedPercent / 100);
  const projected = stats.week * ((reset - start) / Math.max(HOUR, Date.now() - start));
  const tiles = [
    { label: "Week · this chat", tokens: stats.chat, color: "#c96442", bg: "rgba(201,100,66,0.10)" },
    { label: "Week · today", tokens: stats.today, color: BLUE, bg: "rgba(79,126,232,0.10)" },
    { label: "Week · by reset", tokens: projected, color: BLUE, bg: "rgba(79,126,232,0.10)" },
  ];
  return (
    <div className="mt-2.5 grid grid-cols-3 gap-1">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-md px-1.5 py-1 text-center leading-tight" style={{ background: t.bg }}>
          <div className="truncate text-[11px] text-muted-foreground">{t.label}</div>
          <div className="truncate">
            <span className="text-sm font-semibold" style={{ color: t.color }}>≈{Math.round((t.tokens / limit) * 100)}%</span>
            <span className="ml-1 text-[11px] text-muted-foreground">{k(t.tokens)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function ContextSection(props: {
  threadId: string;
  head: HeadState | null;
  providerId: string | undefined;
  weekly: LimitWindow | undefined;
  refresh: () => void;
}) {
  const { threadId, head, providerId, weekly, refresh } = props;
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const [busy, setBusy] = useState(false);
  const usage = head?.contextWindowUsage;
  const cats = useCategories(threadId, head, providerId);
  const sessionId = usage?.snapshot?.providerSessionId ?? null;
  const [stats] = usePoll<WeekStats>(() => {
    if (!providerId || !weekly?.resetsAt) return Promise.resolve({ ready: false, chat: 0, today: 0, week: 0 });
    return rpc.call("week_stats", {
      threadId,
      providerId,
      sessionId,
      weekStart: Date.parse(weekly.resetsAt) - 7 * 24 * HOUR,
      todayStart: new Date().setHours(0, 0, 0, 0),
    });
  }, 30_000, [threadId, providerId, sessionId, weekly?.resetsAt]);
  if (!usage) return null;
  const total = usage.snapshot?.contextWindowTokens ?? usage.modelContextWindow;
  if (total <= 0) return null;
  const reserved = cats.reduce((sum, x) => x.kind === "reserved" ? sum + x.tokens : sum, 0);
  const free = usage.snapshot?.categories.find((x) => x.kind === "free")?.tokens ?? Math.max(0, total - usage.usedTokens - reserved);
  const estimated = usage.estimated || usage.snapshot?.estimated || (!usage.snapshot && cats.length > 0);
  const compact = () => {
    setBusy(true);
    sdk.threads.compact({ threadId }).finally(() => {
      setBusy(false);
      refresh();
    });
  };
  return (
    <section className="@container border-b border-border pb-2.5 pt-1 tabular-nums">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-muted-foreground">
          <h3 className="text-[15px] font-semibold text-foreground">Context</h3>
          <span className="rounded-full px-2 py-0.5 text-xs font-medium"
            style={{ color: `color-mix(in oklab, ${BLUE} 48%, var(--foreground))`, background: `color-mix(in oklab, ${BLUE} 11%, transparent)` }}>
            {estimated && "≈"}{percent(usage.usedTokens, total)} used
          </span>
          {usage.cost && <span>{usage.cost.amount.toFixed(2)} {usage.cost.currency}</span>}
        </div>
        <button type="button" disabled={busy} onClick={compact}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-xs font-medium hover:bg-secondary disabled:opacity-50">
          <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
          </svg>
          {busy ? "Compacting…" : "Compact"}
        </button>
      </div>
      <ContextChart key={threadId} cats={cats} total={total} used={usage.usedTokens} free={free} />
      <WeekTiles stats={stats} weekly={weekly} />
    </section>
  );
}

const TODO_ICON = { completed: "CircleCheck", in_progress: "CircleDot", pending: "Circle" } as const;
const TODO_TONE = { completed: "text-success", in_progress: "text-primary", pending: "text-muted-foreground" } as const;
const RUNNING = new Set(["running", "pending", "paused"]);
const FAILED = new Set(["failed", "killed"]);
const ACTIVE_THREAD = new Set(["active", "starting", "pending", "stopping"]);
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

type Todo = { id: string; text: string; status: "pending" | "in_progress" | "completed" };
type ChildThreads = Awaited<ReturnType<Sdk["threads"]["list"]>>;
/** Работа сбоку от задач: фоновые команды и агенты провайдера, дочерние треды bb. */
type Job = { agent?: Agent; key: string; label: string; note: string; icon: string; stop?: () => void; open?: () => void };
type Past = { label: string; at: number | null; failed: boolean };

/** Когда пункт впервые замечен завершённым — для истории, если источник времени не отдаёт. */
function useFirstSeen(threadId: string, labels: string[]): Record<string, number> {
  const key = `thread-panel:seen:${threadId}`;
  const [seen, setSeen] = useState<Record<string, number>>(() => JSON.parse(localStorage.getItem(key) ?? "{}"));
  const fresh = labels.filter((l) => !(l in seen));
  useEffect(() => {
    if (fresh.length === 0) return;
    const next = { ...seen, ...Object.fromEntries(fresh.map((l) => [l, Date.now()])) };
    // Держим 200 последних меток, чтобы localStorage не рос.
    const trimmed = Object.fromEntries(Object.entries(next).sort(([, a], [, b]) => b - a).slice(0, 200));
    localStorage.setItem(key, JSON.stringify(trimmed));
    setSeen(trimmed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fresh.join("\n")]);
  return seen;
}

function JobRow({ job, indent }: { job: Job; indent: boolean }) {
  const target = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (job.agent && target.current) return followLaunch(job.agent, target.current);
  }, [job.agent]);
  const label = <span className="min-w-0 flex-1 truncate" title={job.label}>{job.label}</span>;
  return (
    <li ref={target} data-agent-row={job.agent?.row} className={`flex items-center gap-2.5 rounded-md text-sm ${indent ? "pl-6" : ""}`}>
      <Icon name={job.icon} className="size-4 shrink-0" style={{ color: BLUE }} />
      {job.open ? <button type="button" onClick={job.open} className="flex min-w-0 flex-1 text-left hover:text-primary">{label}</button> : label}
      <span className="shrink-0 text-success">{job.note}</span>
      {job.stop && (
        <button type="button" aria-label={`Stop ${job.label}`} onClick={job.stop}
          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
          <Icon name="Square" className="size-3.5" />
        </button>
      )}
    </li>
  );
}

/** Как в Desktop: работа — под задачей «в работе»; без задач — группой Background. */
function TasksSection({ todos, jobs }: { todos: Todo[]; jobs: Job[] }) {
  const done = todos.filter((t) => t.status === "completed").length;
  const host = todos.findIndex((t) => t.status === "in_progress");
  const loose = host < 0 ? jobs : [];
  return (
    <Section title="Tasks" aside={todos.length ? <span className="text-sm text-muted-foreground">{done}/{todos.length}</span> : undefined}>
      {todos.length === 0 && loose.length === 0 && <div className="text-sm text-muted-foreground">No tasks yet</div>}
      <ul className="space-y-2">
        {todos.map((t, i) => [
          <li key={t.id} className="flex items-start gap-2.5 text-sm">
            <Icon name={TODO_ICON[t.status]} className={`mt-0.5 size-4 shrink-0 ${TODO_TONE[t.status]}`} />
            <span className={`flex-1 ${t.status === "in_progress" ? "" : "text-muted-foreground"}`}>{t.text}</span>
            {t.status === "in_progress" && <span className="text-success">Running</span>}
          </li>,
          i === host ? jobs.map((j) => <JobRow key={j.key} job={j} indent />) : null,
        ])}
      </ul>
      {loose.length > 0 && (
        <div className={todos.length ? "mt-3" : ""}>
          <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
            Background <span className="h-px flex-1 bg-border" />
          </div>
          <ul className="space-y-2">{loose.map((j) => <JobRow key={j.key} job={j} indent={false} />)}</ul>
        </div>
      )}
    </Section>
  );
}

/** История: завершённая работа — выполненные задачи, закончившиеся агенты и команды; новые сверху. */
function HistorySection({ past }: { past: Past[] }) {
  const [all, setAll] = useState(false);
  if (past.length === 0) return null;
  const shown = all ? past : past.slice(0, 5);
  const today = new Date().setHours(0, 0, 0, 0);
  return (
    <Section title="History">
      <ul className="space-y-1.5">
        {shown.map((x) => (
          <li key={x.label} className="flex items-center gap-2.5 text-sm">
            <Icon name={x.failed ? "CircleX" : "CircleCheck"} className={`size-4 shrink-0 ${x.failed ? "text-destructive-text" : "text-success"}`} />
            <span className="min-w-0 flex-1 truncate text-muted-foreground" title={x.label}>{x.label}</span>
            {x.failed && <span className="shrink-0 text-destructive-text">Failed</span>}
            {x.at !== null && (
              <span className="shrink-0 tabular-nums text-muted-foreground">{x.at >= today ? time(x.at) : day(x.at)}</span>
            )}
          </li>
        ))}
      </ul>
      {past.length > 5 && (
        <button type="button" onClick={() => setAll(!all)} className="mt-1.5 text-xs text-muted-foreground hover:text-foreground">
          {all ? "Show less" : `Show ${past.length - 5} more`}
        </button>
      )}
    </Section>
  );
}

// Codex отдаёт код тарифа (self_serve_business_prolite), а не название: переводим известные части.
const PLAN_WORDS: Record<string, string> = {
  free: "Free", go: "Go", plus: "Plus", pro: "Pro", prolite: "Pro Lite", team: "Business", business: "Business",
  enterprise: "Enterprise", edu: "Edu",
};
export function planTitle(label: string | null): string | null {
  if (!label) return null;
  if (!/_/.test(label) && label !== label.toLowerCase()) return label; // уже название, как «Team» у Claude
  const words = label.toLowerCase().replace(/^self_serve_/, "").split("_");
  const known = words.map((w) => PLAN_WORDS[w]);
  // shortcut: незнакомый код не угадываем и не показываем; добавить слово в PLAN_WORDS, когда встретится
  return known.every(Boolean) ? [...new Set(known)].join(" · ") : null;
}
const planName = (label: string | null) => {
  const title = planTitle(label);
  return title ? <span className="text-sm text-muted-foreground">{title}</span> : undefined;
};

function LimitsSection({ entry }: { entry: UsageEntry | undefined }) {
  if (!entry || entry.status !== "ok" || entry.windows.length === 0) return null;
  return (
    <Section title="Limits" aside={planName(entry.planLabel)}>
      <div className="space-y-4">
        {entry.windows.map((w, i) => {
          const full = fullAt(w);
          const reset = w.resetsAt ? Date.parse(w.resetsAt) : null;
          const color = COLORS[i % COLORS.length];
          return (
            <div key={w.label} className="text-sm">
              <div className="flex gap-2">
                <span className="flex-1 truncate">{w.label}</span>
                {full ? (
                  <span className="text-destructive-text">full by {reset && reset - Date.now() > 24 * HOUR ? day(full) : time(full)}</span>
                ) : reset ? (
                  <span className="text-muted-foreground">resets {reset - Date.now() > 24 * HOUR ? day(reset) : time(reset)}</span>
                ) : null}
                <span className="w-10 text-right tabular-nums" style={{ color }}>{Math.round(w.usedPercent)}%</span>
              </div>
              <div className="mt-2 h-1 rounded-full" style={{ background: `color-mix(in oklch, ${color} 15%, transparent)` }}>
                <div className="h-1 rounded-full" style={{ width: `${Math.min(100, w.usedPercent)}%`, background: color }} />
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function Row({ icon, label, value }: { icon: string; label: string; value: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 text-sm">
      <Icon name={icon} className="size-4 shrink-0 text-muted-foreground" />
      <span>{label}</span>
      <span className="ml-auto min-w-0 truncate text-muted-foreground">{value}</span>
    </div>
  );
}

function EnvironmentSection({ environmentId, providerId }: { environmentId: string; providerId: string | undefined }) {
  const env = experimental_useEnvironment(environmentId).environment;
  return (
    <Section title="Environment">
      <div className="space-y-2.5">
        {providerId && <Row icon="Bot" label="Agent" value={providerId} />}
        {env?.host && !env.host.local && <Row icon="Server" label="Machine" value={env.host.name} />}
        {env?.path && <Row icon="Folder" label={env.isWorktree ? "Worktree" : "Folder"} value={env.path.split("/").pop()} />}
        {env?.branchName && <Row icon="GitBranch" label="Branch" value={env.branchName} />}
        {env?.unavailableLabel && <Row icon="CircleAlert" label="Status" value={env.unavailableLabel} />}
      </div>
    </Section>
  );
}

function SessionPanel({ threadId }: { threadId: string }) {
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const thread = experimental_useThread(threadId).thread;
  const providerId = thread?.providerId;
  const [head, refresh] = usePoll<HeadState>(() => sdk.threads.experimental_headState({ threadId }), 5000, [threadId]);
  const [usage] = usePoll<Usage>(
    () => (providerId ? sdk.system.usageLimits({ providerId }) : Promise.resolve({} as Usage)),
    60_000,
    [providerId],
  );
  const [own] = usePoll(() => rpc.call("tasks_get", { threadId }), 5000, [threadId]);
  const [tasks, refreshTasks] = usePoll<Tasks>(() => sdk.threads.experimental_backgroundTasks.list({ threadId }), 5000, [threadId]);
  const [children] = usePoll<ChildThreads>(
    () => sdk.threads.list({ parentThreadId: threadId, includeHidden: true, limit: 50 }),
    10_000,
    [threadId],
  );

  // Список провайдера (TodoWrite, план Codex) важнее; иначе — список из session_tasks_update.
  const native = head?.pendingTodos?.items ?? [];
  const todos: Todo[] = native.length ? native : (own?.tasks ?? []).map((t, i) => ({ id: String(i), ...t }));
  const background = tasks?.backgroundTasks ?? [];
  const threads = Array.isArray(children) ? children : [];

  const agents = useRunningAgents(threadId, ACTIVE_THREAD.has(thread?.status ?? ""));
  const jobs: Job[] = [
    ...agents.map((agent) => {
      const task = background.find(t => agent.row === threadId + ":delegation:" + t.itemId);
      return {
        key: agent.row, label: agent.label, icon: "UserRound", note: task ? cap(task.taskStatus) : "Running", agent,
        stop: task?.stoppable ? () => void sdk.threads.experimental_backgroundTasks.stop({ threadId, itemId: task.itemId }).finally(refreshTasks) : undefined,
      };
    }),
    ...background.filter((t) => RUNNING.has(t.taskStatus) && !agents.some(a => a.row === threadId + ":delegation:" + t.itemId)).map((t) => ({
      key: t.itemId,
      label: t.description,
      note: cap(t.taskStatus),
      icon: "Clock",
      stop: t.stoppable ? () => void sdk.threads.experimental_backgroundTasks.stop({ threadId, itemId: t.itemId }).finally(refreshTasks) : undefined,
    })),
    ...threads.filter((t) => ACTIVE_THREAD.has(t.status)).map((t) => ({
      key: t.id,
      label: experimental_threadDisplayTitle(t),
      note: "Running",
      icon: "Clock",
      open: () => navigate.toThread(t.id),
    })),
  ];

  const ended = background.filter((t) => !RUNNING.has(t.taskStatus));
  const nativeDone = native.filter((t) => t.status === "completed").map((t) => t.text);
  const seen = useFirstSeen(threadId, [...ended.map((t) => t.description), ...nativeDone]);
  const current = new Set([...todos.map((t) => t.text), ...jobs.map((j) => j.label)]);
  const pastAll: Past[] = [
    ...(own?.done ?? []).map((x) => ({ label: x.label, at: x.at, failed: false })),
    ...nativeDone.map((label) => ({ label, at: seen[label] ?? null, failed: false })),
    ...ended.map((t) => ({ label: t.description, at: seen[t.description] ?? null, failed: FAILED.has(t.taskStatus) })),
    ...threads.filter((t) => !ACTIVE_THREAD.has(t.status)).map((t) => ({
      label: experimental_threadDisplayTitle(t),
      at: t.statusChangedAt,
      failed: t.status === "error",
    })),
  ];
  // Как в Desktop: то, что ещё в списке задач или в работе, в историю не попадает; новые сверху.
  const byLabel = new Map<string, Past>();
  for (const x of pastAll) if (!current.has(x.label) && !byLabel.has(x.label)) byLabel.set(x.label, x);
  const past = [...byLabel.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

  const entry = providerId ? usage?.[providerId] : undefined;
  const weekly = entry?.status === "ok" ? entry.windows.find((w) => /week/i.test(w.label)) : undefined;
  return (
    <div className="flex flex-col px-1">
      <ContextSection threadId={threadId} head={head} providerId={providerId} weekly={weekly} refresh={refresh} />
      <TasksSection todos={todos} jobs={jobs} />
      <LimitsSection entry={entry} />
      <HistorySection past={past} />
      <EnvironmentSection environmentId={thread?.environmentId ?? ""} providerId={providerId} />
    </div>
  );
}

const SESSION_TAB = { id: "session", context: { kind: "thread" }, availability: "fixed" } as const;
const OPENED_KEY = "thread-panel:opened";

// Открывает Session при первом показе треда в этом окне; дальше выбор вкладки остаётся за человеком.
function AutoOpenSession({ threadId }: { threadId: string }) {
  const panel = experimental_useAppPanel();
  useEffect(() => {
    const opened: string[] = JSON.parse(localStorage.getItem(OPENED_KEY) ?? "[]");
    if (opened.includes(threadId)) return;
    if (panel.openTab({ tab: SESSION_TAB })) {
      // Держим последние 2000 тредов, чтобы список не рос бесконечно.
      localStorage.setItem(OPENED_KEY, JSON.stringify([...opened, threadId].slice(-2000)));
    }
  }, [threadId, panel]);
  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_tab({ ...SESSION_TAB, title: "Session", icon: "PanelRight", component: SessionPanel });
  app.slots.experimental_threadHeaderRow({ id: "auto-open-session", component: AutoOpenSession });
});
