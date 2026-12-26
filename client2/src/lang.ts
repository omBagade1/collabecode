const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  json: 'json',
  css: 'css',
  html: 'html',
  md: 'markdown',
  xml: 'xml',
};

export function languageForPath(path: string): string {
  const extension = path.split('.').pop() ?? '';
  return LANGUAGE_BY_EXTENSION[extension.toLowerCase()] ?? 'plaintext';
}
