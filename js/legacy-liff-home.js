(() => {
  const primaryLiff = '1660923784-vViMTZ1y';
  const legacy = 'https://fangwl591021.github.io';
  const home = 'https://line.smartmenu.tw';
  const paths = {
    '/LINE-/': '/',
    '/LINE-/index.html': '/',
    '/LINE-/admin.html': '/admin.html',
    '/LINE-/admin-v2.html': '/admin-v2.html',
  };
  const oauth = /^(?:liff\.|(?:code|state|liffClientId|liffRedirectUri|friendship_status_changed|error|error_description|access_token|context_token|feature_token|id_token)$)/i;
  let ready;

  async function readCutover() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const response = await fetch(home + '/.well-known/points-pass-liff-home', {
        method: 'HEAD', cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal,
      });
      return response.status === 204;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  window.redirectLegacyPointsPassHome = async function(liffId) {
    const from = new URL(window.location.href);
    if (liffId !== primaryLiff || from.origin !== legacy || !Object.hasOwn(paths, from.pathname) ||
        from.hash || [...from.searchParams.keys()].some(key => oauth.test(key))) return false;
    ready ||= readCutover();
    if (!(await ready) || window.location.href !== from.href) return false;
    window.location.replace(home + paths[from.pathname] + from.search);
    return true;
  };
})();
