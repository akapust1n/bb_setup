const rowSelector = '[data-timeline-row-id*=":op:warning:"]';
const own = "details[data-clear-hints]";
const number = new Intl.NumberFormat("ru-RU");

export function explain(original: string) {
  const partial = /^Loaded only (\d+) of (\d+) bytes from `([^`]+)` in environment `[^`]+` under the (\d+)-byte project instruction budget\./.exec(original);
  if (partial) {
    const [, loaded, size, path] = partial;
    const filename = path.split(/[\\/]/).pop() || "файла";
    return {
      heading: `Codex прочитал только начало ${filename}`,
      text: `В чат попали первые ${number.format(+loaded)} из ${number.format(+size)} байт. Чтобы загрузить остальные правила, сократите файл или увеличьте лимит project_doc_max_bytes.`,
    };
  }

  const total = /^Combined user instructions use (\d+) bytes, above the (\d+)-byte `project_doc_max_bytes` setting\./.exec(original);
  if (total) {
    return {
      heading: `Общий размер инструкций — ${number.format(+total[1])} байт`,
      text: `В сумму входят личные правила и инструкции чата. Лимит ${number.format(+total[2])} байт действует только на файлы проекта. О пропущенных правилах Codex предупреждает отдельно.`,
    };
  }
  return null;
}

const styles = `
${rowSelector} span.block.min-w-0.flex-1:has(+ ${own}) { display: none !important }
${rowSelector} ${own} {
  min-width: 0;
  max-width: 100%;
  flex: 1 1 0%;
  line-height: 1.5;
  font-size: var(--text-sm, 14px);
  font-weight: 400;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  color: var(--ink);
}
${rowSelector} ${own} > summary {
  display: block;
  cursor: pointer;
  list-style: none;
}
${rowSelector} ${own} > summary::-webkit-details-marker { display: none }
${rowSelector} ${own} > summary > b { display: block; font-weight: 600 }
${rowSelector} ${own} > summary > small {
  display: inline-block;
  font-size: .92em;
  color: var(--muted-foreground);
  text-decoration: underline;
  text-underline-offset: 2px;
}
${rowSelector} ${own} > summary > small::after { content: " ▾" }
${rowSelector} ${own}[open] > summary > small::after { content: " ▴" }
${rowSelector} ${own} > span {
  display: block;
  margin-top: .35em;
  border-inline-start: 2px solid var(--border);
  padding-inline-start: .7em;
  font-size: .94em;
  color: var(--muted-foreground);
  white-space: pre-wrap;
}
`;

function refresh(row: Element) {
  const existing = row.querySelector(own);
  const title = row.matches(rowSelector) && row.querySelector<HTMLElement>(
    'span[title^="Loaded only "], span[title^="Combined user instructions use "]'
  );
  const source = title && title.closest("span.block.min-w-0.flex-1");
  const copy = title && explain(title.title);
  if (!source || !title || !copy || !row.contains(source)) {
    existing?.remove();
    return;
  }
  if (existing && source.nextElementSibling === existing &&
      existing.lastElementChild?.textContent === title.title) return;
  existing?.remove();

  // Штатный блок принадлежит React. Сохраняем его и все обработчики для отключения плагина.
  const doc = row.ownerDocument;
  const details = doc.createElement("details");
  details.dataset.clearHints = "";
  const summary = doc.createElement("summary");
  const heading = doc.createElement("b");
  const toggle = doc.createElement("small");
  const original = doc.createElement("span");
  heading.textContent = copy.heading;
  toggle.textContent = "Оригинал";
  original.textContent = title.title;
  original.lang = "en";
  summary.lang = "ru";
  summary.append(heading, copy.text + " ", toggle);
  details.append(summary, original);
  source.after(details);
}

export function mountWarnings(doc: Document) {
  const sheet = doc.createElement("style");
  sheet.textContent = styles;
  doc.head.append(sheet);
  doc.querySelectorAll(rowSelector).forEach(refresh);

  // BB добавляет строки по мере прокрутки. Проверяем только затронутые узлы.
  const observer = new MutationObserver(records => {
    const dirty = new Set<Element>();
    for (const record of records) {
      const target = record.target;
      if (!(target instanceof Element)) continue;
      const row = target.closest(rowSelector);
      if (row) dirty.add(row);
      if (record.attributeName === "data-timeline-row-id" && !row && target.querySelector(own)) {
        dirty.add(target);
      }
      for (const added of record.addedNodes) {
        if (!(added instanceof Element)) continue;
        if (added.matches(rowSelector)) dirty.add(added);
        else if (added.childElementCount) added.querySelectorAll(rowSelector).forEach(item => dirty.add(item));
      }
    }
    for (const row of dirty) if (row.isConnected) refresh(row);
  });
  observer.observe(doc.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["title", "data-timeline-row-id"],
  });
  return () => {
    observer.disconnect();
    doc.querySelectorAll(own).forEach(node => node.remove());
    sheet.remove();
  };
}
