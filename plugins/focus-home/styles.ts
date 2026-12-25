import { logo } from "./logo";
import { logoWithWave } from "./wave";

// В компактном режиме секции вложены в прокручиваемую область отдельно от поля.
const wide = '[data-testid="root-compose-compact-home"]:has(> [data-testid="plugin-homepage-sections"] .fh-projects)';
export const styles = `
${wide} {
  padding-top: max(24px, calc(var(--fh-center, 46vh) - 132px)) !important;
}
${wide}::before {
  content:""; order:-1; align-self:center; flex:none;
  width:56px; height:45px; margin-bottom:23px;
  background:center / contain no-repeat url("${logo}");
}
@media (prefers-reduced-motion:no-preference) {
  ${wide}::before {
    height:55px; margin-top:-8px; margin-bottom:21px;
    background-image:url("${logoWithWave(logo)}");
  }
}
.dark ${wide}::before { filter:invert(1) }
${wide} > [data-testid="root-compose-compact-composer"] [data-promptbox] {
  border-radius:21px!important;
  box-shadow:0 2px 5px color-mix(in srgb,var(--ink) 4%,transparent),0 9px 28px -8px color-mix(in srgb,var(--ink) 12%,transparent)!important;
}
${wide} > [data-testid="root-compose-compact-composer"] [data-promptbox]:focus-within {
  border-color:color-mix(in srgb,var(--ring) 56%,var(--canvas))!important;
  outline:3px solid color-mix(in srgb,var(--ring) 6%,transparent);
}
section[id="plugin-homepage:focus-home:projects"]:has(.fh-projects) > h2 {display:none}
section[id="plugin-homepage:focus-home:projects"]:has(.fh-projects) {margin-inline:0}
.fh-projects {container-type:inline-size; color:var(--foreground); text-align:left}
.fh-label {margin:0 0 11px; font-size:13px; line-height:18px; font-weight:520; color:var(--muted-foreground)}
.fh-link,.fh-tile {appearance:none; border:none; color:inherit; font:inherit; background:none; cursor:pointer; display:flex; align-items:center; box-sizing:border-box}
.fh-link {gap:3px; border-radius:6px; padding:3px 5px; font-size:12.5px; color:var(--muted-foreground); line-height:18px; white-space:nowrap}
.fh-link:hover {background:var(--accent); color:var(--foreground)}
.fh-grid {display:grid; grid-auto-rows:1fr; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px}
.fh-tile {text-align:left; gap:10px; padding:7px 13px; min-width:0; min-height:52px;
  border-radius:13px; border:1px solid color-mix(in srgb,var(--ink) 10%,transparent);
  background:color-mix(in srgb,var(--ink) 2%,transparent);
  font-size:13.5px; line-height:18px; letter-spacing:-.01em; font-weight:500;
  transition:background .14s,border-color .14s}
.fh-tile:hover {background:color-mix(in srgb,var(--ink) 5%,transparent); border-color:color-mix(in srgb,var(--ink) 20%,transparent)}
.fh-tile > span {min-width:0;overflow:hidden;overflow-wrap:anywhere;text-wrap:balance;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.fh-tile svg {flex-shrink:0}
.fh-tile[aria-pressed="true"] {background:color-mix(in srgb,var(--ring) 8%,transparent);border-color:color-mix(in srgb,var(--ring) 56%,transparent)}
.fh-check {color:var(--ring); margin-left:auto}
.fh-link:focus-visible,.fh-tile:focus-visible {outline:2px solid var(--ring); outline-offset:2px}
.fh-tile:disabled {cursor:default}
.fh-tile[aria-busy=true] {opacity:.65;cursor:progress}
.fh-issue {font-size:13px;color:var(--muted-foreground);margin-top:8px}
[data-testid="root-compose-compact-scroll-content"] > div:has(> [data-testid="plugin-homepage-sections"] .fh-projects) {
  display:flex; flex-direction:column;
}
[data-testid="root-compose-compact-scroll-content"] [data-testid="plugin-homepage-sections"]:has(.fh-projects) {
  order:-1; margin-block:0 24px;
}
[data-testid="root-compose-compact-scroll-content"]:has(.fh-projects) > [data-testid="root-compose-compact-leading-spacer"] {
  max-height:clamp(0px, 100dvh - 720px, 4dvh);
}
@container (max-width:635px) {
  .fh-grid {grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px}
  .fh-tile {min-height:44px; padding:6px 10px; font-size:13px}
}
@container (max-width:475px) {
  .fh-grid {grid-template-columns:minmax(0,1fr)}
}
@media (max-height:700px) and (max-width:507px) {
  .fh-grid {gap:4px}
  .fh-label {margin-bottom:6px}
}
@media(max-height:600px) {
  ${wide} {padding-top:max(18px,calc(var(--fh-center, 46vh) - 112px))!important}
  ${wide}::before {width:40px;height:32px; margin-bottom:16px}
  @media (prefers-reduced-motion:no-preference) {
    ${wide}::before {height:39px; margin-top:-6px; margin-bottom:15px}
  }
}
@media(prefers-reduced-motion:reduce) {.fh-tile {transition:none}}
`;
