// Стили применяются к оболочке bb и содержимому разных провайдеров.
// Обычные запросы разрешений, редактор и история переписки сюда не попадают.
export const styles = `
section[data-qm] {
  --qm-line: color-mix(in srgb, var(--ink) 12%, transparent);
  --qm-soft: color-mix(in srgb, var(--ink) 4%, var(--canvas));
  --qm-hot: color-mix(in srgb, var(--primary) 8%, var(--canvas));
  --qm-accent: color-mix(in srgb, var(--primary) 68%, var(--ink));
  --qm-pad: 12px;
  color: var(--ink);
  container-type: inline-size;
  position: relative;
}
section[data-qm]:not([data-presentation]) {
  border: 1px solid color-mix(in srgb, var(--ink) 16%, transparent);
  border-radius: 17px;
  background: var(--canvas);
  box-shadow: 0 2px 4px #00000006, 0 5px 18px #00000007;
}
section[data-qm] :is([data-qm-origin], [data-qm-counter], .qm-heading > span:empty) { display: none }
section[data-qm] > div:first-child:has(> button[aria-controls]) {
  border: 0;
  padding: 6px 9px 4px 17px;
  min-height: 38px;
  position: relative;
  z-index: 1;
}
section[data-qm][data-qm-scroll~="up"][data-expanded] > div:first-child:has(> button[aria-controls]) {
  box-shadow: 0 6px 9px -7px color-mix(in srgb, var(--ink) 35%, transparent);
}
section[data-qm][data-qm-scroll~="down"][data-qm-footer="flow"][data-expanded]::after {
  content: "";
  pointer-events: none;
  position: absolute;
  bottom: 0;
  inset-inline: 0;
  height: 21px;
  background: linear-gradient(transparent, var(--canvas));
}
section[data-qm][data-qm-scroll~="down"][data-qm-footer="fixed"] [data-question-form] > div:last-child {
  box-shadow: 0 -7px 10px -6px color-mix(in srgb, var(--ink) 20%, transparent);
}
section[data-qm] > div:first-child > button[aria-controls] {
  cursor: pointer;
  outline-offset: 1px;
  font-size: 13px;
}
section[data-qm] > div:first-child > button[aria-controls] + button {
  width: 30px;
  height: 30px;
  border-radius: 9px;
}
section[data-qm] > div:first-child > button[aria-controls] svg { width: 17px; height: 17px }
[data-qm] .qm-heading { display: none }
[data-qm] [data-qm-preview][aria-expanded=false] > span { display: none }
[data-qm] [data-qm-preview][aria-expanded=false]::before {
  content: attr(data-qm-preview);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}
[data-qm] [aria-expanded="true"]:has(> .qm-heading) > span:not(.qm-heading) { display: none }
[data-qm] [aria-expanded="true"] > .qm-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-weight: 600;
  line-height: 20px;
  color: var(--ink);
}
[data-qm] .qm-heading::before {
  content: "";
  width: 17px;
  height: 17px;
  flex: none;
  background: var(--qm-accent);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='black' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6.5 19 3 21l.8-5A9.3 9.3 0 0 1 3 12V9c0-3.8 2.6-6 6.4-6h5.2C18.4 3 21 5.2 21 9v4c0 3.8-2.6 6-6.4 6Z'/%3E%3Cpath d='M10 8.7a2.1 2.1 0 1 1 3.1 1.8c-.8.4-1.1.8-1.1 1.5M12 15h.01'/%3E%3C/svg%3E") center/contain no-repeat;
}
[data-qm] [aria-describedby] .qm-heading::before { background: var(--destructive-text) }
[data-qm] .qm-heading > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
[data-qm] .qm-heading > span + span {
  font-weight: 400;
  font-size: 12px;
  color: var(--muted-foreground);
  border-left: 1px solid var(--border);
  line-height: 14px;
  padding-left: 9px;
}
section[data-qm]:not([data-presentation]) > div[id]:has([data-question-form]) {
  padding: 0;
  max-height: min(32rem, 50dvh);
  scroll-padding-block: 8px 66px;
  scrollbar-width: thin;
}
section[data-qm] [data-question-form] {
  margin: 0;
  padding: 0;
  gap: 0;
  outline: none;
  box-shadow: none;
}
section[data-qm]:has([data-question-form]:focus-visible) {
  border-color: color-mix(in srgb, var(--ring) 60%, var(--canvas));
}
[data-qm] [data-question-form] > div:has(> fieldset) {
  min-width: 0;
  padding: 0 var(--qm-pad) 10px;
}
[data-qm] [data-question-form] fieldset > legend + .text-foreground,
[data-qm] [data-question-form] fieldset > legend + .text-foreground > p {
  font-size: 15px;
  line-height: 1.45;
  letter-spacing: -.01em;
  font-weight: 500;
  color: var(--ink);
  overflow-wrap: anywhere;
}
[data-qm] [data-question-form] fieldset > legend + .text-foreground { padding: 0 5px 6px }
[data-qm] [data-question-form] fieldset > legend + .text-foreground > p:only-child { margin: 0 }
[data-qm] [data-question-form] fieldset[data-qm-length="long"] > legend + .text-foreground,
[data-qm] [data-question-form] fieldset[data-qm-length="long"] > legend + .text-foreground > p {
  font-size: 14px;
  font-weight: 400;
  line-height: 1.48;
  letter-spacing: normal;
  text-wrap: pretty;
}
[data-qm] [data-question-form] .qm-intro {
  display: block;
  color: color-mix(in srgb, var(--ink) 81%, var(--canvas));
  margin-bottom: 5px;
  font-size: 13.5px;
  line-height: 1.45;
}
[data-qm] [data-question-form] .qm-ask {
  font-weight: 500;
  font-size: 15px;
  letter-spacing: -.01em;
  line-height: 1.42;
  color: var(--ink);
}
[data-qm] [data-question-form] fieldset > div:has(button[aria-pressed]) {
  display: grid;
  grid-template-columns: minmax(0,1fr);
  gap: 3px;
  margin-top: 4px;
}
[data-qm] [data-question-form] .qm-multiple {
  color: var(--muted-foreground);
  font-size: 12px;
  margin: 0 5px 6px;
}
[data-qm] [data-question-form] fieldset > div:has(button[aria-pressed]) > * { margin-block: 0 }
[data-qm] [data-question-form] fieldset button[aria-pressed] {
  display: flex;
  gap: 11px;
  min-height: 38px;
  padding: 8px 10px;
  align-items: flex-start;
  cursor: pointer;
  border: 1px solid transparent;
  background: transparent;
  border-radius: 10px;
  font: inherit;
  line-height: 20px;
  color: var(--ink);
}
[data-qm] [data-question-form] fieldset button[aria-pressed=false]:enabled:hover {
  background: var(--qm-soft);
}
[data-qm] [data-question-form] fieldset button[aria-pressed=true] {
  background: var(--qm-hot);
  border-color: color-mix(in srgb, var(--primary) 40%, transparent);
}
[data-qm] [data-question-form] fieldset button[aria-pressed] > span:first-child {
  width: 16px;
  height: 16px;
  margin-top: 2px;
  color: var(--primary-foreground);
}
[data-qm] [data-question-form] fieldset button[aria-pressed=false] > span:first-child {
  border-color: color-mix(in srgb, var(--ink) 51%, transparent);
}
[data-qm] [data-question-form] fieldset button[aria-pressed] > span:nth-child(2) {
  display: block;
  overflow-wrap: anywhere;
}
[data-qm] [data-question-form] fieldset button[aria-pressed] > span:nth-child(2) > span {
  display: block;
  white-space: normal;
  font-size: 14px;
  line-height: 20px;
  font-weight: 450;
  color: var(--ink);
}
[data-qm] [data-question-form] fieldset button[aria-pressed] > span:nth-child(2) > span + span {
  font-weight: 400;
  font-size: 13px;
  line-height: 18px;
  margin-top: 2px;
  color: var(--muted-foreground);
}
[data-qm] [data-question-form] fieldset button[data-qm-other][aria-pressed=false] > span:nth-child(2) > span {
  color: var(--muted-foreground);
}
[data-qm] [data-question-form] fieldset:has(textarea) button[data-qm-other][aria-pressed=true] {
  background: transparent;
  border-color: transparent;
  padding-bottom: 3px;
  min-height: 32px;
}
[data-qm] [data-question-form] fieldset button[data-qm-other][aria-pressed=false] > .rounded-full:first-child {
  border: 0;
  background: var(--muted-foreground);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='black' stroke-width='1.8' stroke-linejoin='round'%3E%3Cpath d='m15 5 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15Z'/%3E%3C/svg%3E") center/contain no-repeat;
}
[data-qm] [data-question-form] fieldset button kbd {
  display: inline-grid;
  place-items: center;
  padding-inline: 5px;
  min-width: 20px;
  height: 20px;
  border-radius: 5px;
  border: 1px solid var(--qm-line);
  box-shadow: 0 1px var(--qm-line);
  background: var(--qm-soft);
  font: 500 12px/1 var(--font-sans);
  color: var(--muted-foreground);
}
[data-qm] [data-question-form] fieldset button[aria-pressed=true] kbd {
  color: var(--qm-accent);
  border-color: color-mix(in srgb, var(--primary) 25%, transparent);
  background: var(--canvas);
}
[data-qm] [data-question-form] textarea {
  font-size: 14px;
  line-height: 1.45;
  border-radius: 10px;
  background: var(--qm-soft);
  color: var(--ink);
  border: 1px solid var(--qm-line);
  scroll-margin-bottom: 8px;
}
[data-qm] [data-question-form] textarea:focus {
  outline: 2px solid color-mix(in srgb, var(--primary) 18%, transparent);
  border-color: var(--primary);
  background: var(--canvas);
}
@supports (field-sizing: content) {
  [data-qm] [data-question-form] textarea:not(.pb-12):not(:has(+ .absolute)) {
    field-sizing: content;
    min-height: 60px !important;
    height: auto !important;
  }
}
[data-qm] [data-question-form] > div:has([data-question-tabs]) {
  margin: 0 var(--qm-pad) 10px;
}
[data-qm] [data-question-tabs] > div { background: transparent }
[data-qm] [data-question-tabs] button { border-radius: 8px; cursor: pointer }
[data-qm] [data-question-tabs] button[aria-pressed=true] {
  background: var(--qm-hot);
  color: var(--qm-accent);
  font-weight: 600;
}
[data-qm] [data-question-tabs] button .line-through { text-decoration: none }
[data-qm] [data-question-tabs] button .line-through::before { content: "✓ "; color: var(--success) }
[data-qm] [data-question-form] > div:last-child {
  position: relative;
  bottom: 0;
  z-index: 2;
  padding: 10px var(--qm-pad);
  margin: 0;
  border-top: 1px solid var(--qm-line);
  background: var(--canvas);
  flex-wrap: wrap;
}
[data-qm][data-qm-footer="fixed"] [data-question-form] > div:last-child { position: sticky }
[data-qm] [data-question-form] > div:last-child button {
  min-height: 34px;
  font-size: 13px;
  font-weight: 500;
  padding-inline: 12px;
  border-radius: 10px;
  cursor: pointer;
}
[data-qm] [data-question-form] > div:last-child > button {
  padding-inline: 6px;
  color: var(--muted-foreground);
}
[data-qm] [data-question-form] > div:last-child button[data-qm-key] {
  background: var(--ink);
  color: var(--canvas);
  font-weight: 600;
  gap: 10px;
  box-shadow: none;
}
[data-qm] [data-question-form] > div:last-child button[data-qm-key]:enabled:hover {
  background: color-mix(in srgb, var(--ink) 86%, var(--canvas));
}
[data-qm] [data-question-form] button:disabled { cursor: default; opacity: .48 }
[data-qm] button[data-qm-key]:not([data-qm-key=""])::after {
  content: attr(data-qm-key);
  font: 500 12px/1 var(--font-sans);
  letter-spacing: 1px;
  opacity: .82;
}
section[data-qm] button:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
  box-shadow: none;
}
section[data-qm][data-presentation="inline"] { --qm-pad: 5px }
@container (max-width: 390px) {
  [data-qm] [data-question-form] { --qm-pad: 8px }
  [data-qm] [data-question-form] > div:last-child button { padding-inline: 8px }
}
@container (max-width: 302px) {
  [data-qm] button[data-qm-key]::after { display: none }
  [data-qm] [data-question-form] > div:last-child { gap: 4px }
}
@media (max-height: 650px) {
  section[data-qm]:not([data-presentation]) > div[id]:has([data-question-form]) {
    max-height: min(67dvh, 340px);
  }
}
@media (pointer: coarse) {
  [data-qm] [data-question-form] fieldset button[aria-pressed] { min-height: 44px; padding-block: 11px }
  [data-qm] [data-question-form] fieldset button kbd,
  [data-qm] button[data-qm-key]::after { display: none }
  [data-qm] [data-question-form] textarea { font-size: 16px }
}
`;
