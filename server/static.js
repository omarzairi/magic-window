import { extname, resolve, sep } from 'node:path';

const PAGE_ROUTES = new Set(['/', '/callback']);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

/**
 * Map a request path to a file inside rootDir, or null if it would escape it.
 * "/" and "/callback" both serve the single page.
 */
export function resolveStaticPath(rootDir, urlPath) {
  if (PAGE_ROUTES.has(urlPath)) return resolve(rootDir, 'index.html');
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const root = resolve(rootDir);
  const filePath = resolve(root, `.${decoded}`);
  return filePath.startsWith(root + sep) ? filePath : null;
}

export function contentType(filePath) {
  return TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}
