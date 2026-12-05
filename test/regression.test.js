'use strict';
/* Persian Flow 1.5.0 — regression suite for the 22 bugs found in the 1.4.0 review.
 * Run:  npm install && npx playwright install chromium && npm test
 * Each test is tagged with the bug number from CHANGELOG.md (v1.5.0). */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { withPage, closeBrowser, H, EXT, read } = require('./lib/harness');

const results = [];
const only = process.argv[2] || '';
async function test(id, name, fn) {
  if (only && !id.startsWith(only)) return;
  const t0 = Date.now();
  try {
    await fn();
    results.push({ id, name, ok: true });
    console.log(`  PASS  [${id}] ${name} (${Date.now() - t0}ms)`);
  } catch (e) {
    results.push({ id, name, ok: false, err: e.message });
    console.log(`  FAIL  [${id}] ${name}\n        ${e.message.split('\n').join('\n        ')}`);
  }
}
const eq = (a, b, m) => { if (a !== b) throw new Error((m || 'not equal') + `\n  actual:   ${JSON.stringify(a)}\n  expected: ${JSON.stringify(b)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const FA = 'سلام دنیا، این یک متن فارسی است.';

(async () => {
  console.log(`Persian Flow regression suite — extension dir: ${EXT}\n`);

  /* ───────────── اعداد ───────────── */
  await test('01', 'digits: English-dominant text with one Persian word keeps Latin digits', () =>
    withPage(H('<p id=a>He said سلام and then 3 people left at 10:45.</p><p id=b>سلام، شماره 3 و ساعت 10:45 است.</p>'), { pfDigits: true },
      async p => {
        const r = await p.evaluate(() => [a, b].map(e => e.textContent));
        eq(r[0], 'He said سلام and then 3 people left at 10:45.', 'English-dominant text was modified');
        eq(r[1], 'سلام، شماره ۳ و ساعت ۱۰:۴۵ است.', 'Persian-dominant text was not converted');
      }));

  await test('02', 'digits: toggling digits never changes the direction decision', async () => {
    const html = H('<p id=a>Transaction 1234567890 at Cafe سلام</p><p id=b>۱۲۳۴</p>');
    const q = p => p.evaluate(() => ({ a: getComputedStyle(a).direction, b: getComputedStyle(b).direction }));
    const off = await withPage(html, { pfDigits: false }, q);
    const on = await withPage(html, { pfDigits: true }, q);
    eq(on.a, off.a, 'direction flipped when digits were enabled');
    eq(off.a, 'ltr'); eq(on.b, 'rtl', 'digit-only Persian block must stay RTL');
  });

  await test('03', 'digits: hashes, versions, ids and URLs are not corrupted; plain numbers are converted', () =>
    withPage(H('<p id=a>کامیت b9afb33 با تگ v1.4.0 و https://github.com/x/y/pull/123 و GPT-4 و H2O ثبت شد</p><p id=b>ساعت 10:45 و 2.5% و 1404/05/12 و 3×4 و 3.14</p>'), { pfDigits: true },
      async p => {
        const r = await p.evaluate(() => [a, b].map(e => e.textContent));
        eq(r[0], 'کامیت b9afb33 با تگ v1.4.0 و https://github.com/x/y/pull/123 و GPT-4 و H2O ثبت شد');
        eq(r[1], 'ساعت ۱۰:۴۵ و ۲.۵% و ۱۴۰۴/۰۵/۱۲ و ۳×۴ و ۳.۱۴');
      }));

  await test('03b', 'digits: toggling off restores the exact original text', () =>
    withPage(H('<p id=a>سال 1404 و کد b9afb33 و ۵ نفر</p>'), { pfDigits: true }, async p => {
      eq(await p.evaluate(() => a.textContent), 'سال ۱۴۰۴ و کد b9afb33 و ۵ نفر');
      await p.evaluate(() => chrome.storage.sync.set({ pfDigits: false }));
      await p.waitForTimeout(700);
      eq(await p.evaluate(() => a.textContent), 'سال 1404 و کد b9afb33 و ۵ نفر');
    }));

  /* ───────────── تایپ ───────────── */
  const form = H('<input id=otp type=text inputmode=numeric autocomplete=one-time-code><input id=card type=text autocomplete=cc-number>'
    + '<input id=user type=text autocomplete=username><input id=search type=search><textarea id=ta></textarea><input id=ml type=text maxlength=3>'
    + '<input id=pin type=text name=pin_code><input id=pat type=text pattern="[0-9]*">');
  const typeAll = async p => {
    const r = {};
    for (const [id, text] of [['otp', '123456'], ['card', '4242424242424242'], ['user', 'kourosh2024'], ['search', 'iphone 15 pro'],
      ['ta', 'Order #4821 shipped'], ['ml', '1234567'], ['pin', '9876'], ['pat', '555']]) {
      await p.focus('#' + id); await p.keyboard.type(text); r[id] = await p.$eval('#' + id, e => e.value);
    }
    return r;
  };
  await test('04', 'typing: no conversion in OTP/card/username/search/English/maxlength/pattern fields', async () => {
    const on = await withPage(form, { pfDigits: true }, typeAll);
    const off = await withPage(form, { pfDigits: false }, typeAll);
    for (const k of Object.keys(off)) eq(on[k], off[k], `field #${k} differs from native typing`);
    eq(on.ml, '123', 'maxlength was bypassed');
  });

  const persianForm = H('<textarea id=ta></textarea><input id=ml maxlength=8 type=text><input id=sr type=search><div id=ce contenteditable style="min-height:30px"></div><input id=ev type=text>'
    + '<script>window.__ev=0;ev.addEventListener("input",()=>window.__ev++)</script>');
  await test('04b', 'typing: Persian context converts (input/textarea/search/contenteditable), English stays Latin', () =>
    withPage(persianForm, { pfDigits: true }, async p => {
      await p.focus('#ta'); await p.keyboard.type('سلام 2024 و English 15 و ۳4');
      eq(await p.$eval('#ta', e => e.value), 'سلام ۲۰۲۴ و English 15 و ۳۴');
      await p.focus('#sr'); await p.keyboard.type('قیمت 99 تومان');
      eq(await p.$eval('#sr', e => e.value), 'قیمت ۹۹ تومان');
      await p.focus('#ce'); await p.keyboard.type('پیام 7 تا');
      eq(await p.$eval('#ce', e => e.textContent), 'پیام ۷ تا');
      await p.focus('#ev'); await p.keyboard.type('سلام 5');
      eq(await p.$eval('#ev', e => e.value), 'سلام ۵');
      ok(await p.evaluate(() => window.__ev) >= 6, 'input events must still fire for every keystroke');
    }));

  await test('05', 'typing: maxlength is respected in a Persian context', () =>
    withPage(persianForm, { pfDigits: true }, async p => {
      await p.focus('#ml'); await p.keyboard.type('سلام 123456');
      const v = await p.$eval('#ml', e => e.value);
      ok(v.length <= 8, 'value exceeds maxlength: ' + v.length);
      eq(v, 'سلام ۱۲۳');
    }));

  await test('06', 'typing: undo history behaves exactly like native typing', async () => {
    const steps = async (p) => {
      await p.focus('#ta'); await p.keyboard.type('سلام 12 د');
      const s = []; for (let i = 0; i < 5; i++) { await p.keyboard.press('Control+z'); s.push(await p.$eval('#ta', e => e.value)); }
      return s;
    };
    const page = H('<textarea id=ta></textarea>');
    const on = await withPage(page, { pfDigits: true }, steps);
    const off = await withPage(page, { pfDigits: false }, steps);
    // پس از اولین undo، ارقام نباید «گیر» کرده باشند و دنباله باید با حالت بومی یکی باشد
    eq(on[0], off[0], 'first undo differs from native');
    ok(!/[۰-۹]/.test(on[1]), 'converted digits got stuck in the undo history: ' + JSON.stringify(on));
  });

  /* ───────────── فیلدها ───────────── */
  await test('07', 'fields: site-provided dir is never overwritten; empty fields keep their inherited direction; filled fields get auto', () =>
    withPage(H('<input id=i1 dir=rtl placeholder="جستجو"><textarea id=t1 dir=ltr></textarea><input id=i2 placeholder="Search"><div id=ce contenteditable dir=ltr></div><input id=i3>'), {},
      async p => {
        const r = await p.evaluate(() => ['i1', 't1', 'i2', 'ce'].map(id => [id, document.getElementById(id).getAttribute('dir'), getComputedStyle(document.getElementById(id)).direction]));
        eq(JSON.stringify(r), JSON.stringify([['i1', 'rtl', 'rtl'], ['t1', 'ltr', 'ltr'], ['i2', null, 'ltr'], ['ce', 'ltr', 'ltr']]));
        await p.focus('#i3'); await p.keyboard.type('سلام');
        eq(await p.$eval('#i3', e => e.getAttribute('dir')), 'auto', 'filled field should follow its content');
        await p.keyboard.press('Control+a'); await p.keyboard.press('Delete');
        await p.evaluate(() => i3.dispatchEvent(new Event('input', { bubbles: true })));
        eq(await p.$eval('#i3', e => e.getAttribute('dir')), null, 'dir must be restored when the field is emptied');
      }));

  await test('13', 'fields: password inputs are never read or marked', () =>
    withPage(H('<input id=pw type=password value="رمز۱۲۳abc">'), {}, async p => {
      eq(JSON.stringify(await p.evaluate(() => [pw.className, pw.getAttribute('dir')])), JSON.stringify(['', null]));
    }));

  /* ───────────── Shadow DOM ───────────── */
  await test('08', 'shadow: a late-attached root after 3000 elements is discovered (no 2500 cap)', () => {
    const filler = '<div>x</div>'.repeat(3000);
    const mk = `function mk(id){const h=document.getElementById(id);setTimeout(()=>{const sr=h.attachShadow({mode:'open'});sr.innerHTML='<p class=in>${FA}</p>';},400);} mk('early'); mk('late');`;
    return withPage(H('<div id=early></div>' + filler + '<div id=late></div>', mk), {}, async p => {
      await p.waitForTimeout(11000);
      const r = await p.evaluate(() => ['early', 'late'].map(id => getComputedStyle(document.getElementById(id).shadowRoot.querySelector('.in')).direction));
      eq(JSON.stringify(r), JSON.stringify(['rtl', 'rtl']));
    }, { wait: 300 });
  });

  await test('09', 'shadow: nested shadow roots are discovered', () => {
    const s = `const h1=document.getElementById('h1');const s1=h1.attachShadow({mode:'open'});s1.innerHTML='<p class=in1>${FA}</p><div id=h2></div>';
      const h2=s1.getElementById('h2');const s2=h2.attachShadow({mode:'open'});s2.innerHTML='<p class=in2>${FA}</p>';`;
    return withPage(H('<div id=h1></div>', s), {}, async p => {
      await p.waitForTimeout(9000);
      const r = await p.evaluate(() => { const s1 = h1.shadowRoot, s2 = s1.getElementById('h2').shadowRoot;
        return [getComputedStyle(s1.querySelector('.in1')).direction, getComputedStyle(s2.querySelector('.in2')).direction]; });
      eq(JSON.stringify(r), JSON.stringify(['rtl', 'rtl']));
    }, { wait: 300 });
  });

  /* ───────────── تراز ───────────── */
  await test('10', 'layout: centered/justified site alignment is preserved; default alignment still goes right', () =>
    withPage(H('<h1 id=h style="text-align:center">عنوان وسط‌چین مقاله</h1><p id=c style="text-align:center">این یک زیرنویس وسط‌چین فارسی است.</p>'
      + '<button id=b style="width:220px">ذخیره‌ی تغییرات</button><table><tr><th id=th style="text-align:center;width:220px">نام کاربری</th></tr></table>'
      + '<p id=j style="text-align:justify">' + FA + '</p><p id=n>' + FA + '</p>'), {}, async p => {
      const r = await p.evaluate(() => ['h', 'c', 'b', 'th', 'j', 'n'].map(id => getComputedStyle(document.getElementById(id)).textAlign));
      eq(JSON.stringify(r), JSON.stringify(['center', 'center', 'center', 'center', 'justify', 'right']));
    }));

  /* ───────────── کارایی ───────────── */
  await test('11', 'perf: a full pass on a big page never produces a multi-second long task, and still completes', async () => {
    const N = 8000;
    const body = Array.from({ length: N }, (_, i) => `<p>پیام شماره ${i} سلام دنیا، این یک متن فارسی با عدد 123 است.</p>`).join('');
    const init = `window.__lt=[];try{new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__lt.push(e.duration))).observe({type:'longtask',buffered:true});}catch(e){}`;
    await withPage(H(body), {}, async p => {
      for (let i = 0; i < 60; i++) {
        const done = await p.evaluate(() => document.querySelectorAll('p.__pf-rtl__').length);
        if (done === N) break;
        await p.waitForTimeout(500);
      }
      eq(await p.evaluate(() => document.querySelectorAll('p.__pf-rtl__').length), N, 'not every paragraph was processed');
      const mx = Math.max(0, ...(await p.evaluate(() => window.__lt)));
      ok(mx < 1000, `longest long task was ${Math.round(mx)}ms (limit 1000ms)`);
    }, { init, wait: 500 });
  });

  /* ───────────── فونت ───────────── */
  await test('12', 'fonts: Vazirmatn is really loaded as the glyph fallback of other fonts', () =>
    withPage(H('<p id=a>سلام دنیا Hello ۱۲۳ 123</p>'), { pfFontFamily: 'behdad' }, async p => {
      const cdp = await p.context().newCDPSession(p);
      await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
      const doc = await cdp.send('DOM.getDocument');
      const n = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#a' });
      const f = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId: n.nodeId })).fonts;
      ok(f.every(x => x.isCustomFont), 'some glyphs fell back to a system font: ' + JSON.stringify(f.map(x => x.familyName)));
      ok(f.some(x => x.familyName === 'Vazirmatn'), 'Vazirmatn fallback not used');
    }));

  await test('12b', 'fonts: all 15 fonts render Persian text with a custom (bundled) font', async () => {
    const ids = ['vazirmatn', 'estedad', 'mikhak', 'sahel', 'samim', 'shabnam', 'parastoo', 'nahid', 'gandom', 'tanha', 'behdad', 'katibeh', 'lalezar', 'amiri', 'nastaliq'];
    for (const id of ids) {
      await withPage(H('<p id=a>سلام دنیا Hello ۱۲۳</p>'), { pfFontFamily: id }, async p => {
        const cdp = await p.context().newCDPSession(p);
        await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
        const doc = await cdp.send('DOM.getDocument');
        const n = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#a' });
        const f = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId: n.nodeId })).fonts;
        ok(f.length && f.every(x => x.isCustomFont), `${id}: system font used → ${JSON.stringify(f.map(x => x.familyName))}`);
      }, { wait: 600 });
    }
  });

  await test('00', 'baseline: Persian paragraph is RTL/right/Vazirmatn, English paragraph untouched', () =>
    withPage(H(`<p id=a>${FA}</p><p id=e>Hello world in English.</p>`), {}, async p => {
      const r = await p.evaluate(() => ['a', 'e'].map(id => { const c = getComputedStyle(document.getElementById(id)); return [c.direction, c.textAlign, c.fontFamily.startsWith('Vazirmatn')]; }));
      eq(JSON.stringify(r), JSON.stringify([['rtl', 'right', true], ['ltr', 'start', false]]));
    }));

  /* ───────────── مانیفست / پکیج / مستندات (ایستا) ───────────── */
  const manifest = JSON.parse(read('manifest.json'));
  await test('14', 'manifest: description ≤ 132 chars (Chrome Web Store limit)', () =>
    ok(manifest.description.length <= 132, 'length = ' + manifest.description.length));
  await test('15', 'manifest: minimum_chrome_version covers :has() (≥105)', () =>
    ok(parseInt(manifest.minimum_chrome_version, 10) >= 105, 'minimum_chrome_version = ' + manifest.minimum_chrome_version));
  await test('16', 'fonts: Amiri is labelled «امیری» (not «آمیتا») everywhere', () => {
    const fonts = read('pf-fonts.js');
    ok(/faName: "امیری"/.test(fonts), 'pf-fonts.js label wrong');
    for (const f of ['pf-fonts.js', 'README.md', 'popup.html', 'popup.js', 'content.js'])
      ok(!/آمیتا/.test(read(f).replace(/«آمیتا»/g, '')), f + ' still says آمیتا (only the quoted historical note «آمیتا» is allowed)');
  });
  await test('17', 'fonts/README.md lists all 15 bundled families', () => {
    const fr = read('fonts/README.md');
    for (const fam of ['Vazirmatn', 'Estedad', 'Mikhak', 'Sahel', 'Samim', 'Shabnam', 'Parastoo', 'Nahid', 'Gandom', 'Tanha', 'Behdad', 'Katibeh', 'Lalezar', 'Amiri', 'Noto Nastaliq Urdu'])
      ok(fr.includes(fam), 'missing in fonts/README.md: ' + fam);
    const lic = fs.readdirSync(path.join(EXT, 'fonts/licenses'));
    ok(lic.length === 15, 'licenses count = ' + lic.length);
  });
  await test('18', 'test-page.html is current (v1.5.0, covers code chips, digits, alignment, fields, shadow DOM)', () => {
    const t = read('test-page.html');
    ok(t.includes('1.5.0') && !t.includes('1.1.0'), 'version label stale');
    for (const k of ['<code', 'data-case="digits"', 'data-case="align"', 'data-case="fields"', 'data-case="shadow-nested"'])
      ok(t.includes(k), 'missing scenario ' + k);
  });

  await test('18b', 'test-page.html behaves as documented when loaded with the extension (digits on)', async () => {
    const page = read('test-page.html');
    await withPage(page, { pfDigits: true }, async p => {
      await p.waitForTimeout(9000);
      const r = await p.evaluate(() => {
        const q = sel => document.querySelector(sel);
        const cards = [...document.querySelectorAll('.card')];
        const byCase = c => document.querySelector('[data-case="' + c + '"]');
        const digitsP = [...byCase('digits').querySelectorAll('p')].filter(x => !x.classList.contains('hint')).map(x => x.textContent);
        const align = byCase('align');
        const nested = document.getElementById('shadow-nested-host').shadowRoot;
        return {
          cards: cards.length,
          d0: digitsP[0], d1: digitsP[1], d2: digitsP[2],
          center: getComputedStyle(align.querySelector('h3')).textAlign,
          normal: getComputedStyle([...align.querySelectorAll('p')].pop()).textAlign,
          inner: getComputedStyle(nested.getElementById('inner').shadowRoot.querySelector('p')).direction,
          late: getComputedStyle(document.getElementById('shadow-late-host').shadowRoot.querySelector('p')).direction,
          pw: document.querySelector('input[type=password]').className,
          siteDir: document.querySelector('input[dir=rtl]').getAttribute('dir'),
        };
      });
      eq(r.cards, 15, 'card count'); // ۱۳ سناریوی شماره‌دار + ۲-ب و ۳-ب
      eq(r.d0, 'در سال ۱۴۰۴ ساعت ۱۰:۴۵ رشد ۲.۵% بود و ۳×۴ می‌شود ۱۲.');
      eq(r.d1, 'کامیت b9afb33 با تگ v1.5.0 و آدرس https://github.com/Kourosh242/Persian-Flow/pull/123 و مدل GPT-4 ثبت شد.');
      eq(r.d2, 'He said سلام and then 3 people left at 10:45 (باید Latin بماند).');
      eq(r.center, 'center'); eq(r.normal, 'right');
      eq(r.inner, 'rtl', 'nested shadow'); eq(r.late, 'rtl', 'late shadow');
      eq(r.pw, ''); eq(r.siteDir, 'rtl');
    }, { wait: 300 });
  });

  await test('19', 'popup: version label comes from the manifest; keyboard focus ring exists', () => {
    ok(/getManifest\(\)\.version/.test(read('popup.js')) && /version-static/.test(read('popup.js')), 'popup.js does not set version');
    ok(/\.toggle input:focus-visible \+ \.slider/.test(read('popup.html')), 'no focus ring for toggles');
    ok(read('popup.html').includes('v1.5.0'), 'popup.html default version stale');
  });
  await test('20', 'versions: every file agrees on 1.5.0', () => {
    eq(manifest.version, '1.5.0');
    for (const f of ['content.js', 'styles.css', 'pf-fonts.js', 'popup.js', 'background.js'])
      ok(read(f).includes('v1.5.0'), f + ' header not bumped');
    ok(read('README.md').includes('version-1.5.0'), 'README badge');
    ok(/## نسخه ۱\.۵\.۰/.test(read('CHANGELOG.md')), 'CHANGELOG top entry');
  });
  await test('21', 'background: update alarm is (re)created on every service-worker start', async () => {
    const calls = { get: 0, create: 0, created: null };
    const chrome = {
      runtime: { onStartup: { addListener() {} }, onInstalled: { addListener() {} }, getManifest: () => ({ version: '1.5.0' }) },
      alarms: { get(n, cb) { calls.get++; cb(undefined); }, create(n, o) { calls.create++; calls.created = [n, o]; }, onAlarm: { addListener() {} } },
      storage: { local: { get() {}, set() {} } }, action: {}, notifications: {}, tabs: {},
    };
    vm.runInNewContext(read('background.js'), { chrome, fetch: () => Promise.reject(new Error('offline')), console, setTimeout, Date, Promise });
    eq(calls.get, 1, 'alarms.get not called at startup'); eq(calls.create, 1, 'alarm not created when missing');
    ok(calls.created[1].periodInMinutes === 360, 'period should be 360 min');
  });
  await test('22', 'docs: no stray foreign characters / glued Latin letters in any text file', () => {
    const bad = /[\u1E00-\u1EFF\u0400-\u04FF\u3000-\u9FFF\uFF00-\uFFEF]/;
    const mix = /[\u0621-\u064A\u0671-\u06D3][A-Za-z]{1,6}[\u0621-\u064A\u0671-\u06D3]/; // فقط «حرف» فارسی؛ ارقام و علائم نه
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    for (const f of walk(EXT)) {
      if (/\.(woff2|png|txt)$/.test(f)) continue;
      const t = fs.readFileSync(f, 'utf8');
      ok(!bad.test(t), 'foreign characters in ' + path.relative(EXT, f));
      ok(!mix.test(t), 'glued Latin letters inside a Persian word in ' + path.relative(EXT, f));
    }
  });

  await closeBrowser();
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch(async e => { console.error('HARNESS ERROR', e); await closeBrowser(); process.exit(2); });
