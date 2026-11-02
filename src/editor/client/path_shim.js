// Browser stand-in for node:path (the render modules only join font paths).

export function join(...parts) {
  const out = [];
  const abs = parts[0]?.startsWith('/');
  for (const seg of parts.join('/').split(/[\\/]+/)) {
    if (!seg || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return (abs ? '/' : '') + out.join('/');
}

export const resolve = join;
export const basename = (p) => p.split(/[\\/]/).pop();
export const dirname = (p) => p.replace(/[\\/][^\\/]*$/, '') || '/';
export default { join, resolve, basename, dirname };
