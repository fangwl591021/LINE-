import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const project = process.env.POINTPASS_TEST_REPO || fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(join(project, 'package.json'));
let playwright;
try { playwright = require('playwright'); } catch {
  try { playwright = require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'); } catch {}
}

test('member card upload keeps a sharp 2:3 cover and leaves store banner output at 800px', {skip: !playwright}, async t => {
  const browser = await playwright.chromium.launch({channel:'chrome', headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844}, isMobile:true, hasTouch:true, deviceScaleFactor:3});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.abort());
  await page.setContent(`
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <div id="cropper-modal" class="hidden"><div><img id="cropper-image" alt="待裁切"></div></div>
    <button id="btn-confirm-crop">確認裁切</button>
    <input id="file-my-v1-img" type="file" accept="image/*"
      onchange="window.uploadCustomImageToR2(this, 'my-v1-img-url', 400 / 600)">
    <input id="my-v1-img-url">
    <input id="hidden-banner-upload" type="file" accept="image/*"
      onchange="window.uploadCustomImageToR2(this, 'input-store-banner')">
    <input id="input-store-banner">
    <img id="setting-preview-banner" alt="橫幅預覽">
  `);
  await page.evaluate(() => {
    window.cropperInstance = null;
    window.activatedCrops = 0;
    window.uploads = [];
    window.cardImageUpdates = [];
    window.showToast = () => {};
    window.setMyUploadImage = (url, ratio) => window.cardImageUpdates.push({url, ratio});
    window.fetchAPI = async (action, payload, quiet) => {
      if (action !== 'uploadImageToR2') throw new Error('Unexpected action ' + action);
      const output = new Image();
      output.src = payload.base64Image;
      await output.decode();
      const url = `https://fixture.test/upload-${window.uploads.length + 1}.jpg`;
      window.uploads.push({action,quiet,width:output.naturalWidth,height:output.naturalHeight,
        type:payload.base64Image.split(';')[0].replace(/^data:/,''), length:payload.base64Image.length, url});
      return {success:true,url};
    };
    window.Cropper = class {
      constructor(image, options) {
        this.image = image;
        this.ratio = options.aspectRatio;
        window.activatedCrops++;
      }
      getData() {
        const sourceWidth = this.image.naturalWidth, sourceHeight = this.image.naturalHeight;
        if (!Number.isFinite(this.ratio)) return {x:0,y:0,width:sourceWidth,height:sourceHeight};
        const width = Math.min(sourceWidth,sourceHeight * this.ratio);
        const height = width / this.ratio;
        return {x:(sourceWidth-width)/2,y:(sourceHeight-height)/2,width,height};
      }
      getImageData() {
        return {naturalWidth:this.image.naturalWidth,naturalHeight:this.image.naturalHeight};
      }
      getCroppedCanvas(options = {}) {
        const crop = this.getData();
        const ratio = crop.width / crop.height;
        const requestedWidth = options.width ?? (options.height ? options.height * ratio : crop.width);
        const requestedHeight = options.height ?? requestedWidth / ratio;
        const scale = Math.min(1, (options.maxWidth ?? Infinity) / requestedWidth, (options.maxHeight ?? Infinity) / requestedHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(requestedWidth * scale));
        canvas.height = Math.max(1, Math.round(requestedHeight * scale));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = options.imageSmoothingQuality || 'low';
        ctx.drawImage(this.image,crop.x,crop.y,crop.width,crop.height,0,0,canvas.width,canvas.height);
        return canvas;
      }
      destroy() {}
    };
  });
  await page.addScriptTag({content:readFileSync(join(project,'js/modules/cropper.js'),'utf8')});

  async function exerciseUpload(selector, size, sequence) {
    const encoded = await page.evaluate(({width,height,noisy}) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff9e8';
      ctx.fillRect(0,0,width,height);
      ctx.fillStyle = '#153e2d';
      ctx.font = '24px sans-serif';
      ctx.fillText('PointPass test cover',20,45);
      if (noisy) {
        const pixels = ctx.getImageData(0,0,width,height);
        let seed = 1;
        for (let pixel = 0; pixel < pixels.data.length; pixel += 4) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          pixels.data[pixel] = seed >>> 24;
          pixels.data[pixel + 1] = (seed >>> 16) & 255;
          pixels.data[pixel + 2] = (seed >>> 8) & 255;
        }
        ctx.putImageData(pixels,0,0);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    }, size);
    await page.locator(selector).setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')});
    await page.waitForFunction(index => window.activatedCrops === index, sequence);
    await page.locator('#btn-confirm-crop').click();
    await page.waitForFunction(index => window.uploads.length === index, sequence);
    return page.evaluate(index => window.uploads[index - 1],sequence);
  }

  const portrait = await exerciseUpload('#file-my-v1-img',{width:1600,height:2400},1);
  assert.equal(portrait.height,1024);
  assert.ok(Math.abs(portrait.width - 1024 * 2 / 3) <= 1, 'portrait stays at 2:3 after rounding');
  assert.equal(portrait.type,'image/png');
  assert.equal(portrait.action,'uploadImageToR2');
  assert.equal(portrait.quiet,true);
  assert.equal(await page.locator('#my-v1-img-url').inputValue(),portrait.url);
  const updates = await page.evaluate(() => window.cardImageUpdates);
  assert.equal(updates.length,1);
  assert.equal(updates[0].url,portrait.url);
  const [width,height] = String(updates[0].ratio).split(/[:/]/).map(Number);
  assert.ok(Math.abs(width / height - 2 / 3) < 0.002,'the saved layout ratio remains 2:3');

  const small = await exerciseUpload('#file-my-v1-img',{width:260,height:390},2);
  assert.deepEqual([small.width,small.height],[260,390], 'a small original is not upscaled');

  const photo = await exerciseUpload('#file-my-v1-img',{width:683,height:1024,noisy:true},3);
  assert.equal(photo.type,'image/jpeg','an oversized PNG uses the high-quality JPEG fallback');
  assert.equal(photo.height,1024,'the JPEG fallback preserves crop resolution');
  assert.ok(photo.length <= 1333300,'encoded cover stays within the upload budget');

  const banner = await exerciseUpload('#hidden-banner-upload',{width:1400,height:800},4);
  assert.equal(banner.width,800);
  assert.equal(banner.height,Math.round(800 * 800 / 1400));
  assert.equal(banner.type,'image/jpeg');
  assert.equal(banner.action,'uploadImageToR2');
  assert.equal(await page.locator('#input-store-banner').inputValue(),banner.url);
  assert.equal(await page.evaluate(() => window.cardImageUpdates.length),3);
  assert.deepEqual(errors,[]);
});
