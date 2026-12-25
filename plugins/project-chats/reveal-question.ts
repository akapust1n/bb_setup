import type { Request } from "./question-model";

// В bb 0.52 формы находятся над полем ввода. У них нет адреса сообщения
// или атрибута с ID запроса. В одном чате сверяем тип формы и текст вопроса.
export function revealQuestion(request: Request, position: number) {
  const selector = request.kind === "user_question"
    ? 'section[data-testid="user-question-banner"]'
    : '[data-request-kind="' + request.kind + '"] section[data-testid="plugin-interaction-shell"]';
  const prompts = request.questions.map(q => q.prompt.trim());
  let frame = 0;
  let expanded: HTMLElement | undefined;

  function reveal() {
    const cards = Array.from(document.querySelectorAll<HTMLElement>(
      '[data-app-composer-role="primary"] ' + selector + ':not([data-presentation])',
    )).filter(card => !card.closest('[inert],[aria-hidden="true"],[data-split-pane-id][data-focused="false"]')
      && card.getClientRects().length);
    const matches = (card: HTMLElement) =>
      prompts.includes(card.querySelector("[data-question-form] legend")?.textContent?.trim() ?? "");
    const candidate = cards[position];
    const card = candidate && matches(candidate) ? candidate : cards.find(matches) ?? candidate;
    if (!card) return;
    const toggle = card.querySelector<HTMLButtonElement>(
      ':scope > div:first-child > button[aria-controls][aria-expanded="false"]',
    );
    if (toggle && expanded !== card) {
      expanded = card;
      toggle.click();
      return;
    }
    const form = card.querySelector<HTMLElement>("[data-question-form]");
    if (!form?.getClientRects().length || !matches(card)) return;
    form.focus({ preventScroll: true });
    card.scrollIntoView({ block: "nearest", inline: "nearest" });
    stop();
  }

  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(reveal);
  }

  function stop() {
    observer.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    document.removeEventListener("pointerdown", stop, true);
    document.removeEventListener("keydown", stop, true);
  }

  // При смене чата форма может появиться позже маршрута. Прекращаем ожидание,
  // если пользователь уже переключился на другое действие.
  const observer = new MutationObserver(schedule);
  const timeout = window.setTimeout(stop, 6000);
  observer.observe(document.body, { subtree: true, childList: true,
    attributeFilter: ["hidden", "aria-expanded", "data-focused", "aria-hidden", "inert"] });
  document.addEventListener("pointerdown", stop, true);
  document.addEventListener("keydown", stop, true);
  schedule();
  return stop;
}
