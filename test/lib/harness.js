'use strict';
/* Persian Flow — Chromium test harness.
 *
 * Headless Chromium cannot load an unpacked extension, so the extension's own
 * files (pf-fonts.js + content.js + styles.css) are injected into the page
 * exactly as the manifest would (document_start), with only `chrome.storage`
 * and `chrome.runtime.getURL` mocked. Behaviour, CSS and layout are real.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

let playwright;
try { playwright = require('playwright'); }
catch (e) { playwright = require('/opt/npm-tools/node_modules/playwright'); }
const { chromium } = playwright;

const EXT = process.env.PF_EXT
  ? path.resolve(process.env.PF_EXT)
  : path.resolve(__dirname, '..', '..', 'PersianFlow-1.5.0');

const read = f => fs.readFileSync(path.join(EXT, f), 'utf8');
const CSS = read('styles.css');
const FONTS_JS = read('pf-fonts.js');
const CONTENT_JS = read('content.js');

function mockChrome(prefs) {
  return `(()=>{
    const store = Object.assign({}, ${JSON.stringify(prefs || {})});
    const listeners = [];
    const chromeMock = {
      runtime:{ getURL:p=>'/__ext__/'+p, id:'x' },
      storage:{
        sync:{ get:(def,cb)=>{ cb(Object.assign({},def,store)); },
               set:(o,cb)=>{ const ch={}; for(const k in o){ ch[k]={oldValue:store[k],newValue:o[k]}; store[k]=o[k]; } listeners.forEach(f=>f(ch,'sync')); cb&&cb(); } },
        onChanged:{ addListener:f=>listeners.push(f) }
      }
    };
    Object.defineProperty(window,'chrome',{value:chromeMock,configurable:true,writable:true});
  })();`;
}

function startServer(pages) {
  return new Promise(res => {
    const s = http.createServer((req, r) => {
      const u = req.url.split('?')[0];
      if (u.startsWith('/__ext__/')) {
        const f = path.join(EXT, u.slice(9));
        if (fs.existsSync(f)) {
          r.writeHead(200, { 'Content-Type': f.endsWith('woff2') ? 'font/woff2' : 'text/plain', 'Access-Control-Allow-Origin': '*' });
          return r.end(fs.readFileSync(f));
        }
      }
      if (pages[u] !== undefined) {
        let html = pages[u];
        html = html.replace('<head>', '<head><style id="pf-css-inject">' + CSS + '</style>');
        r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return r.end(html);
      }
      r.writeHead(404); r.end('nf');
    }).listen(0, '127.0.0.1', () => res(s));
  });
}

let browser = null;
async function getBrowser() { if (!browser) browser = await chromium.launch(); return browser; }
async function closeBrowser() { if (browser) { await browser.close(); browser = null; } }

/** Open `html` with the extension injected (unless opts.noExt) and run fn(page). */
async function withPage(html, prefs, fn, opts) {
  opts = opts || {};
  const server = await startServer({ '/t': html });
  const ctx = await (await getBrowser()).newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (opts.init) await page.addInitScript(opts.init);
  if (!opts.noExt) {
    await page.addInitScript(mockChrome(prefs));
    await page.addInitScript(FONTS_JS);
    await page.addInitScript(CONTENT_JS);
  }
  await page.goto('http://127.0.0.1:' + server.address().port + '/t');
  await page.waitForTimeout(opts.wait === undefined ? 900 : opts.wait);
  try { return await fn(page, errors); }
  finally { await ctx.close(); server.close(); }
}

const H = (body, script) => '<!doctype html><html><head><meta charset="utf-8"></head><body>' + body
  + (script ? '<script>' + script + '</script>' : '') + '</body></html>';

module.exports = { withPage, closeBrowser, H, EXT, read };
