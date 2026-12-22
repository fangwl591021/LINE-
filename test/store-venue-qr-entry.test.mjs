import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker-entry.mjs';

test('printed venue QR takes precedence over the public storefront and forwards only its own code',async()=>{
  const code='ab'.repeat(16);
  const response=await worker.fetch(new Request(`https://shop.smartmenu.tw/q/${code}?ref=discard`),{});
  assert.equal(response.status,302);
  assert.equal(response.headers.get('Location'),`https://liff.line.me/1660923784-vViMTZ1y?venueQr=${code}`);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.equal((await worker.fetch(new Request('https://shop.smartmenu.tw/q/invalid'),{})).status,404);
  assert.equal((await worker.fetch(new Request(`https://shop.smartmenu.tw/q/${code}`,{method:'POST'}),{})).status,405);
});

test('venue QR API allows the LINE browser preflight and requires a verified bearer token',async()=>{
  const url='https://line-engine.fangwl591021.workers.dev/v1/store-venue-qr';
  const preflight=await worker.fetch(new Request(url,{method:'OPTIONS'}),{});
  assert.equal(preflight.status,204);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'),/Authorization/i);
  const response=await worker.fetch(new Request(url,{method:'POST',body:JSON.stringify({
    action:'approveGift',authenticatedUserId:'U'+'a'.repeat(32),lineAccessToken:'body-only'
  })}),{});
  assert.equal(response.status,401);
  assert.equal((await response.json()).code,'auth_required');
  assert.equal((await worker.fetch(new Request(url),{})).status,405);
});
