// У встроенных вопросов и форм провайдеров один контракт, но разные обёртки.
const shell = 'section:is([data-testid="plugin-interaction-shell"],[data-testid="user-question-banner"])';
const formSelector = "[data-question-form]";
const fieldSelector = ":scope > div > fieldset";
const choice = fieldSelector + " button[aria-pressed]";
const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
let hintId = 0;

// Выделяем вопрос только в простом абзаце, полностью совпадающем с исходным текстом.
// Ссылки, код, разметку и фразы с несколькими вопросами не разбираем.
function emphasize(field: HTMLElement) {
  if (field.dataset.qmLength !== "long" || !Intl.Segmenter) return;
  const prompt = field.querySelector("legend")?.textContent;
  const p = field.querySelector("legend + .text-foreground p:only-child");
  const original = p?.firstChild;
  if (!p || !(original instanceof Text) || original.nextSibling || !prompt ||
      original.data !== prompt || prompt.split("?").length !== 2) return;
  const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const ask = Array.from(sentences.segment(prompt)).find(s => s.segment.trimEnd().endsWith("?"));
  if (!ask || !ask.index) return;
  const intro = document.createElement("span");
  intro.className = "qm-intro";
  intro.textContent = prompt.slice(0, ask.index);
  const question = document.createElement("span");
  question.className = "qm-ask";
  question.textContent = ask.segment;
  p.replaceChildren(intro, question, prompt.slice(ask.index + ask.segment.length));
  return () => {
    if (intro.parentNode === p && p.textContent === prompt) p.replaceChildren(original);
  };
}

function shortcut(value: string | null) {
  const key = value?.split(" ")[0];
  if (!key || !/^(?:(?:Meta|Control|Alt|Shift)\+)*Enter$/i.test(key)) return "";
  return key.replace(/Meta\+/i, "⌘").replace(/Control\+/i, "Ctrl ")
    .replace(/Alt\+/i, "⌥").replace(/Shift\+/i, "⇧").replace(/Enter/i, "↵");
}

// Цифры, Enter и переходы между вопросами уже обрабатывает bb.
// Стрелки меняют только фокус, чтобы случайно не подтвердить ответ.
function navigate(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey ||
      event.metaKey || event.shiftKey || !(event.target instanceof HTMLElement)) return;
  const form = event.target.closest(formSelector);
  if (!form || !["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const buttons = Array.from(form.querySelectorAll<HTMLButtonElement>(choice + ":enabled"));
  if (!buttons.length) return;
  let i = buttons.indexOf(event.target as HTMLButtonElement);
  if (i < 0 && event.target !== form) return;
  if (i < 0) i = buttons.findIndex(button => button.getAttribute("aria-pressed") === "true");
  let next: number;
  switch (event.key) {
    case "ArrowDown": next = (i + 1) % buttons.length; break;
    case "ArrowUp": next = (i <= 0 ? buttons.length : i) - 1; break;
    case "Home": next = 0; break;
    case "End": next = buttons.length - 1; break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  buttons[next].focus({ preventScroll: true });
  buttons[next].scrollIntoView({ block: "nearest", inline: "nearest" });
}

function enhance(card: HTMLElement, form: HTMLElement) {
  const changes = new Map<Text, [string, string]>();
  const attrs = new Map<Element, Map<string, [string | null, string]>>();
  const heading = card.querySelector<HTMLButtonElement>(":scope > div:first-child > button[aria-controls]");
  const source = card.querySelector<HTMLElement>(":scope > div[id] > div > p:first-child");
  const byline = source?.textContent?.match(/^(Requested by |Asked by the agent through )(.+)$/);
  const title = card.getAttribute("aria-label") || "";
  const native = card.dataset.testid === "user-question-banner";
  const providerTurn = native || byline?.[1] === "Asked by the agent through ";
  const ru = /[а-яё]/i.test(form.querySelector("legend")?.textContent || "") ||
    Array.from(form.querySelectorAll("[data-question-tabs] button")).some(b => /[а-яё]/i.test(b.getAttribute("title") || ""));
  const header = card.ownerDocument.createElement("span");
  header.className = "qm-heading";
  const caption = document.createElement("span");
  const context = document.createElement("span");
  const multiple = document.createElement("div");
  multiple.id = "qm-multiple-" + ++hintId;
  multiple.className = "qm-multiple";
  multiple.textContent = ru ? "Можно выбрать несколько" : "Select all that apply";
  const scroller = card.querySelector<HTMLElement>(":scope > div[id]") ??
    card.querySelector<HTMLElement>(":scope > div:has([data-question-form])");
  const tabs = form.querySelector("[data-question-tabs]");
  const footer = form.lastElementChild as HTMLElement;
  const generic = ru ? "Вопрос" : "Question";
  const origin = byline?.[2] === "Codex provider" ? "Codex" : byline?.[2];
  const sourceName = origin === "Ask User Question" ? "" : origin || "";

  // Не заменяем элементы React. При отключении возвращаем исходные служебные подписи.
  function mark(el: Element, name: string, value: string) {
    if (!attrs.has(el)) attrs.set(el, new Map());
    const saved = attrs.get(el)!;
    const current = el.getAttribute(name);
    if (current === value) return;
    const previous = saved.get(name);
    saved.set(name, [previous && current === previous[1] ? previous[0] : current, value]);
    el.setAttribute(name, value);
  }

  function label(el: Element | null, words: Record<string, string>) {
    if (!el) return;
    for (const child of el.childNodes) {
      if (!(child instanceof Text) || !Object.hasOwn(words, child.data)) continue;
      const translated = words[child.data];
      if (child.data === translated) continue;
      changes.set(child, [child.data, translated]);
      child.data = translated;
    }
  }

  mark(card, "data-qm", ru ? "ru" : "en");
  if (heading && !card.hasAttribute("data-presentation")) {
    const prompt = normalize(form.querySelector("legend")?.textContent || "");
    const summary = normalize(title);
    const duplicate = summary === prompt ||
      (/(?:…|\.\.\.)$/.test(summary) && prompt.startsWith(summary.replace(/(?:…|\.\.\.)$/, "")));
    const name = duplicate || /^(?:Question|\d+ questions)$/i.test(summary) || !summary ? generic : title;
    caption.textContent = name;
    caption.title = name;
    context.textContent = sourceName;
    header.append(caption, context);
    if (source && byline) {
      header.title = byline[0];
      mark(source, "data-qm-origin", "");
    }
    if (heading.nextElementSibling) mark(heading.nextElementSibling, "tabindex", "-1");
    heading.append(header);
  }

  // В низкой карточке кнопки остаются в потоке, чтобы не закрывать ответ.
  // В остальных случаях закрепляем их, если выбранная строка уже видна.
  function layout() {
    if (!scroller || !scroller.clientHeight) return;
    const before = scroller.scrollTop > 1;
    const after = scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1;
    const end = scroller.getBoundingClientRect().bottom - footer.offsetHeight;
    const hiddenChoice = Array.from(form.querySelectorAll(choice + '[aria-pressed="true"]'))
      .some(button => button.getBoundingClientRect().top + 28 > end);
    mark(card, "data-qm-scroll", (before ? "up " : "") + (after ? "down" : ""));
    mark(card, "data-qm-footer", scroller.clientHeight < 190 || hiddenChoice ? "flow" : "fixed");
    if (tabs) {
      const step = tabs.querySelector('[aria-pressed="true"]')?.textContent;
      const note = before && step ? step : sourceName;
      if (context.textContent !== note) context.textContent = note;
    }
  }
  const resize = new ResizeObserver(layout);
  if (scroller) {
    scroller.addEventListener("scroll", layout, { passive: true });
    resize.observe(scroller);
    resize.observe(form);
  }
  let lastField: HTMLElement | null = null;
  let restorePrompt: (() => void) | undefined;
  function update(records: MutationRecord[] = []) {
    const field = form.querySelector<HTMLElement>(fieldSelector);
    if (!field) return;
    if (field !== lastField) {
      restorePrompt?.();
      restorePrompt = undefined;
      if (scroller && lastField && !field.contains(document.activeElement)) scroller.scrollTop = 0;
      lastField = field;
      const prompt = field.querySelector("legend")?.textContent ?? "";
      mark(field, "data-qm-length", prompt.length > 120 ? "long" : "short");
      if (native) mark(heading ?? card, "data-qm-preview", normalize(prompt));
      const list = field.querySelector(":scope > div:has(button[aria-pressed] > .rounded:first-child)");
      if (list) {
        field.insertBefore(multiple, list);
        mark(field, "aria-describedby", [field.getAttribute("aria-describedby"), multiple.id].filter(Boolean).join(" "));
      }
    }
    restorePrompt ??= emphasize(field);
    if (tabs && heading) {
      const steps = Array.from(tabs.querySelectorAll("button"));
      const n = steps.findIndex(b => b.getAttribute("aria-pressed") === "true") + 1;
      const name = generic + " " + n + (ru ? " из " : " of ") + steps.length;
      if (caption.textContent !== name) caption.textContent = name;
      caption.title = name;
      const counter = tabs.parentElement?.nextElementSibling;
      if (counter) mark(counter, "data-qm-counter", "");
      if (ru) for (const tab of tabs.querySelectorAll("button > span")) {
        const match = tab.textContent?.match(/^Question (\d+)$/);
        if (match) label(tab, { [match[0]]: "Вопрос " + match[1] });
      }
    }
    const last = field.querySelector(":scope > div > button[aria-pressed]:last-child");
    const otherLabel = last?.querySelector(":scope > span:nth-child(2) > span:first-child");
    if (last && otherLabel && /^(Other…|Other\.\.\.)$/.test(otherLabel.textContent || "")) {
      mark(last, "data-qm-other", "");
      label(otherLabel, { "Other…": ru ? "Свой ответ" : "Write your own answer",
                          "Other...": ru ? "Свой ответ" : "Write your own answer" });
    }
    const input = field.querySelector("textarea");
    if (ru && input && input.placeholder === "Type your own answer…") {
      mark(input, "placeholder", "Введите ответ…");
      mark(input, "aria-label", "Свой ответ");
    }
    const primary = footer.querySelector(":scope > div > button:last-child");
    if (primary) mark(primary, "data-qm-key", shortcut(primary.getAttribute("aria-keyshortcuts")));
    if (ru) {
      for (const button of footer.querySelectorAll("button")) {
        label(button, { Cancel: providerTurn ? "Остановить" : "Отмена", Back: "Назад",
          Next: "Далее", Submit: "Ответить", "Submit answer": "Ответить" });
      }
      label(field.querySelector(":scope > div.text-muted-foreground"), { Optional: "Необязательно" });
    }
    if (heading && header.isConnected) {
      const expanded = heading.getAttribute("aria-expanded") === "true";
      const action = expanded ? (ru ? "Свернуть" : "Collapse") : (ru ? "Развернуть" : "Expand");
      const name = expanded ? [caption.textContent, origin].filter(Boolean).join(" · ") : heading.dataset.qmPreview || title;
      mark(heading, "aria-label", action + " — " + name);
      if (heading.nextElementSibling) mark(heading.nextElementSibling, "aria-label", action);
    }
    for (const record of records) {
      const button = record.target;
      if (record.attributeName === "aria-pressed" && button instanceof HTMLButtonElement &&
          field.contains(button) && button.getAttribute("aria-pressed") === "true" && document.activeElement === form) {
        button.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
    layout();
    for (const node of changes.keys()) if (!card.contains(node)) changes.delete(node);
    for (const node of attrs.keys()) if (!card.contains(node)) attrs.delete(node);
  }
  update();
  const observer = new MutationObserver(update);
  observer.observe(card, { childList: true, subtree: true, characterData: true,
    attributeFilter: ["aria-expanded", "aria-keyshortcuts", "aria-pressed"] });
  card.addEventListener("keydown", navigate);
  return () => {
    observer.disconnect();
    resize.disconnect();
    scroller?.removeEventListener("scroll", layout);
    card.removeEventListener("keydown", navigate);
    restorePrompt?.();
    multiple.remove();
    header.remove();
    for (const [node, [before, after]] of changes) if (node.data === after) node.data = before;
    for (const [el, saved] of attrs) {
      for (const [name, [value, applied]] of saved) {
        if (el.getAttribute(name) !== applied) continue;
        if (value === null) el.removeAttribute(name);
        else el.setAttribute(name, value);
      }
    }
  };
}

export function mountQuestions(doc: Document) {
  const active = new Map<HTMLElement, () => void>();
  function attach(form: HTMLElement) {
    const card = form.closest<HTMLElement>(shell);
    if (card && !active.has(form) && form.isConnected && form.querySelector(fieldSelector)) {
      active.set(form, enhance(card, form));
    }
  }
  function scan(root: Element) {
    if (root instanceof HTMLElement && root.matches(formSelector)) attach(root);
    root.querySelectorAll<HTMLElement>(formSelector).forEach(attach);
  }
  // В потоке сообщений ищем только добавленные формы, без повторного обхода всей страницы.
  const observer = new MutationObserver(records => {
    for (const [form, dispose] of active) {
      if (!form.isConnected) {
        dispose();
        active.delete(form);
      }
    }
    for (const record of records) {
      for (const node of record.addedNodes) if (node instanceof Element) scan(node);
    }
  });
  scan(doc.body);
  observer.observe(doc.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    for (const dispose of active.values()) dispose();
    active.clear();
  };
}
