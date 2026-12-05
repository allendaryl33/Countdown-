/* "A new version of the app is ready."

   Dec 5: the waiver links were live, he was told so, and his phone didn't
   have them. The installed app had been sitting in the background since
   before the merge; coming back to the front doesn't reload a page, so it
   was still running the old one. He sent "on my way" with no waiver and
   only found out why after a reset.

   These serve the app over http (the check is meaningless from a file) and
   swap what the "server" holds, the way a merge does. */
const REPO_DIR = process.env.APP_DIR || require('path').join(__dirname, '..');
const fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PW || 'playwright-core');
const errs = [];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args:['--no-sandbox'] });
  const t = async (n, fn) => { try { await fn(); console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ' :: ' + e.message); errs.push(n + ': ' + e.message); } };
  const original = fs.readFileSync(path.join(REPO_DIR, 'index.html'), 'utf8');
  let served = original, fetches = 0, offline = false;
  const pg = await b.newPage({ viewport:{ width:390, height:844 } });
  pg.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  pg.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('CONSOLE: ' + m.text()); });
  await pg.route('http://app.test/**', async route => {
    const u = new URL(route.request().url());
    if (u.pathname === '/' || u.pathname === '/index.html'){
      if (u.search.includes('update-check')) fetches++;
      if (offline && u.search.includes('update-check')) return route.abort('internetdisconnected');
      return route.fulfill({ status:200, contentType:'text/html', body: served });
    }
    const f = path.join(REPO_DIR, u.pathname);
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status:200, body: fs.readFileSync(f) });
    return route.fulfill({ status:404, body:'' });
  });
  await pg.goto('http://app.test/index.html'); await pg.waitForTimeout(500);
  const bar = () => pg.$('#update-bar');
  const check = () => pg.evaluate(async () => { Update.last = 0; await Update.check(); });

  await t('nothing shows while the server has the same app he is running', async () => {
    await check();
    if (!fetches) throw new Error('it never asked the server');
    if (await bar()) throw new Error('a bar showed with nothing new');
  });

  await t('it asks by itself a few seconds after opening', async () => {
    const before = fetches;
    await pg.reload(); await pg.waitForTimeout(5800);
    if (fetches <= before) throw new Error('no check after opening');
  });

  await t('a merge lands on the server: the bar says a new version is ready', async () => {
    served = original.replace('const Update = {', 'const Update = { /* newer */');
    await check();
    const b = await bar();
    if (!b) throw new Error('no bar');
    const text = await b.innerText();
    if (!/new version of the app is ready/i.test(text)) throw new Error('says: ' + text);
  });

  await t('it never reloads on its own — only when he taps', async () => {
    await pg.evaluate(() => { window.__stillHere = true; });
    await check(); await pg.waitForTimeout(400);
    if (!await pg.evaluate(() => window.__stillHere === true)) throw new Error('the page reloaded without a tap');
  });

  await t('with something open, tapping Update asks first, and Cancel keeps it', async () => {
    await pg.evaluate(() => openJob(Store.data.jobs[0].id)); await pg.waitForTimeout(300);
    if (!await pg.evaluate(() => document.getElementById('modal-root').children.length)) throw new Error('setup: nothing open');
    await pg.click('[data-update-now]'); await pg.waitForTimeout(300);
    const q = await pg.evaluate(() => (document.getElementById('ask-root') || {}).innerText || '');
    if (!/still open/i.test(q)) throw new Error('no question: ' + q);
    await pg.click('[data-ask="no"]'); await pg.waitForTimeout(400);
    if (!await pg.evaluate(() => window.__stillHere === true)) throw new Error('it reloaded after Cancel');
    await pg.evaluate(() => closeModal());
  });

  await t('tapping Update loads the new version, and the bar is gone', async () => {
    await Promise.all([pg.waitForNavigation(), pg.click('[data-update-now]')]);
    await pg.waitForTimeout(500);
    const r = await pg.evaluate(() => ({ newer: document.scripts[0].text.includes('/* newer */'), was: window.__stillHere === true }));
    if (r.was) throw new Error('no reload happened');
    if (!r.newer) throw new Error('reloaded, but still on the old code');
    await check();
    if (await bar()) throw new Error('the bar is up on the version it asked for');
  });

  await t('× puts it away for now, and it comes back when he returns to the app', async () => {
    served = original;
    await check();
    if (!await bar()) throw new Error('setup: no bar');
    await pg.click('[data-update-later]'); await pg.waitForTimeout(200);
    if (await bar()) throw new Error('× did not put it away');
    await pg.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value:'visible', configurable:true }); document.dispatchEvent(new Event('visibilitychange')); });
    await pg.waitForTimeout(300);
    if (!await bar()) throw new Error('it never came back');
  });

  await t('with no signal it says nothing, rather than claim anything either way', async () => {
    await pg.reload(); await pg.waitForTimeout(300);
    served = original.replace('const Update = {', 'const Update = { /* newer again */');
    offline = true;
    await check();
    if (await bar()) throw new Error('a bar from a check that never reached the server');
    offline = false;
  });

  await t('a page that is not the app (an error page, a login wall) is not a new version', async () => {
    served = '<html><body><h1>Service unavailable</h1></body></html>';
    await check();
    if (await bar()) throw new Error('an error page was called a new version');
    served = original;
  });

  await b.close();
  if (errs.length){ console.log('\n' + errs.length + ' problem(s)'); errs.forEach(e => console.log('  - ' + e)); process.exit(1); }
  console.log('\nall good');
})();
