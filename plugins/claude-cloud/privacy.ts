// Перед отправкой человек может проверить списки файлов и текст диалога.
const key = /\b(?:[\w-]{1,48}[_-])?(?:access[_-]?token|auth[_-]?token|token|api[_-]?key|password|passwd|client[_-]?secret|secret[_-]?key|private[_-]?key)["']?\s*[:=]\s*/;
const secrets = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)/gi,
  /\b(?:glpat-|github_pat_|gh[pousr]_|xox[baprs]-|sk-(?:ant-|proj-)?|AKIA|ASIA|AIza)[a-zA-Z0-9_.-]{16,}/g,
  /\beyJ[\w-]{8,}\.[\w-]{10,}\.[\w-]{10,}/g,
  /\b(?:https?|ssh|mongodb(?:\+srv)?|postgres(?:ql)?|redis|amqps?|mysql):\/\/[^\s/@]+:[^\s/@]+@/gi,
  /\b(?:bearer|basic)\s+[a-z0-9._+=/-]{12,}/gi,
  // В исходниках token: preview.token или token = randomUUID() — обычные ссылки на значения.
  new RegExp(key.source + /(["'])(?![$<{])[^"'\r\n]{8,}\1/.source, "gi"),
  new RegExp(key.source + /(?=[\w./+!@%*~-]{0,256}\d)[\w./+!@%*~-]{8,}/.source, "gi"),
  new RegExp(/^[ \t]*(?:export[ \t]+)?/.source + key.source + /[\w/+!@%*~-]{8,}[ \t]*\r?$/.source, "gim"),
];

export function redact(text: string): string {
  return secrets.reduce((value, pattern) => value.replace(pattern, "[скрыто]"), text);
}

export function hasSecret(data: Buffer): boolean {
  const text = data.toString("latin1");
  return secrets.some(pattern => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

export function skipReason(path: string): string | undefined {
  const parts = path.toLowerCase().split("/");
  const name = parts.at(-1)!;
  if (parts.some(part => [".git", ".hg", ".svn", ".ssh", ".gnupg", ".aws", ".kube",
    ".docker", ".terraform", ".azure", ".gcloud", ".vault", ".secrets", ".codex",
    ".venv", "node_modules", "__pycache__", ".ds_store"].includes(part))) return "служебный путь";
  if (/^\.env($|[.-])/.test(name) && !/\.env\.(example|sample|template)$/.test(name)) return "окружение";
  const source = /\.(?:[cm]?[jt]sx?|cs|go|java|kt|py|rs|rb|swift|cpp|hpp|php)$/.test(name);
  if (/^(?:\.npmrc|\.pypirc|\.netrc|\.git-credentials|\.gitconfig|\.authinfo|\.mcp\.json|\.yarnrc(?:\.yml)?|\.envrc|settings\.local\.json|id_(?:rsa|ed25519|ecdsa|dsa).*|.*service[-_]?account.*\.json)$/.test(name)
    || (!source && /^\.?(?:auth|credentials?|secrets?|tokens?|kubeconfig)(?:[._-].*)?$/.test(name))
    || /\.(?:pem|key|p12|pfx|jks|keystore|kdbx|tfvars|tfstate|mobileprovision|ovpn|keychain-db|gpg|asc)$/.test(name))
    return "конфиденциальный файл";
  return undefined;
}
