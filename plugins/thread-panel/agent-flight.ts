type Point = { x: number; y: number };

// Значок отделяется от строки и по дуге опускается на иконку в списке задач.
export function flyAgent(from: Point, target: HTMLElement, delay = 0, speed = 1) {
  const rate = speed / 1.5;
  const reduce = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.setAttribute("data-agent-flight", target.dataset.agentRow ?? "");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:80;contain:strict";
  layer.innerHTML = `
    <svg width="100%" height="100%" fill="none" stroke-linecap="round" style="position:absolute;inset:0;overflow:visible">
      <path pathLength="1" stroke="#7191ed" stroke-width="8" opacity=".13"/>
      <path pathLength="1" stroke="#6387ec" stroke-width="2.5" opacity=".54"/>
      <circle r="20" stroke="#668aef" stroke-width="1.5"/>
      <g stroke="#6286ed" stroke-width="2.5">
        <path d="M0 -23v-7 M20 -12l6 -3 M20 12l6 3 M0 23v7 M-20 12l-6 3 M-20 -12l-6 -3"/>
      </g>
    </svg>
    <div style="position:absolute;top:-19px;left:-19px;display:grid;place-items:center;width:38px;height:38px;box-sizing:border-box;border:1.5px solid #ffffffdb;border-radius:14px;background:linear-gradient(145deg,#59a6fc,#446fe3 55%,#7656d5);box-shadow:0 5px 12px #3555ae44,0 1px 3px #10184c28;color:white">
      <svg width="23" height="23" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none">
        <circle cx="12" cy="7" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>
      </svg>
    </div>`;
  const [trail, line, ring, burst] = Array.from(layer.firstElementChild!.children);
  const badge = layer.lastElementChild as HTMLElement;
  line.setAttribute("stroke-dasharray", "0 0.34 0.66 1");
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const ease = (v: number) => 1 - (1 - clamp(v)) ** 3;
  const start = performance.now() + delay / rate;
  let frame = 0;
  let arrival: Animation | undefined;
  function stop() {
    cancelAnimationFrame(frame);
    arrival?.cancel();
    layer.remove();
    document.removeEventListener("visibilitychange", stop);
    reduce.removeEventListener("change", stop);
  }

  function draw(now: number) {
    const ms = (now - start) * rate;
    const icon = target.querySelector("svg");
    if (!icon?.isConnected || document.hidden || reduce.matches || ms >= 1430 ||
        target.closest('[inert], [aria-hidden="true"], [data-bb-document-hidden]')) return stop();
    if (ms < 0) { frame = requestAnimationFrame(draw); return; }
    const rect = icon.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (!rect.width || x <= from.x || x > innerWidth || y < 0 || y > innerHeight) return stop();
    if (!target.contains(document.elementFromPoint(x, y))) return stop();
    if (!layer.isConnected) document.body.append(layer);
    // При прокрутке или изменении ширины панели точка посадки следует за строкой.
    const dx = x - from.x;
    const dy = y - from.y;
    const lift = Math.min(210, dx * .38, Math.max(0, Math.min(y, from.y) - 30));
    const t = clamp((ms - 205) / 845);
    const u = t * t * (3 - 2 * t);
    const px = from.x + dx * u;
    const py = from.y + dy * u - 2 * lift * u * (1 - u);
    const pop = ease(ms / 205) + .16 * Math.sin(Math.PI * clamp(ms / 220));
    const size = pop * (1 - .62 * ease((ms - 895) / 170));
    badge.style.transform = `translate3d(${px}px,${py}px,0) scale(${size}) rotate(${-15 * (1 - ease(ms / 230)) + 13 * Math.sin(2 * Math.PI * u)}deg)`;
    badge.style.opacity = String(1 - clamp((ms - 1020) / 80));
    burst.setAttribute("transform", `translate(${from.x} ${from.y}) scale(${.42 + .86 * ease(ms / 340)})`);
    burst.setAttribute("opacity", String(Math.sin(Math.PI * clamp(ms / 350))));

    // У короткого следа обе границы движутся по той же кривой, что и значок.
    const tail = Math.max(0, u - .26 * Math.sin(Math.PI * t));
    const ax = from.x + dx * tail;
    const ay = from.y + dy * tail - 2 * lift * tail * (1 - tail);
    const midY = ay + (u - tail) * (dy - 2 * lift * (1 - 2 * tail)) / 2;
    const d = `M${ax} ${ay} Q${(ax + px) / 2} ${midY} ${px} ${py}`;
    trail.setAttribute("d", d);
    line.setAttribute("d", d);
    const landed = ease((ms - 1010) / 420);
    ring.setAttribute("transform", `translate(${x} ${y}) scale(${.3 + landed})`);
    ring.setAttribute("opacity", String(ms < 1010 ? 0 : .85 * (1 - landed)));
    if (ms >= 1010 && !arrival) {
      arrival = target.animate([
        { backgroundColor: "transparent" }, { backgroundColor: "#6286ed35", offset: .22 },
        { backgroundColor: "transparent" },
      ], {duration: 400 / rate, easing: "ease-out"});
    }
    frame = requestAnimationFrame(draw);
  }
  document.addEventListener("visibilitychange", stop);
  reduce.addEventListener("change", stop);
  frame = requestAnimationFrame(draw);
  return stop;
}
