import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const source = readFileSync(new URL('../js/modules/cropper.js', import.meta.url), 'utf8');

async function uploadCover({ width, height, target = 'my-v1-img-url', ratio = '400:600', oversized = false }) {
  const requests = [], options = [], encodings = [], errors = [];
  const input = { value: 'original-cover' };
  const button = { disabled: false };
  const document = { getElementById: id => id === target ? input : id === 'btn-confirm-crop' ? button : null };
  const window = {
    currentUploadTargetId: target,
    showToast(message, error) { if (error) errors.push(message); },
    fetchAPI(action, payload) { requests.push({ action, payload }); return { url: 'https://fixture.test/new-cover.jpeg' }; }
  };
  const cropperInstance = {
    getData: () => ({ width, height }),
    getCroppedCanvas(settings) {
      options.push(settings);
      return {
        width: Math.round(settings.width || width),
        height: Math.round(settings.height || height),
        toDataURL(type, quality) {
          encodings.push({ type, quality: Number(quality.toFixed(2)) });
          return 'data:image/jpeg;base64,' + (oversized ? 'A'.repeat(1340000) : 'AAAAAAAA');
        }
      };
    },
    destroy() {}
  };
  const context = createContext({ window, document, cropperInstance, ratio });
  runInContext(source, context);
  await runInContext('cropperOutputRatioState.default = ratio; window.confirmCustomImageCrop()', context);
  return { requests, options, encodings, errors, input, button };
}

test('portrait cover sizes are based on the selection and never prescale the source', async () => {
  const portrait = await uploadCover({ width: 800, height: 1200 });
  assert.equal(portrait.options[0].height, 1024);
  assert.ok(Math.abs(portrait.options[0].width - 1024 * 2 / 3) < 1);
  assert.equal(portrait.options[0].maxWidth, undefined);
  assert.equal(portrait.options[0].maxHeight, undefined);
  assert.equal(portrait.requests[0].action, 'uploadImageToR2');
  assert.deepEqual(portrait.encodings, [{ type: 'image/jpeg', quality: 0.94 }]);

  const small = await uploadCover({ width: 250, height: 375, ratio: 'free', target: 'v1-img-url' });
  assert.equal(small.options[0].width, 250);
  assert.equal(small.options[0].height, 375);
  assert.equal(small.options[0].maxHeight, undefined);
});

test('oversized selections keep the previous cover and preserve a usable crop dialog', async () => {
  const result = await uploadCover({ width: 800, height: 1200, oversized: true });
  assert.deepEqual(result.encodings.map(({quality}) => quality), [0.94, 0.90, 0.86]);
  assert.equal(result.requests.length, 0);
  assert.equal(result.input.value, 'original-cover');
  assert.equal(result.button.disabled, false);
  assert.equal(result.errors.length, 1);
});

test('store banners retain their existing sizing and encoding', async () => {
  const banner = await uploadCover({ width: 1600, height: 1000, target: 'input-store-banner', ratio: 'free' });
  assert.equal(banner.options[0].maxWidth, 800);
  assert.equal(banner.options[0].maxHeight, 800);
  assert.deepEqual(banner.encodings, [{ type: 'image/jpeg', quality: 0.8 }]);
});
