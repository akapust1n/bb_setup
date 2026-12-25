// Сохраняем родные кнопки BB, чтобы выбор модели, поиск и переход
// к другому провайдеру выполнялись теми же обработчиками, что и раньше.
export const catalogStyles = `
[data-radix-popper-content-wrapper] [data-model-catalog]:not([data-effort-card]) {
  --picker-accent: #8752ea;
  --picker-tint: color-mix(in srgb, var(--picker-accent) 8%, var(--canvas));
  --picker-line: color-mix(in srgb, var(--ink) 10%, transparent);
  --picker-hover: color-mix(in srgb, var(--ink) 5%, transparent);
  &:has([data-provider-name=Claude][aria-pressed=true]) {--picker-accent:#c7603e}
  position:relative;
  box-sizing:border-box;
  width:min(254px,calc(100vw - 20px))!important;
  min-width:0!important;max-width:254px!important;
  height:auto!important;max-height:min(82dvh,var(--radix-popover-content-available-height,82dvh))!important;
  background:var(--canvas)!important;color:var(--ink);
  border:1px solid var(--picker-line)!important;border-radius:17px!important;
  box-shadow:0 12px 34px #00000012,0 2px 7px #0000000b!important;
  display:flex;flex-direction:column;padding:7px!important;overflow:hidden!important;
  font:400 13px/1.35 var(--font-sans);
  & button {cursor:pointer}
  & button:disabled {cursor:not-allowed}
  & button:focus-visible {outline:1.5px solid var(--picker-accent);outline-offset:-2px}
  & [data-provider-tabs] {
    order:-3;min-height:34px;margin:0 32px 7px;border:0!important;
    background:var(--picker-hover);border-radius:11px;display:flex;padding:3px;gap:2px;flex-shrink:0;
  }
  & [data-provider-tabs] > button:not([data-provider-name]) {display:none!important}
  & [data-provider-name] {
    flex:1 1 0;height:28px;width:auto;min-width:0;
    border:0!important;border-radius:8px;gap:5px;display:flex;align-items:center;justify-content:center;
    color:var(--muted-foreground);padding:0 4px;
  }
  & [data-provider-name]::after {content:attr(data-provider-name);font:500 12.5px/1.1 var(--font-sans)}
  & [data-provider-name] :is(img,svg) {width:16px!important;height:16px!important}
  & [data-provider-name=Claude] :is(img,svg,[data-provider-logo]) {color:#cc6846}
  & [data-provider-name][aria-pressed=true] {
    color:var(--ink);background:var(--canvas);
    box-shadow:0 1px 3px #0002,0 0 0 1px #00000006;
  }
  & [data-provider-name]:hover {color:var(--ink)}
  & [data-catalog-search] {
    border:0;padding:0 2px 6px;order:-2;
    & input {height:30px!important;font-size:13px!important;border-radius:8px;background:var(--picker-hover);box-shadow:none!important}
    & input:focus {box-shadow:0 0 0 1px var(--picker-accent) inset!important}
    & svg {left:8px;width:14px}
  }
  &:not([data-searching]) [data-catalog-search] {display:none!important}
  & [data-catalog-handoff] {padding:2px 4px 6px;border:none;font-size:12px;color:var(--muted-foreground)}
  & [data-catalog-body] {
    flex:1 1 auto!important;min-height:0;max-height:272px;
    overflow-y:auto!important;overscroll-behavior:contain;scrollbar-width:thin;
  }
  & [data-catalog-body] > :not([data-model-list]) {display:none!important}
  & [data-model-list] {
    flex:none!important;max-height:none!important;overflow:visible!important;
    margin:0;padding:0!important;
  }
  & [data-model-list] > :first-child:not(button):has(+button) {display:none}
  & [data-model-list] > button {
    box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;
    border-radius:9px!important;padding:0 11px!important;
    height:34px;min-height:34px;width:100%;gap:8px;
    font:400 13.5px/1.3 var(--font-sans)!important;letter-spacing:-.1px;
    transition:background-color .1s;
  }
  & [data-model-name] > span[data-label] {font-size:0}
  & [data-model-name] > span[data-label] > * {display:none}
  & [data-model-name] > span[data-label]::before {content:attr(data-label) / "";font:inherit;font-size:13.5px}
  & [data-model-list] > button:is(:hover,[aria-selected=true]) {background:var(--picker-hover)!important}
  & [data-model-list] > button:has(.opacity-100) {
    font-weight:500!important;background:var(--picker-tint)!important;
    & svg {color:var(--picker-accent)!important;height:16px;width:16px}
  }
  &:not([data-searching]):not([data-expanded]) [data-older-model],
  & [data-native-more] {display:none!important}
  & .catalog-tools {display:contents}
  & .catalog-tools button {
    background:none;border:none;display:flex;align-items:center;justify-content:center;
    border-radius:8px;color:var(--muted-foreground);width:28px;height:28px;top:10px;
    position:absolute;
  }
  & .catalog-tools button[hidden] {display:none}
  & .catalog-tools button:hover {background:var(--picker-hover);color:var(--ink)}
  & .catalog-tools svg {width:16px;height:16px}
  & .catalog-back {left:7px}
  & .catalog-search {right:7px}
  & .catalog-search[aria-pressed=true] {background:var(--picker-tint);color:var(--picker-accent)}
  & .catalog-tools .catalog-more {
    justify-content:space-between;width:100%;height:30px;flex-shrink:0;top:auto;
    padding:0 11px;position:relative;order:5;margin-top:8px;font-size:12.5px;
  }
  & .catalog-more::before {content:"";position:absolute;top:-4px;height:1px;left:9px;right:9px;background:var(--picker-line)}
  & .catalog-more svg {width:14px}
  & .catalog-more[aria-expanded=true] svg {transform:rotate(180deg)}
  &:not(:has([data-provider-tabs])) .catalog-tools {display:flex;order:-4;min-height:34px}
  &:not(:has([data-provider-tabs])) .catalog-more {position:static;width:auto;margin:0 auto}
}
`;

function iconButton(name: string, label: string, path: string) {
  const button = document.createElement("button");
  button.className = "catalog-" + name;
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  return button;
}

export function modelName(raw: string) {
  return raw.replace(/^(?:GPT-)?(\d+(?:\.\d+)?)[- ](Astra|Sol|Terra|Luna)$/i,"GPT-$1 $2");
}

export function mountCatalog(panel: HTMLElement, trigger: HTMLElement, backToCard: () => void) {
  const russian = trigger.getAttribute("aria-label")?.startsWith("Провайдер");
  const tools = document.createElement("div");
  tools.className = "catalog-tools";
  const back = iconButton("back", russian ? "Назад" : "Back", "m14 5-7 7 7 7");
  const search = iconButton("search", russian ? "Поиск моделей" : "Search models", "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM16 16l5 5");
  const more = iconButton("more", "", "m6 9 6 6 6-6");
  const caption = document.createTextNode("");
  more.prepend(caption);
  tools.append(back,search,more);
  panel.append(tools);
  panel.setAttribute("data-model-catalog","");
  let input: HTMLInputElement | null;
  let expanded = false;
  let searching = false;
  let previousList: HTMLElement | null = null;

  function update() {
    const tabs = panel.querySelector<HTMLElement>('[role=group]:has(>button[title][aria-pressed])');
    if (tabs) {
      tabs.setAttribute("data-provider-tabs","");
      for (const tab of tabs.querySelectorAll<HTMLButtonElement>("button[title]")) {
        const name = /codex/i.test(tab.title) ? "Codex" : /claude/i.test(tab.title) ? "Claude" : "";
        if (name) tab.dataset.providerName = name;
        else tab.removeAttribute("data-provider-name");
      }
    }
    input = panel.querySelector<HTMLInputElement>('input[role=combobox]');
    if (input?.parentElement?.parentElement?.parentElement === panel) input.parentElement.parentElement.setAttribute("data-catalog-search","");
    search.hidden = !input;
    const exit = panel.querySelector<HTMLButtonElement>('button[aria-label="Exit handoff"],button[aria-label*="передач" i]');
    exit?.parentElement?.setAttribute("data-catalog-handoff","");
    const list = panel.querySelector<HTMLElement>('[role=listbox],.overscroll-contain:has(>button[id*="-opt-"])');
    if (list && list !== previousList) {
      previousList = list;
      expanded = false;
      searching = !!input?.value;
    }
    list?.setAttribute("data-model-list","");
    list?.parentElement?.setAttribute("data-catalog-body","");
    let count = 0;
    let hasMore = false;
    for (const row of list?.querySelectorAll<HTMLButtonElement>(":scope > button") ?? []) {
      const label = row.querySelector<HTMLElement>("span.truncate");
      if (!label || row.getAttribute("aria-haspopup") === "menu") {
        row.setAttribute("data-native-more","");
        continue;
      }
      const raw = label.textContent?.trim() || "";
      const name = modelName(raw);
      if (name !== raw) label.dataset.label = name;
      else label.removeAttribute("data-label");
      row.dataset.modelName = name;
      const selected = !!row.querySelector(".opacity-100");
      const older = !selected && (count >= 4 || / alias$/i.test(name));
      if (!older) count++;
      row.toggleAttribute("data-older-model", older);
      hasMore ||= older;
    }
    panel.toggleAttribute("data-expanded",expanded);
    panel.toggleAttribute("data-searching",searching);
    search.setAttribute("aria-pressed",String(searching));
    more.hidden = searching || !hasMore;
    more.setAttribute("aria-expanded",String(expanded));
    const text = expanded ? (russian ? "Свернуть" : "Show fewer") : (russian ? "Ещё модели" : "More models");
    if (caption.data !== text) caption.data = text;
    more.setAttribute("aria-label",text);
    back.onclick = () => {
      if (exit) exit.click();
      else backToCard();
    };
  }

  function toggleSearch() {
    if (!input) return;
    searching = !searching;
    if (!searching && input.value) {
      // Очистка через стандартное событие обновляет и фильтр в React.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")?.set?.call(input,"");
      input.dispatchEvent(new Event("input",{bubbles:true}));
    }
    update();
    if (searching) input?.focus();
    else search.focus();
  }

  search.onclick = toggleSearch;
  more.onclick = () => {
    expanded = !expanded;
    update();
    if (!expanded) panel.querySelector("[data-catalog-body]")?.scrollTo?.(0,0);
  };
  function onKey(event: KeyboardEvent) {
    if (!searching && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      const rows = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-model-name]:not(:disabled)'))
        .filter(row => expanded || !row.hasAttribute("data-older-model"));
      if (!rows.length) return;
      event.preventDefault();
      event.stopPropagation();
      const current = rows.findIndex(row => row === document.activeElement);
      const next = event.key === "ArrowDown" ? current + 1 : current < 0 ? rows.length - 1 : current - 1;
      rows[(next + rows.length) % rows.length].focus();
    } else if (event.key === "Escape" && searching) {
      event.preventDefault();
      event.stopPropagation();
      toggleSearch();
    } else if (!searching && input && event.key.length === 1 && /[\p{L}\d]/u.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      toggleSearch();
    }
  }
  // Повторное нажатие на провайдера исходного диалога завершает предпросмотр.
  function onProviderClick(event: MouseEvent) {
    const target = event.target as HTMLElement | null;
    const tab = target?.closest<HTMLButtonElement>("[data-provider-name]");
    const exit = panel.querySelector<HTMLButtonElement>("[data-catalog-handoff] button");
    if (tab && exit && /current thread|текущий диалог/i.test(tab.title)) {
      event.stopPropagation();
      exit.click();
    }
  }
  panel.addEventListener("click",onProviderClick,true);
  panel.addEventListener("keydown",onKey,true);
  update();
  const observer = new MutationObserver(update);
  observer.observe(panel,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["class","title"]});
  requestAnimationFrame(() => {
    if (tools.isConnected && !searching) {
      const selected = panel.querySelector<HTMLButtonElement>('[data-model-name]:has(.opacity-100)');
      (selected || panel.querySelector<HTMLButtonElement>('[data-provider-name][aria-pressed=true]'))?.focus({preventScroll:true});
    }
  });
  return () => {
    observer.disconnect();
    panel.removeEventListener("keydown",onKey,true);
    panel.removeEventListener("click",onProviderClick,true);
    panel.removeAttribute("data-model-catalog");
    panel.removeAttribute("data-expanded");
    panel.removeAttribute("data-searching");
    tools.remove();
  };
}
