import { useEffect, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { flyAgent } from "./agent-flight";

export type Agent = { row: string; label: string; started?: number; delay?: number };
const types = ["item/started", "item/completed", "item/delegation/completed", "turn/completed"] as const;

// Синхронных субагентов нет в списке фоновых команд. Снимок восстанавливает
// открытый тред без анимации, затем читаем только новые события.
export function useRunningAgents(threadId: string, active: boolean) {
  const sdk = useSdk();
  const [list, setList] = useState<Agent[]>([]);
  useEffect(() => {
    setList([]);
    if (!active) return;
    const agents = new Map<string, Agent>();
    const controller = new AbortController();
    const { signal } = controller;
    let cursor: number | undefined;
    let reading = false;
    let dirty = false;
    let retry = 0;
    let backoff = 1000;
    let nextLaunch = 0;
    function liveAgent(row: string, label: string): Agent {
      const started = performance.now();
      const delay = Math.max(0, nextLaunch - started);
      nextLaunch = started + delay + 130;
      // Для большой группы сохраняем все строки, но ограничиваем очередь анимаций.
      return delay > 650 ? { row, label } : { row, label, started, delay };
    }

    async function sync() {
      if (reading) { dirty = true; return; }
      clearTimeout(retry);
      reading = true;
      try {
        if (cursor === undefined) {
          const requestedAt = Date.now();
          const page = await sdk.threads.timeline({threadId, signal, segmentLimit: 1, includeNestedRows: true, deferContent: true});
          if (signal.aborted) return;
          cursor = page.maxSeq;
          agents.clear();
          for (const row of page.rows.flatMap(r => r.kind === "turn" ? r.children ?? [] : [r])) {
            if (row.kind === "work" && row.workKind === "delegation" && row.status === "pending") {
              const label = row.presentation?.title || row.description || row.subagentType || "Agent";
              const justStarted = dirty && row.createdAt >= requestedAt;
              agents.set(row.callId, justStarted ? liveAgent(row.id, label) : {row: row.id, label});
            }
          }
          setList(Array.from(agents.values()));
        } else {
          // Не загружаем результаты всех команд, пока активных агентов нет.
          const startsOnly = agents.size === 0;
          const rows = await sdk.threads.events.list({
            threadId, signal, afterSeq: cursor, types: startsOnly ? ["item/started"] : types,
          });
          if (signal.aborted) return;
          let changed = false;
          for (const row of rows) {
            cursor = row.seq;
            if (row.type === "turn/completed") {
              changed ||= agents.size > 0;
              agents.clear();
            } else if ("item" in row.data && row.data.item.type === "delegation") {
              const item = row.data.item;
              if (item.status === "pending") {
                const id = threadId + ":delegation:" + item.id;
                if (!agents.has(item.id)) agents.set(item.id, liveAgent(id, item.presentation?.title || item.label));
                if (startsOnly) {
                  // Завершение могло прийти в той же порции, что и запуск.
                  dirty = changed = true;
                  break;
                }
              } else agents.delete(item.id);
              changed = true;
            }
          }
          if (changed) setList(Array.from(agents.values()));
          if (rows.length === 100) dirty = true;
        }
        backoff = 1000;
      } catch {
        if (signal.aborted) return;
        cursor = undefined;
        dirty = false;
        retry = window.setTimeout(sync, backoff);
        backoff = Math.min(30_000, backoff * 2);
      } finally {
        reading = false;
        if (dirty && !signal.aborted) { dirty = false; void sync(); }
      }
    }
    const unsubscribe = sdk.subscribe({event: "thread:changed", threadId, callback({ changes, metadata }) {
      if (!changes.includes("events-appended")) return;
      if (cursor !== undefined && metadata?.timelineSequence !== undefined && metadata.timelineSequence <= cursor) return;
      const events = metadata?.eventTypes;
      if (!events || events.includes("item/started") || (agents.size || reading) && types.some(t => events.includes(t))) void sync();
    }});
    void sync();
    return () => { controller.abort(); clearTimeout(retry); unsubscribe(); };
  }, [sdk, threadId, active]);
  return list.filter(a => a.row.startsWith(threadId + ":"));
}

// Лента и панель монтируются независимо. Не запускаем перелёт повторно,
// если обновление списка задач переместило строку в другую группу.
const launched = new WeakSet<Agent>();
export function followLaunch(agent: Agent, target: HTMLElement) {
  const started = agent.started;
  if (started === undefined || launched.has(agent) || document.hidden) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
  const deadline = started + 950;
  let frame = 0;
  let cancel: (() => void) | undefined;
  function find() {
    if (performance.now() > deadline || reduced.matches || document.hidden || !target.isConnected) return;
    const rows = document.querySelectorAll(`[data-scroll-attached] [data-timeline-row-id="${CSS.escape(agent.row)}"]`);
    for (const row of Array.from(rows)) {
      if (row.closest('[inert], [aria-hidden="true"], [data-bb-document-hidden]')) continue;
      const icon = row.querySelector('svg:is([data-icon="UserRound"],[data-icon="UserRoundPlus"])');
      if (!icon) continue;
      const box = icon.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (!box.width || !row.contains(document.elementFromPoint(x, y))) continue;
      launched.add(agent);
      cancel = flyAgent({x, y}, target, agent.delay);
      return;
    }
    frame = requestAnimationFrame(find);
  }
  frame = requestAnimationFrame(find);
  return () => { cancelAnimationFrame(frame); cancel?.(); };
}
