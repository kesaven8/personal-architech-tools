import type { Plugin } from 'prettier';
import type { SqlLanguage } from 'sql-formatter';
import type { Formatter } from '@dprint/formatter';

type PrettierFormatter = { parser: string; plugins: () => Promise<Plugin[]> };
const babelPlugins = () => Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')]);
const typescriptPlugins = () => Promise.all([import('prettier/plugins/typescript'), import('prettier/plugins/estree')]);
const cssPlugins = async () => [await import('prettier/plugins/postcss')];
const webFormatters: Record<string, PrettierFormatter> = {
  javascript: { parser: 'babel', plugins: babelPlugins },
  jsx: { parser: 'babel', plugins: babelPlugins },
  typescript: { parser: 'typescript', plugins: typescriptPlugins },
  tsx: { parser: 'typescript', plugins: typescriptPlugins },
  json: { parser: 'json', plugins: babelPlugins },
  yaml: { parser: 'yaml', plugins: async () => [await import('prettier/plugins/yaml')] },
  html: { parser: 'html', plugins: async () => [await import('prettier/plugins/html')] },
  css: { parser: 'css', plugins: cssPlugins },
  scss: { parser: 'scss', plugins: cssPlugins },
  less: { parser: 'less', plugins: cssPlugins },
  markdown: { parser: 'markdown', plugins: async () => [await import('prettier/plugins/markdown')] },
};
const sqlDialects: Record<string, SqlLanguage> = {
  sql: 'sql', postgresql: 'postgresql', mysql: 'mysql', mariadb: 'mariadb', sqlite: 'sqlite', tsql: 'transactsql',
};
const aliases: Record<string, string> = {
  js: 'javascript', ts: 'typescript', py: 'python', yml: 'yaml', md: 'markdown',
  bash: 'shell', sh: 'shell', ps1: 'powershell', pwsh: 'powershell', hcl: 'terraform', tf: 'terraform', tofu: 'terraform',
  postgres: 'postgresql', pgsql: 'postgresql', mssql: 'tsql', 'ms sql': 'tsql', 'sql server': 'tsql',
  't-sql': 'tsql', 'mariadb sql': 'mariadb',
};

export function codeLanguageKey(language?: string) {
  const key = language?.trim().toLowerCase() ?? '';
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

export function canFormatCode(language: string) {
  return language === 'python' || language === 'terraform' || Object.hasOwn(webFormatters, language) || Object.hasOwn(sqlDialects, language);
}

let pythonFormatter: Promise<(source: string, filename: string) => string> | undefined;
function loadPythonFormatter() {
  pythonFormatter ??= import('@wasm-fmt/ruff_fmt/vite').then(async ({ default: init, format }) => {
    await init();
    return format;
  }).catch(error => { pythonFormatter = undefined; throw error; });
  return pythonFormatter;
}

let terraformFormatter: Promise<Formatter> | undefined;
function loadTerraformFormatter() {
  terraformFormatter ??= Promise.all([import('@dprint/formatter'), import('@dprint/terraform/plugin.wasm?url')])
    .then(([{ createStreaming }, asset]) => createStreaming(fetch(asset.default)))
    .catch(error => { terraformFormatter = undefined; throw error; });
  return terraformFormatter;
}

export async function formatCode(text: string, language: string) {
  if (language === 'python') return (await loadPythonFormatter())(text, 'snippet.py');
  if (language === 'terraform') return (await loadTerraformFormatter()).formatText({ filePath: 'snippet.tf', fileText: text });
  if (Object.hasOwn(sqlDialects, language)) {
    const { format } = await import('sql-formatter');
    return format(text, { language: sqlDialects[language] });
  }
  if (Object.hasOwn(webFormatters, language)) {
    const { parser, plugins } = webFormatters[language];
    const [prettier, parsers] = await Promise.all([import('prettier/standalone'), plugins()]);
    return prettier.format(text, { parser, plugins: parsers });
  }
  return text;
}

export async function formatApiBody(text: string, language: 'json' | 'xml') {
  if (language === 'json') {
    JSON.parse(text);
    return formatCode(text, 'json');
  }
  const document = new DOMParser().parseFromString(text, 'application/xml');
  if (document.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'parsererror').length ||
      document.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml', 'parsererror').length) {
    throw new Error('Invalid XML.');
  }
  const [prettier, xml] = await Promise.all([import('prettier/standalone'), import('@prettier/plugin-xml')]);
  return prettier.format(text, { parser: 'xml', plugins: [xml.default], xmlWhitespaceSensitivity: 'strict' });
}
