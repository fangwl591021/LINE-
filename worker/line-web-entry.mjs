const homeHost = 'line.smartmenu.tw';
const pagesRoot = 'https://fangwl591021.github.io/LINE-/';
const assetDirectories = new Set(['assets', 'css', 'data', 'js']);
const assetExtensions = /\.(?:html|m?js|css|json|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|mp4|webm|mp3|wav|webmanifest|pdf)$/i;

function publicFile(pathname) {
  const path = pathname.replace(/^\/LINE-(?=\/|$)/, '').replace(/^\//, '');
  if (!path) return 'index.html';
  const segments = path.split('/');
  if (segments.some(segment => {
    try {
      const decoded = decodeURIComponent(segment);
      return !decoded || decoded.startsWith('.') || /[\/\\\u0000-\u001f\u007f]/.test(decoded);
    } catch {
      return true;
    }
  })) return '';
  if (segments.length === 1) return /\.html$/i.test(path) || ['manifest.webmanifest', 'sw.js'].includes(path) ? path : '';
  return assetDirectories.has(segments[0]) && assetExtensions.test(path) ? path : '';
}

function errorResponse(request, status, message, headers = {}) {
  return new Response(request.method === 'HEAD' ? null : message, {
    status, headers: {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers},
  });
}

export async function serveLineWeb(request, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.origin !== `https://${homeHost}`) return errorResponse(request, 404, '找不到頁面。');
  if (!['GET', 'HEAD'].includes(request.method)) return errorResponse(request, 405, '不支援此請求。', {Allow: 'GET, HEAD'});
  if (url.pathname === '/.well-known/points-pass-liff-home') {
    return new Response(null, {status: 204, headers: {
      'Access-Control-Allow-Origin': 'https://fangwl591021.github.io', 'Cache-Control': 'no-store',
    }});
  }
  const file = publicFile(url.pathname);
  if (!file) return errorResponse(request, 404, '找不到頁面。');
  if (url.pathname === '/LINE-') {
    url.pathname = '/LINE-/';
    return new Response(null, {status: 308, headers: {Location: url.href, 'Cache-Control': 'no-store'}});
  }

  const document = /\.html$/i.test(file);
  const revalidate = document || /\.(?:m?js|css|webmanifest)$/i.test(file);
  const requestHeaders = new Headers();
  // Forward only public asset metadata. LIFF callbacks and user session headers stay at the browser origin.
  for (const name of ['range', 'if-range', 'if-none-match', 'if-modified-since']) {
    if (!document && request.headers.has(name)) requestHeaders.set(name, request.headers.get(name));
  }
  try {
    const response = await fetcher(pagesRoot + file, {
      method: request.method, headers: requestHeaders, redirect: 'manual',
      ...(revalidate ? {cache: 'no-cache'} : {}),
    });
    if (response.status === 404) return errorResponse(request, 404, '找不到頁面。');
    if (!(response.ok || [304, 416].includes(response.status))) {
      return errorResponse(request, 502, '點數通暫時無法載入，請稍後重試。');
    }
    const headers = new Headers(response.headers);
    headers.delete('Set-Cookie');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('X-Content-Type-Options', 'nosniff');
    if (document) headers.set('Cache-Control', 'no-store');
    return new Response(request.method === 'HEAD' ? null : response.body, {status: response.status, headers});
  } catch {
    return errorResponse(request, 502, '點數通暫時無法載入，請稍後重試。');
  }
}

export default {
  fetch(request) {
    return serveLineWeb(request);
  },
};
