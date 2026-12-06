import { boundedJson } from './member-chat.mjs';

const DAY = 86400000;

export async function readAllianceLineAudience(env,fetcher,now = Date.now()) {
  const token = env.LINE_CHANNEL_ACCESS_TOKEN?.trim();
  if (!token) return null;
  for (const offset of [1,2,3]) {
    const date = new Date(now+9*3600000-offset*DAY).toISOString().slice(0,10);
    const url = new URL('https://api.line.me/v2/bot/insight/followers');
    url.searchParams.set('date',date.replaceAll('-',''));
    const response = await fetcher(url.href,{
      headers:{Authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(2500)
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const stats = await boundedJson(response,4096);
    if (stats.status==='unready') continue;
    if (stats.status==='ready' && Number.isSafeInteger(stats.followers) && stats.followers>=0) {
      return {followers:stats.followers,date};
    }
    return null;
  }
  return null;
}
