import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountQuestions } from '../questions.ts';

const prompt = 'Для переноса настроек нужно выбрать способ сохранения профиля. Старую версию можно будет восстановить из архива. Как сохранить профиль? Доступы не изменятся.';
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const find = css => document.querySelector(css);
let dom, stop;

beforeEach(() => {
  dom = new JSDOM('<!doctype html><body></body>');
  for (const name of ['document','MutationObserver','Text','Element','HTMLElement','HTMLButtonElement']) {
    globalThis[name] = dom.window[name];
  }
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  stop?.();
  stop = undefined;
  dom.window.close();
});

function markup(title = prompt.slice(0, 45) + '…') {
  return `<section data-testid="plugin-interaction-shell" aria-label="${title}">
    <div><button aria-controls="body" aria-expanded="true" aria-label="${title}"></button>
    <button aria-controls="body" aria-label="Hide details"></button></div>
    <div id="body"><div><p>Requested by Codex provider</p><fieldset>
      <div data-question-form tabindex="-1">
        <div><fieldset><legend>${prompt}</legend><div class="text-foreground"><p>${prompt}</p></div>
        <div><div><button aria-pressed="true"><span></span><span><span>Other…</span></span></button></div>
        <button aria-pressed="false"><span></span><span><span>Other…</span></span></button></div>
        <div><textarea placeholder="Type your own answer…">12</textarea></div></fieldset></div>
        <div><button>Cancel</button><div><button aria-keyshortcuts="Meta+Enter" disabled>Submit answer</button></div></div>
      </div>
    </fieldset></div></div>
  </section>`;
}

test('Длинный вопрос показывается целиком, свои варианты и ввод провайдера сохранены', () => {
  document.body.innerHTML = markup();
  const original = document.body.innerHTML;
  const primary = find('button[disabled]');
  const input = find('textarea');
  stop = mountQuestions(document);
  assert.equal(find('.qm-heading span').textContent, 'Вопрос');
  assert.equal(find('.qm-heading span + span').textContent, 'Codex');
  assert.equal(find('.text-foreground p').textContent, prompt);
  assert.equal(find('.qm-ask').textContent.trim(), 'Как сохранить профиль?');
  assert.equal(find('[aria-pressed=true]').textContent, 'Other…');
  assert.equal(find('[data-qm-other]').textContent, 'Свой ответ');
  assert.equal(find('textarea'), input);
  assert.equal(input.value, '12');
  assert.equal(primary, find('[data-qm-key]'));
  assert.ok(primary.disabled);
  assert.equal(primary.dataset.qmKey, '⌘↵');
  assert.equal(primary.textContent, 'Ответить');
  stop();
  stop = undefined;
  assert.equal(document.body.innerHTML, original);
});

test('Уникальный заголовок, разметка, ссылки и изменённая комбинация остаются на месте', async () => {
  document.body.innerHTML = markup('Выбор профиля');
  const paragraph = find('.text-foreground p');
  paragraph.innerHTML = '<a href="#profile">Для переноса</a>' + prompt.slice('Для переноса'.length);
  const link = find('a');
  stop = mountQuestions(document);
  assert.equal(find('.qm-heading span').textContent, 'Выбор профиля');
  assert.equal(find('a'), link);
  assert.equal(find('.qm-ask'), null);
  const primary = find('[data-qm-key]');
  primary.setAttribute('aria-keyshortcuts','Control+Enter');
  await tick();
  assert.equal(primary.dataset.qmKey, 'Ctrl ↵');
  primary.removeAttribute('aria-keyshortcuts');
  await tick();
  assert.equal(primary.dataset.qmKey, '');
});

test('Стрелки перемещают только фокус, без изменения ответа, вкладки или ввода', () => {
  document.body.innerHTML = markup();
  const form = find('[data-question-form]');
  form.insertAdjacentHTML('afterbegin','<div><div><div data-question-tabs><button aria-pressed="true">Первая</button><button aria-pressed="false">Вторая</button></div></div><span>1 of 2</span></div>');
  find('fieldset fieldset button span').className = 'rounded';
  stop = mountQuestions(document);
  const selected = find('fieldset fieldset button');
  const other = find('[data-qm-other]');
  const input = find('textarea');
  const key = (key, extra) => document.activeElement.dispatchEvent(
    new dom.window.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,...extra}));
  assert.equal(find('.qm-heading span').textContent,'Вопрос 1 из 2');
  assert.equal(find('fieldset fieldset').getAttribute('aria-describedby'),find('.qm-multiple').id);
  form.focus();
  assert.equal(key('ArrowDown'),false);
  assert.equal(document.activeElement,other);
  key('Home');
  assert.equal(document.activeElement,selected);
  key('ArrowUp');
  assert.equal(document.activeElement,other);
  assert.equal(selected.getAttribute('aria-pressed'),'true');
  assert.equal(other.getAttribute('aria-pressed'),'false');
  assert.equal(key('Home',{ctrlKey:true}),true);
  assert.equal(key('Home',{isComposing:true}),true);
  input.focus();
  assert.equal(key('End'),true);
  assert.equal(document.activeElement,input);
  assert.equal(input.value,'12');
});

test('Вопросы обнаруживаются после загрузки, другие карточки остаются без изменений', async () => {
  stop = mountQuestions(document);
  const approval = markup().replace('plugin-interaction-shell','approval-banner');
  document.body.innerHTML = approval;
  const original = find('section').outerHTML;
  document.body.insertAdjacentHTML('beforeend', markup());
  await tick();
  assert.equal(find('section').outerHTML,original);
  assert.equal(document.querySelectorAll('[data-qm]').length,1);
  const form = find('[data-qm] [data-question-form]');
  const host = form.parentElement;
  form.remove();
  await tick();
  assert.equal(find('[data-qm]'),null);
  assert.equal(form.querySelector('textarea').placeholder,'Type your own answer…');
  host.append(form);
  await tick();
  assert.equal(document.querySelectorAll('.qm-heading').length,1);
});
