import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values: flags } = parseArgs({
  options: Object.fromEntries(['apply', 'check', 'community', 'push-titles', 'agents', 'help']
    .map(name => [name, { type: 'boolean' }]))
})
if (flags.help) {
  console.log('node setup.mjs [--apply | --check] [--community] [--push-titles] [--agents]')
  console.log('Без --apply выполняется только чтение. Описание параметров в README.md.')
  process.exit(0)
}

const base = import.meta.dirname
const data = resolve(process.env.BB_DATA_DIR || join(homedir(), '.bb'))
const launcher = join(data, 'bin', 'bb')
const cli = process.env.BB_CLI || (existsSync(launcher) ? launcher : 'bb')
const builtins = {
  'agent-annotations': 'agent-annotations', 'ask-user-question': 'ask-user-question',
  'bb--prompt-library': 'prompt-library', 'monaco-editor': 'monaco-editor',
  workflows: 'workflows', 'browser-automation': 'browser-automation', memory: 'memory'
}
const local = ['desktop-look', 'project-chats', 'thread-panel', 'focus-home',
  'question-menu', 'clear-hints', 'duet', 'claude-cloud']
if (flags['push-titles']) local.push('push-titles')

const community = flags.community ? {
  'agent-graph': 'git:https://github.com/nathancolgate/bb-plugin-agent-graph.git@3fd202e9af4721a240193939c0cf07eaf7094f6b',
  genui: 'git:https://github.com/ComicBit/bb-plugin-genui.git@f39bc20e6c33fa3ce3488529e3a8cff191324d52',
  'next-step': 'git:https://github.com/rutracker152/bb-plugin-next-step.git@b650928fb34c8d146edfa332b53c6aabebccc9d3',
  russian: 'git:https://github.com/g94590/bb-plugin-russian.git@ca7f08af5457563211f6957dab65e36d0bf519c0'
} : {}

const sources = {
  ...Object.fromEntries(Object.entries(builtins).map(([id, name]) => [id, 'builtin:' + name])),
  ...Object.fromEntries(local.map(id => [id, 'path:' + join(base, 'plugins', id)])),
  ...community
}
const files = new Map(['claude/theme.css', 'studio-claude/theme.css', 'studio-claude/theme.json']
  .map(file => ['theme/' + file, 'themes/' + file]))
if (flags.agents) {
  files.set('AGENTS.md', 'optional/AGENTS.md')
  for (const name of ['team-plan', 'team-loop', 'team-implement', 'team-review', 'writing-browser-instructions']) {
    files.set('skills/' + name + '/SKILL.md', 'optional/skills/' + name + '/SKILL.md')
  }
}

function bb(...args) {
  // Не выводим содержимое ответов с параметрами сервера и внутренними URL.
  return execFileSync(cli, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] })
}
const read = (...args) => JSON.parse(bb(...args, '--json'))
function inspect() {
  const config = read('settings', 'show')
  if (!existsSync(data) || realpathSync(config.dataDir) !== realpathSync(data)) {
    throw new Error('Каталог локального BB не совпадает с каталогом сервера. Проверьте BB_DATA_DIR.')
  }
  const plugins = new Map(read('plugin', 'list').plugins.map(p => [p.id, p]))
  const preferences = read('settings', 'ui', 'list').preferences
  const push = read('plugin', 'config', 'push-notifications').values
  const settings = [
    [config.generalSettings.defaultProviderId, 'claude-code', ['settings', 'general', 'defaultProviderId']],
    [preferences['sidebar.navigationProvider'].value, 'project-chats/navigation', ['settings', 'ui', 'set', 'sidebar.navigationProvider']],
    [preferences['sidebar.threadListProvider'].value, 'project-chats/chats', ['settings', 'ui', 'set', 'sidebar.threadListProvider']],
    [push.activeDeviceFirst, true, ['plugin', 'config', 'push-notifications', 'set', 'activeDeviceFirst']],
    [push.defaultLevel, 'input-only', ['plugin', 'config', 'push-notifications', 'set', 'defaultLevel']],
    [config.appearance.themeId, 'studio-claude', ['theme', 'set']]
  ]
  if (flags.community) {
    const enabled = plugins.get('russian')?.enabled
      ? read('plugin', 'config', 'russian').values.enabled
      : true
    settings.unshift([enabled, false, ['plugin', 'config', 'russian', 'set', 'enabled']])
  }

  const conflicts = []
  const missing = []
  const actions = []
  for (const [id, source] of Object.entries(sources)) {
    const installed = plugins.get(id)
    if (!installed) actions.push(['install', source, '--yes'])
    else if (installed.source !== source) conflicts.push('Другой источник плагина ' + id)
    else if (!installed.enabled) actions.push(['enable', id])
    else if (installed.status !== 'running') conflicts.push('Плагин не запущен: ' + id)
  }
  if (flags['push-titles'] && !plugins.get('push-titles')?.enabled &&
      push.expoPushUrl !== 'https://exp.host/--/api/v2/push/send') {
    conflicts.push('Уведомления используют нестандартный адрес. Уберите --push-titles.')
  }
  for (const [name, src] of files) {
    const dest = join(data, name)
    const contents = readFileSync(join(base, src))
    // Не следуем по чужим ссылкам и не заменяем существующие файлы.
    let part = dest
    while (part !== data) {
      if (lstatSync(part, { throwIfNoEntry: false })?.isSymbolicLink()) {
        conflicts.push('Символьная ссылка в пути ' + name)
        break
      }
      part = dirname(part)
    }
    if (part !== data) continue
    if (!existsSync(dest)) missing.push({ name, dest, contents })
    else if (!contents.equals(readFileSync(dest))) conflicts.push('Отличается файл ' + name)
  }
  const commands = settings.filter(([actual, target]) => actual !== target)
    .map(([, target, command]) => [...command, String(target)])
  return { conflicts, missing, actions, commands }
}

function show(plan) {
  for (const message of plan.conflicts) console.error('Конфликт:', message)
  for (const { name } of plan.missing) console.log('Добавить файл', name)
  for (const action of plan.actions) console.log('bb plugin', ...action)
  for (const command of plan.commands) console.log('bb', ...command)
}
const complete = plan => Object.values(plan).every(list => list.length === 0)

function main() {
  if (flags.check && flags.apply) throw new Error('Выберите только один из параметров --check и --apply.')
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Нужен Node.js 24 или новее.')
  console.log('BB', bb('--version').trim(), '·', data)
  const plan = inspect()
  show(plan)
  if (plan.conflicts.length) throw new Error('Существующие файлы и источники оставлены без изменений.')
  if (complete(plan)) return console.log('Профиль BB установлен.')
  if (flags.check) throw new Error('Профиль установлен не полностью.')
  if (!flags.apply) return console.log('Предпросмотр. Для установки повторите команду с --apply.')

  // Сначала собираем все отсутствующие локальные плагины. Сам BB пока не меняем.
  for (const [action, source] of plan.actions) {
    if (action !== 'install' || !source.startsWith('path:')) continue
    const cwd = source.slice(5)
    console.log('Сборка', cwd)
    execFileSync('npm', ['ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd, stdio: 'inherit' })
    bb('plugin', 'build', cwd)
  }
  for (const { dest, contents } of plan.missing) {
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, contents, { flag: 'wx' })
  }
  for (const action of plan.actions) {
    console.log('bb plugin', ...action)
    bb('plugin', ...action)
  }
  for (const args of plan.commands) bb(...args)
  const after = inspect()
  if (!complete(after)) {
    show(after)
    throw new Error('BB не подтвердил часть настроек.')
  }
  console.log('Профиль BB установлен и проверен. Откройте новое окно BB.')
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
