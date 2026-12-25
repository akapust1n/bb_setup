import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { explain } from '../warnings.ts';

const partial = 'Loaded only 32768 of 96924 bytes from `/test/' + 'very-long-name'.repeat(10) +
  '/AGENTS.md` in environment `local` under the 32768-byte project instruction budget. Trim your project instructions to fit the budget. If you need to keep them all, increase `project_doc_max_bytes`.';
const total = 'Combined user instructions use 39049 bytes, above the 32768-byte `project_doc_max_bytes` setting. The total includes global and thread instructions. The limit applies only to project files.';

test('различает неполную загрузку и общий объём, учитывает реальные размеры', () => {
  assert.match(explain(partial).heading, /AGENTS.md/);
  assert.match(explain(partial).text, /32\s768 из 96\s924/);
  assert.match(explain(total).heading, /39\s049/);
  assert.match(explain(total.replace('32768','65536')).text, /65\s536/);
  assert.equal(explain('Loaded only part of a file.'), null);
  assert.equal(explain('Connection lost'), null);
});

test('собранный плагин в BB, изменение строк, повтор, раскрытие, узкая колонка и отключение', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:710,height:650},deviceScaleFactor:2});
  await page.route('**/*', route => route.abort());
  await page.setContent(`<style>
    body { font:14px/20px Arial; --ink:#1e1e1e;--muted-foreground:#555;--border:#ddd }
    [data-timeline-row-id] { margin:12px 8px }
    .flex {display:flex;align-items:center;gap:8px}
    .icon {color:#885800} .flex-1 {min-width:0;flex:1}
    .line-clamp-2 {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  </style><main></main>`);
  await page.evaluate(({partial,total}) => {
    window.addWarning = (id, text) => {
      const row = document.createElement("div");
      row.setAttribute("data-timeline-row-id",id);
      row.innerHTML = '<span class="flex"><span class="icon">⚠</span><span class="block min-w-0 flex-1"><span class="block text-sm leading-5 line-clamp-2"><span title="" class="whitespace-pre-wrap"></span></span><div><button aria-expanded="false">Show more</button></div></span></span>';
      const source = row.querySelector('[title]');
      source.textContent = source.title = text;
      document.querySelector('main').append(row);
    };
    window.addWarning('test:op:warning:7',partial);
    window.addWarning('test:op:warning:8',total);
    window.__bbPluginRuntime={pluginSdkApp:{definePluginApp:setup=>setup({
      contentScripts:{ register:script=>{window.dispose=script.mount();} }
    })}};
  }, {partial,total});
  await page.addScriptTag({type:'module',content:await readFile('dist/app.js','utf8')});
  await page.waitForSelector('details[data-clear-hints]',{timeout:3500});
  const hints=page.locator('details[data-clear-hints]');
  assert.equal(await hints.count(),2);
  assert.equal(await page.locator('button:visible').count(),0);
  if(process.env.SNAPSHOT) await page.locator('main').screenshot({path:process.env.SNAPSHOT});
  await page.setViewportSize({width:290,height:760});
  const summary=hints.first().locator('summary');
  await summary.focus();
  await summary.press('Enter');
  assert.equal(await hints.first().locator('span').innerText(),partial);
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  assert.ok(await hints.evaluateAll(nodes=>nodes[0].getBoundingClientRect().bottom<=nodes[1].getBoundingClientRect().top));
  await summary.click();
  assert.equal(await hints.first().getAttribute('open'),null);
  await page.evaluate(text=>{
    window.addWarning('test:op:warning:14',text);
    window.addWarning('test:op:warning:15','Some other warning');
    window.addWarning('test:message:16',text);
    document.querySelector('main').append(document.querySelector('main').firstElementChild);
  },partial);
  assert.equal(await hints.count(),3);
  assert.equal(await page.locator('button:visible').count(),2);
  await page.evaluate(()=>{
    document.querySelector('[title]').title='Different warning';
    document.querySelectorAll('[data-timeline-row-id]')[1].dataset.timelineRowId='test:message:17';
  });
  assert.equal(await hints.count(),1);
  await page.evaluate(()=>window.dispose());
  assert.equal(await hints.count(),0);
  assert.equal(await page.locator('button:visible').count(),5);
});
