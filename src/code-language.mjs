/** @type {[string, RegExp][]} */
const signatures = [
  ['PHP', /^<\?php\b/i],
  ['PowerShell', /^#!.*\b(?:pwsh|powershell)\b|^\s*(?:\$[\w:]+\s*=|\[[\w.]+\]\s*\$\w+|(?:Get|Set|Write|New|Remove|Invoke|ForEach)-[A-Z][\w-]*\b)/m],
  ['Python', /^#!.*\bpython(?:[\d.]*)\b|^\s*(?:(?:async\s+)?def\s+\w+\([^\n]*\).*:\s*(?:#.*)?$|from\s+[\w.]+\s+import\s+\w|if\s+__name__\s*==|class\s+\w+(?:\([^\n]*\))?:\s*$|print\s*\()/m],
  ['Shell', /^#!.*\b(?:bash|sh|zsh|dash|fish|ksh)\b|^\s*(?:export\s+\w+=|(?:set\s+-[\w]+|fi|esac)\s*$|(?:echo|sudo|chmod|curl|kubectl|docker|terraform)\s+\S)/m],
  ['Dockerfile', /^(?:[ \t]*#.*\n)*[ \t]*FROM[ \t]+[\w${}][^\n]*(?:\n|$)/],
  ['Terraform', /^\s*(?:(?:resource|data)\s+"[^"]+"\s+"[^"]+"|(?:provider|variable|output|module)\s+"[^"]+"|(?:terraform|locals))\s*\{/m],
  ['SQL', /\bselect\s+[\s\S]+?\s+from\s+[\w"'\[\x60(]|^\s*(?:(?:create|alter|drop)\s+(?:table|view|index|schema|database)|insert\s+into|delete\s+from|update\s+[\w.]+\s+set)\b/im],
  ['HTML', /^\s*(?:<!doctype\s+html\b|<(?:html|head|body|div|span|meta|link|script|style|section|article|main|table|button|p|a|h[1-6])(?=[\s/>]))/i],
  ['XML', /^\s*(?:<\?xml\b|<([a-zA-Z_][\w.:-]*)(?:\s[^<>]*)?>[\s\S]*<\/\1>|<[a-zA-Z_][\w.:-]*(?:\s[^<>]*)?\/\s*>)/],
  ['C++', /^\s*#\s*include\s*<(?:iostream|vector|string|memory|map)>|\bstd::|\busing\s+namespace\s+std\s*;/m],
  ['C', /^\s*#\s*include\s*<(?:stdio|stdlib|string|stdint|stdbool)\.h>/m],
  ['C#', /^\s*using\s+System(?:\.[\w.]+)?\s*;|\bConsole\.Write(?:Line)?\s*\(|\bnamespace\s+[\w.]+\s*[;{]/m],
  ['Java', /^\s*(?:package\s+[\w.]+\s*;|import\s+(?:java|javax)\.[\w.*]+;)|\bSystem\.out\.print(?:ln)?\s*\(|\bpublic\s+static\s+void\s+main\s*\(/m],
  ['Go', /^\s*(?:package\s+\w+[ \t]*$|func\s+\w+\s*\()|\b(?:fmt\.Print(?:ln|f)?|make\(chan)\b/m],
  ['Rust', /\b(?:pub\s+)?fn\s+\w+\s*\(|\b(?:println|vec|format)!\s*[([]|^\s*use\s+[\w:]+::/m],
  ['TypeScript', /\b(?:interface\s+\w+\s*(?:extends\s+[^\n{]+)?\{|type\s+\w+\s*=|(?:const|let|var)\s+\w+\s*:\s*[\w{[(]|import\s+type\s+)|\)\s*:\s*(?:string|number|boolean|void|Promise|unknown)\b/m],
  ['JavaScript', /\b(?:(?:const|let|var)\s+[\w$]+\s*=|(?:async\s+)?function\s*[\w$]*\s*\(|console\.(?:log|warn|error)\(|(?:module\.exports|exports\.\w+)\s*=|(?:import|export)\s+.+\s+from\s+['"]|(?:document|window)\.[\w$]+)|(?:\([^\n]*\)|[\w$]+)\s*=>/m],
  ['CSS', /^\s*(?:[.#][\w-]+|:[\w-]+|[a-z][\w-]*)[^{};=\n]*\{\s*[\w-]+\s*:\s*[^{};]+[;}]/im],
  ['YAML', /^(?:---\s*$|(?:[ \t]*-\s+)?[\w.-]+:[ \t]*(?:[^\n]*))\n(?:[ \t]*(?:#[^\n]*)?\n)*[ \t]*(?:-\s+|[\w.-]+:[ \t]*(?:\S|$))/m],
];

/** @param {string} source */
export function detectCodeLanguage(source) {
  const code = source.trim();
  if (!code) return undefined;
  if (/^[{\[]/.test(code)) {
    try {
      JSON.parse(code);
      return 'JSON';
    } catch {
      // Incomplete JSON and similar syntax, such as a PowerShell attribute, can still match below.
    }
  }
  const sample = code.slice(0, 12000);
  return signatures.find(([, pattern]) => pattern.test(sample))?.[0];
}
