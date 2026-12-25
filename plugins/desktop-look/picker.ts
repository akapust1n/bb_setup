import { catalogStyles, modelName, mountCatalog } from "./catalog.ts";

const triggerSelector = 'button[aria-label^="Provider, model"],button[aria-label^="Провайдер, модель"]';
const ultracodeIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">
  <path d="M1.5 1.6a.8.8 0 0 1 .8-.8h2.2a.8.8 0 0 1 .8.8v7.1c0 2.1 1 3.2 2.7 3.2s2.7-1.1 2.7-3.2V1.6a.8.8 0 0 1 .8-.8h2.2a.8.8 0 0 1 .8.8v7.2c0 4.2-2.4 6.5-6.5 6.5s-6.5-2.3-6.5-6.5Z"/>
</svg>`;

export const pickerStyles = catalogStyles + `
/* В режиме Fast BB заменяет логотип провайдера молнией. */
:is(${triggerSelector}) > span[title^="Codex:" i]:has(> [data-icon="Zap"]):not(:has([data-provider-logo])) {
  & > [data-icon="Zap"] {order:-1}
  &::before {
    content:"";flex:none;width:16px;height:16px;background:currentColor;
    mask:url("/api/v1/system/providers/codex/logo") center/contain no-repeat;
  }
}
/* BB отдаёт Ultracode вместо уровня рассуждения. В карточке ему тоже соответствует Extra High. */
.dark :is(${triggerSelector},.effort-ultracode) {--uc-fill:linear-gradient(145deg,#bc9aff,#8450db)}
:is(${triggerSelector}) > span[title*="Ultracode" i]::before,
.effort-options .effort-ultracode::before {
  content:"";flex:none;width:16px;height:16px;
  mask:url("data:image/svg+xml,${encodeURIComponent(ultracodeIcon)}") center/contain no-repeat;
  background:
    linear-gradient(110deg,transparent 38%,#9960ee 47%,#dfc6ff 50%,#9960ee 53%,transparent 62%) 100% 50% / 300% 100% no-repeat,
    var(--uc-fill,linear-gradient(145deg,#6626b5,#35106d));
}
.effort-options .effort-ultracode[aria-checked=false]::before {filter:grayscale(1);opacity:.8}
:is(${triggerSelector}) > span[title*="Ultracode" i] {
  & > [data-promptbox-hide-compact] {display:none!important}
  &::after {content:"Extra High";flex:none;color:var(--subtle-foreground)}
}
@media (prefers-reduced-motion:no-preference) {
  :is(${triggerSelector}) > span[title*="Ultracode" i]::before,
  .effort-options .effort-ultracode[aria-checked=true]::before {
    animation:effort-ultracode-shine 5s ease-in-out infinite;
  }
  :is(${triggerSelector}) > span[title^="Codex:" i] > [data-icon="Zap"],
  .effort-ui .effort-speed[aria-pressed=true] svg {
    mask:linear-gradient(110deg,#000 37%,#0006 50%,#000 63%) 100% 50% / 300% 100% no-repeat;
    animation:effort-glint 5s ease-in-out infinite;
  }
}
@keyframes effort-ultracode-shine {
  0%,80% {background-position:100% 50%,center}
  100% {background-position:0% 50%,center}
}
@keyframes effort-glint {
  0%,80% {mask-position:100% 50%;filter:brightness(1)}
  90% {filter:brightness(1.22)}
  100% {mask-position:0% 50%;filter:brightness(1)}
}
[data-radix-popper-content-wrapper] [data-effort-card] {
  width:min(254px,calc(100vw - 20px))!important;
  max-width:254px!important;min-width:0!important;height:auto!important;max-height:calc(100dvh - 12px)!important;
  background:var(--canvas)!important;border-radius:17px!important;
  border:1px solid color-mix(in srgb,var(--ink) 9%,transparent)!important;
  box-shadow:0 12px 34px #00000011,0 2px 6px #00000009!important;
  overflow:auto!important;padding:0!important;
  & > :not(.effort-ui) {display:none!important}
}
.effort-ui {
  --purple:#9352ff;
  --quiet:color-mix(in srgb,var(--ink) 62%,var(--canvas));
  --hover:color-mix(in srgb,var(--ink) 5%,transparent);
  --line:color-mix(in srgb,var(--ink) 9%,transparent);
  position:relative;display:flex;align-items:center;flex-direction:column;
  padding:10px 12px 13px;line-height:1.25;color:var(--ink);font-family:var(--font-sans);
  & button {cursor:pointer;display:flex;align-items:center;justify-content:center;border:0;background:none;padding:0;border-radius:8px;transition:background-color .14s,color .14s}
  & button:focus-visible, & input:focus-visible {outline:1px solid #9352ff55;outline-offset:1px}
  & button:hover {background:var(--hover);color:var(--ink)}
  & .effort-action {position:absolute;top:7px;width:26px;height:26px;color:#909090}
  & .effort-action svg {width:15px;height:15px}
  & .effort-speed {left:4px;color:#909090;transition:color .14s}
  & .effort-speed svg {fill:transparent;stroke:currentColor;stroke-width:1.65;stroke-linejoin:round;transition:fill .14s}
  & .effort-speed[aria-pressed=true] {color:var(--purple)}
  & .effort-speed[aria-pressed=true] svg {fill:currentColor}
  & .effort-reset {right:7px}
  & .effort-label {font-size:14px;line-height:20px;color:var(--purple);font-weight:500}
  & .effort-model {
    color:var(--quiet);max-width:100%;height:24px;margin:0 0 11px;gap:6px;
    font:400 13px/1.2 var(--font-sans)!important;padding:0 7px;
  }
  & .effort-model span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  & .effort-model::after {content:"";flex:none;height:5px;width:5px;border:solid currentColor;border-width:1.4px 1.4px 0 0;transform:rotate(45deg);opacity:.65}
  &:not([data-claude]) .effort-model {
    display:grid;grid-template-columns:minmax(0,auto) 5px;grid-template-rows:20px 17px;
    max-width:calc(100% - 48px);height:40px;gap:0 5px;
    font-size:12px!important;color:var(--quiet);border-radius:7px;
    & .effort-label {grid-column:1/-1;justify-self:center;white-space:nowrap}
    &::after {margin-right:1px}
  }
  & .effort-bar {width:100%;position:relative;height:24px;border-radius:20px;background:var(--hover)}
  & .effort-fill {position:absolute;inset:0;border-radius:inherit;overflow:hidden;pointer-events:none;
    background:radial-gradient(ellipse at 5% 5%,#aac0ffbb,transparent 44%),radial-gradient(ellipse at 48% 0%,#622bc8,transparent 50%),linear-gradient(105deg,#73a2ff,#863bff 55%,#7966ff)}
  & .effort-fill::before {content:"";position:absolute;left:0;top:0;height:2px;width:2px;border-radius:50%;
    box-shadow:6px 18px #fff6,14px 17px white,38px 6px #fff6,57px 16px #fff6,66px 5px #fffc,70px 11px #fff6,77px 4px #fff8,87px 13px #fff7,108px 14px #fff9,121px 15px white,128px 16px #fffa,141px 14px white,159px 11px #fff8,172px 14px white,183px 5px #fff8,193px 7px #fffa,211px 16px white}
  & .effort-stream {position:absolute;inset:0;border-radius:inherit;pointer-events:none;overflow:hidden}
  @media (prefers-reduced-motion:no-preference) {
    &[data-fast] .effort-fill::before {animation:effort-stars 1.8s linear infinite}
    &[data-fast] .effort-stream::after {
      content:"";position:absolute;inset:0;
      background:radial-gradient(circle at 48% 68%,white 1px,transparent 1.6px),
        radial-gradient(circle at 53% 32%,#fff 1px,transparent 1.5px),
        linear-gradient(110deg,transparent 24%,#a495ff35 41%,#ffffff90 50%,#907fff22 57%,transparent 70%);
      animation:effort-shine 1.8s ease-in-out infinite;
    }
  }
  & input[type=range] {appearance:none!important;position:absolute;inset:-2px -2px;width:calc(100% + 4px);height:28px!important;cursor:pointer;background:transparent!important;margin:0;padding:0;border:0;border-radius:20px;box-shadow:none!important}
  & input::-webkit-slider-thumb {appearance:none;width:28px;height:28px;background:white;border-radius:50%;border:1px solid #0002;box-shadow:0 1px 3px #0001}
}
.effort-ui[data-claude] {
  --clay:#cc6846;
  display:grid;grid-template-columns:1fr auto;align-items:center;
  padding:8px;
  & .effort-model {
    grid-area:1/1;justify-self:start;gap:8px;height:32px;
    letter-spacing:-.16px;color:var(--ink);margin:0;padding:0 9px 0 6px;
    font:550 14px/1.2 var(--font-sans)!important;
  }
  & .effort-model [data-provider-logo] {width:19px;height:19px;color:var(--clay)}
  & .effort-model::after {color:var(--quiet);opacity:.85}
  & .effort-reset {grid-area:1/2;position:static;justify-self:end;margin-right:2px}
  & .effort-caption, & .effort-label {grid-row:2;font-size:12.5px;line-height:18px;margin:8px 7px 0}
  & .effort-caption {grid-column:1;color:var(--quiet)}
  & .effort-label {grid-column:2;text-align:right;font-weight:500;color:var(--ink)}
  & .effort-bar {grid-area:3/1/4/-1;background:none;margin:1px 0 5px;height:28px}
  & .effort-bar::before, & .effort-fill::after {
    content:"";position:absolute;inset:11px 9px;border-radius:8px;background:var(--line);
  }
  & .effort-fill {background:none}
  & .effort-fill::before {display:none}
  & .effort-fill::after {background:var(--clay)}
  & .effort-stops {
    position:absolute;inset:0 10.5px;pointer-events:none;
    display:flex;justify-content:space-between;align-items:center;
  }
  & .effort-stops i {width:3px;height:3px;border-radius:50%;background:var(--canvas)}
  & input[type=range] {inset:0 3px;width:calc(100% - 6px)}
  & input::-webkit-slider-thumb {width:18px;height:18px;box-shadow:0 1px 4px #0002}
  & .effort-options {
    grid-area:4/1/5/-1;display:flex;justify-content:space-between;border-top:1px solid var(--line);padding-top:5px;
  }
  & .effort-options button:only-child {width:100%}
  & .effort-options button {
    height:33px;gap:9px;padding:0 7px;font:400 13px/1 var(--font-sans)!important;
  }
  & .effort-options svg {width:16px;height:16px;color:var(--quiet)}
  & .effort-options button::after {
    content:"";margin-left:auto;width:28px;height:17px;border-radius:12px;
    background:radial-gradient(circle at 8.5px 8.5px,white 6px,transparent 6.8px) 0 0 / 40px 100% no-repeat,
      color-mix(in srgb,var(--ink) 25%,var(--canvas));
    transition:background-position .16s,background-color .16s;
  }
  & .effort-options button[aria-checked=true]::after {background-position:11px 0;background-color:var(--clay)}
  & button:focus-visible, & input:focus-visible {outline-color:var(--clay)}
}
@keyframes effort-shine { from {transform:translateX(-80%)} to {transform:translateX(80%)} }
@keyframes effort-stars {
  0% {opacity:0;transform:translateX(-18px)}
  20%,80% {opacity:1}
  100% {opacity:0;transform:translateX(18px)}
}
`;

// В BB для Claude минимальный уровень рассуждений — Low.
const lastEffort = new WeakMap<HTMLElement, {model:string, label:string}>();

function attach(panel: HTMLElement, trigger: HTMLElement, choices: HTMLButtonElement[], showModels: () => void) {
  const labelOf = (el: HTMLElement) => el.getAttribute("aria-label") || el.textContent || "";
  const checked = (el?: HTMLElement) => el?.getAttribute("aria-checked") === "true";
  const original = choices.find(checked);
  const nativeChoices = choices;
  const ultra = choices.find(el => /^ultra[ -]?code\b/i.test(labelOf(el).trim()));
  choices = choices.filter(el => el !== ultra);
  const extra = choices.findIndex(el => /extra high|xhigh|очень высок/i.test(labelOf(el)));
  const current = ultra && original === ultra ? extra : choices.findIndex(checked);
  const raw = trigger.querySelector("span.truncate")?.textContent?.trim();
  if (!raw || current < 0 || choices.length < 2) return;
  const model = modelName(raw);
  const claude = /^(Claude )?(Opus|Sonnet|Haiku|Fable)/i.test(raw);
  const fast = !claude
    ? panel.querySelector<HTMLButtonElement>('button[role=switch][aria-label*="fast" i],button[role=switch][aria-label*="быстр" i]') ?? undefined
    : undefined;
  const ui = document.createElement("div");
  ui.className = "effort-ui";
  ui.innerHTML = `
    <button type="button" class="effort-action effort-speed" aria-label="Fast mode" title="Fast mode">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.7 2.8c.9-1.1 2.6-.3 2.2 1L14.3 9h5c1.1 0 1.7 1.2 1 2.1L10.2 21.4c-.9 1-2.5.2-2.1-1.1L9.7 15h-5c-1.1 0-1.7-1.3-1-2.1Z"/></svg>
    </button>
    <output class="effort-label"></output>
    <button type="button" class="effort-action effort-reset" title="Restore previous effort" aria-label="Restore previous effort">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4v6h6M3 10a9 9 0 1 1 1 7"/></svg>
    </button>
    <button type="button" class="effort-model" title="Models and settings"><span></span></button>
    <div class="effort-bar"><div class="effort-fill"></div><div class="effort-stream"></div><input aria-label="Reasoning effort" type="range" min="0" step="1"></div>`;
  const slider = ui.querySelector("input")!;
  const speed = ui.querySelector<HTMLButtonElement>(".effort-speed")!;
  const fill = ui.querySelector<HTMLElement>(".effort-fill")!;
  const output = ui.querySelector("output")!;
  const modelButton = ui.querySelector<HTMLButtonElement>(".effort-model")!;
  modelButton.querySelector("span")!.textContent = model;
  if (claude) {
    ui.toggleAttribute("data-claude",true);
    const logo = trigger.querySelector("[data-provider-logo]")?.cloneNode(true);
    if (logo) modelButton.prepend(logo);
    const caption = document.createElement("span");
    caption.className = "effort-caption";
    caption.textContent = trigger.getAttribute("aria-label")?.startsWith("Провайдер") ? "Рассуждение" : "Reasoning";
    output.before(caption);
    const stops = document.createElement("div");
    stops.className = "effort-stops";
    stops.setAttribute("aria-hidden","true");
    for (const choice of choices) stops.append(document.createElement("i"));
    slider.before(stops);
  } else {
    // Обе строки открывают список одной кнопкой, в том числе с клавиатуры.
    modelButton.prepend(output);
    modelButton.setAttribute("aria-haspopup","listbox");
  }
  slider.max = String(choices.length - 1);
  slider.value = String(current);
  const options = document.createElement("div");
  options.className = "effort-options";
  function toggle(name:string, title:string, click:()=>void) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role","switch");
    if (name === "Ultracode") {
      button.className = "effort-ultracode";
      button.setAttribute("aria-label",name);
    } else {
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18c0-3-4-4-4-9a7 7 0 1 1 14 0c0 5-4 6-4 9ZM10 21h4"/></svg>`;
      button.append(name);
    }
    button.title = title;
    button.onclick = click;
    options.append(button);
    return button;
  }
  const low = choices.find(el => /^(low|низк.*)$/i.test(labelOf(el)));
  const high = choices.find(el => /^(high|высок.*)$/i.test(labelOf(el)));
  const thinking = claude && low ? toggle("Thinking","Off selects Low. Claude may still reason.",()=>{
    const selected = checked(ultra) ? ultra : choices.find(checked);
    if (!selected) return;
    if (selected !== low) {
      lastEffort.set(trigger, {model, label:labelOf(selected)});
      low.click();
      return;
    }
    const saved = lastEffort.get(trigger);
    const restore = saved?.model === model
      ? [...choices,ultra].find(el => el && labelOf(el) === saved.label)
      : undefined;
    (restore ?? high ?? choices.find(el => el !== low))?.click();
  }) : null;
  let previous = current;
  const ultraToggle = ultra && extra >= 0 ? toggle("Ultracode","Ultracode · Extra High + workflow orchestration",()=>{
    if (checked(ultra)) choices[previous].click();
    else {
      previous = slider.valueAsNumber;
      ultra.click();
    }
  }) : null;
  if (options.childElementCount) ui.append(options);
  function draw() {
    const i = slider.valueAsNumber;
    const label = labelOf(choices[i]);
    const accelerated = checked(fast);
    ui.toggleAttribute("data-fast",accelerated);
    speed.setAttribute("aria-pressed",String(accelerated));
    speed.title = accelerated ? "Fast mode on · Switch to standard" : "Fast mode off · Enable Fast";
    speed.disabled = !!fast?.disabled;
    thinking?.setAttribute("aria-checked",String(choices[i] !== low || checked(ultra)));
    ultraToggle?.setAttribute("aria-checked",String(checked(ultra)));
    output.value = label;
    slider.setAttribute("aria-valuetext",label);
    const ratio = i / (choices.length - 1);
    fill.style.clipPath = 'inset(0 calc(' + (100*(1-ratio)) + '% + ' + (24*ratio-12) + 'px) 0 0)';
  }
  if (!fast) speed.remove();
  speed.onclick = () => fast?.click();
  slider.oninput = draw;
  slider.onchange = () => choices[slider.valueAsNumber].click();
  ui.querySelector<HTMLButtonElement>(".effort-reset")!.onclick = () => {
    slider.value = String(current);
    draw();
    if (original && !checked(original)) original.click();
  };
  ui.onkeydown = event => { if (event.key !== "Escape") event.stopPropagation(); };
  modelButton.onclick = showModels;
  panel.setAttribute("data-effort-card","");
  panel.append(ui);
  draw();
  requestAnimationFrame(() => { if (ui.isConnected) slider.focus({preventScroll:true, focusVisible:false} as FocusOptions); });
  const watcher = new MutationObserver(() => {
    const next = checked(ultra) ? extra : choices.findIndex(checked);
    if (next >= 0) slider.value = String(next);
    draw();
  });
  for (const el of [...choices,fast,ultra]) {
    if (el) watcher.observe(el,{attributes:true,attributeFilter:["aria-checked","disabled"]});
  }
  return {ui, choices:nativeChoices, watcher};
}

function mountPicker(panel: HTMLElement, trigger: HTMLElement) {
  let card: ReturnType<typeof attach>;
  let closeCatalog: (() => void) | undefined;
  function clear() {
    closeCatalog?.();
    closeCatalog = undefined;
    card?.watcher.disconnect();
    card?.ui.remove();
    panel.removeAttribute("data-effort-card");
    card = undefined;
  }
  function showModels() {
    clear();
    closeCatalog = mountCatalog(panel,trigger,() => {
      clear();
      if (!showCard()) trigger.click();
    });
  }
  function readChoices() {
    const group = panel.querySelector('[aria-label="Reasoning"],[aria-label="Глубина рассуждений"]');
    if (!group) return [];
    return Array.from(group.querySelectorAll<HTMLButtonElement>('button[role=radio]'))
      .filter(el => !el.disabled && (el.getAttribute("aria-label") !== "Persistent" || el.getAttribute("aria-checked") === "true"));
  }
  function showCard(choices = readChoices()) {
    card = attach(panel,trigger,choices,showModels);
    return !!card;
  }
  function refresh() {
    if (closeCatalog) return;
    // BB может добавить Ultracode после загрузки возможностей модели.
    const choices = readChoices();
    if (card && card.choices.length === choices.length &&
        card.choices.every((el, i) => el === choices[i])) return;
    clear();
    if (!showCard(choices) && !panel.querySelector('[data-reasoning-loading-placeholder]') &&
        panel.querySelector('[role=listbox],button[id*="-opt-"]')) showModels();
  }
  refresh();
  return { panel, clear, refresh };
}

export function installPicker() {
  let current: ReturnType<typeof mountPicker> | undefined;
  function sync() {
    if (current?.panel.isConnected && current.panel.getAttribute("data-state") !== "closed") {
      current.refresh();
      return;
    }
    current?.clear();
    current = undefined;
    const trigger = document.querySelector<HTMLElement>(":is("+triggerSelector+")[aria-expanded=true]");
    const panel = document.getElementById(trigger?.getAttribute("aria-controls") || "");
    if (trigger && panel?.closest("[data-radix-popper-content-wrapper]") && panel.getAttribute("data-state") !== "closed") {
      current = mountPicker(panel,trigger);
    }
  }
  const observer = new MutationObserver(sync);
  observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["aria-expanded","aria-checked","disabled"]});
  sync();
  return () => {
    observer.disconnect();
    current?.clear();
  };
}
