import { installPicker, pickerStyles } from "./picker";
import { definePluginApp } from "@get-bb/plugin-sdk/app";

// BB запоминает выбор для новых чатов на устройстве. Задаём его один раз,
// чтобы последующая смена модели вручную сохранялась и после перезапуска.
function setInitialModel() {
  const marker = "desktop-look.opus-5-6-high";
  try {
    if (localStorage.getItem(marker) === "2") return;
    // Открытое окно читает настройки сессии раньше постоянных настроек BB.
    for (const store of [localStorage, sessionStorage]) {
      store.setItem("bb.promptbox.model-claude-code-1", "claude-opus-5-6");
      store.setItem("bb.promptbox.reasoning-claude-code-1", "high");
      store.setItem("bb.promptbox.provider", "claude-code");
    }
    localStorage.setItem(marker, "2");
  } catch (error) {
    console.warn("Desktop Look: unable to store new chat defaults", error);
  }
}

export default definePluginApp(app => {
  app.contentScripts.register({
    id: "desktop-look",
    mount() {
      setInitialModel();
      const sheet = document.createElement("style");
      sheet.id = "desktop-look";
      sheet.textContent = `
:root, body {
  --font-sans: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif!important;
  font-family:var(--font-sans);
}
[data-message-column] :is(p,li,td,th):not(pre *) {
  font-size:15px; line-height:1.48;
}
[data-message-column] :is(strong,th) {font-weight:600}
[data-message-column] table {font-size:14px}
[data-message-column] :is(td,th) {padding-block:9px}
[data-message-column] :not(pre)>code {border-radius:5px;font-size:.91em}
[data-sidebar-thread-id] {border-radius:8px!important}
[data-sidebar-thread-id] a, [data-sidebar-navigation-placement] button,
[data-sidebar-navigation-placement] a {font-size:14px!important;font-weight:400!important}
[data-sidebar-thread-selected]:not([data-sidebar-thread-selected="false"]) {
  background:var(--sidebar-accent)!important; border-radius:8px!important; box-shadow:inset 3px 0 var(--primary)
}
[data-sidebar-navigation-placement] :is(button,a):hover {border-radius:8px}
[data-thread-context-card] {border-radius:12px}
[data-promptbox] {
  border-radius:16px!important;
  border-color:color-mix(in srgb,var(--ink) 15%,transparent)!important;
  box-shadow:0 3px 18px #0000000a,0 1px 3px #00000004!important;
}
[data-promptbox]:focus-within {border-color:var(--ring)!important}
[data-promptbox-editor-scroll] {font-size:15px!important;line-height:1.5!important}
[data-promptbox-editor-content] .ProseMirror {font-size:15px!important}
[data-follow-up-composer-footer] button[aria-label="New thread in this environment"] {display:none!important}
[data-follow-up-composer] [data-promptbox-editor-scroll] {min-height:46px!important}
:is(button[aria-label^="Provider, model"],button[aria-label^="Провайдер, модель"]) {
  border-radius:8px!important;font-size:13px!important;font-weight:500!important;
  background:transparent!important;color:var(--ink)!important;
  & > svg:first-child {color:var(--primary)}
  & [data-provider-logo*="/claude-code/"] {color:#cc6846!important}
}
:is(button[aria-label^="Provider, model"],button[aria-label^="Провайдер, модель"]):is(:hover,[aria-expanded=true]) {background:color-mix(in srgb,var(--ink) 7%,transparent)!important}
[data-promptbox-action-row] [data-promptbox-standard-actions]:has(:is(button[aria-label^="Provider, model"],button[aria-label^="Провайдер, модель"])) {
  & > :is(button[aria-label*="модель"],button[aria-label^="Provider, model"],:has(button[aria-label*="модель"],button[aria-label^="Provider, model"])) {margin-left:auto}

}
`;
      sheet.textContent += pickerStyles;
      document.head.append(sheet);
      const cleanup = installPicker();
      return () => { cleanup(); sheet.remove(); };
    },
  });
});
