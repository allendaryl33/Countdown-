/* Round 8, group 2: records that looked wrong. In each case the app was
   showing something true in a way that read as false, and in none of them
   is the fix to rewrite his records — only to say what is actually so.

   Invented people and jobs throughout. */
const REPO_DIR = process.env.APP_DIR || require('path').join(__dirname, '..');
const { chromium } = require(process.env.PW || 'playwright-core');
const APP = `file://${REPO_DIR}/index.html`, errs = [];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args:['--no-sandbox'] });
  const t = async (n, fn) => { try { await fn(); console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ' :: ' + e.message); errs.push(n + ': ' + e.message); } };
  const pg = await b.newPage({ viewport:{ width:1280, height:1000 } });
  pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  pg.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  await pg.goto(APP); await pg.waitForTimeout(500);
  await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForTimeout(400);
  const text = s => pg.evaluate(q => (document.querySelector(q) || {}).innerText || '', s);

  await pg.evaluate(() => {
    const base = Store.data.jobs[0];
    window.__mk = over => { const j = Object.assign(JSON.parse(JSON.stringify(base)), { id: uid('job'), no: Store.nextJobNo(),
      status:'complete', scheduledDate: todayStr(), laborHours: 0, laborRate: 145, flatPrice: null, billWith: null,
      timeEntries: [], parts: [{ desc:'Work', qty:1, price:300 }], materials: [], materialCost: 0, payment: null, log: [] }, over);
      Store.data.jobs.push(j); Store.save(); return j.id; };
  });

  /* R8c */
  const can = await pg.evaluate(() => { const i = __mk({ description:'cancelled after invoicing' });
    Store.setPayment(Store.job(i), { status:'invoiced' }); Store.job(i).status = 'cancelled'; Store.save(); return i; });

  await t('a cancelled job marked Invoiced says it was cancelled, rather than plain "Invoiced"', async () => {
    await pg.evaluate(() => { App.filters = { when:'all', status:'', techId:'', type:'' }; go('jobs'); render(); });
    await pg.waitForTimeout(200);
    const row = await pg.evaluate(i => document.querySelector(`tr[data-job="${i}"]`).innerText, can);
    if (!/Was invoiced · job cancelled/.test(row)) throw new Error('row: ' + row);
  });
  await t('inside the job, it explains why the Invoices page leaves it out, and changes nothing', async () => {
    await pg.evaluate(i => openJob(i), can); await pg.waitForTimeout(300);
    const n = await text('[data-cancel-paynote]');
    if (!/cancelled, and it was marked Invoiced/i.test(n) || !/left out of the Invoices page/i.test(n)) throw new Error('note: ' + n);
    const st = await pg.evaluate(i => Store.job(i).payment.status, can);
    if (st !== 'invoiced') throw new Error('his record was changed to ' + st);
    await pg.evaluate(() => closeModal());
  });
  await t('an ordinary invoiced job keeps its plain badge', async () => {
    const r = await pg.evaluate(() => { const i = __mk({}); Store.setPayment(Store.job(i), { status:'invoiced' });
      const h = payBadge(Store.job(i)); Store.job(i).status = 'cancelled'; Store.job(i).payment = null; Store.save(); return h; });
    if (/cancelled/.test(r) || !/Invoiced/.test(r)) throw new Error(r);
  });

  /* R8h */
  const par = await pg.evaluate(() => __mk({ description:'the parent' }));
  const kids = await pg.evaluate(p => [__mk({ billWith: p, status:'complete' }), __mk({ billWith: p, status:'scheduled', scheduledDate: addDays(todayStr(), -20) })], par);
  await t('before the invoice goes, an unfinished change of scope is tagged but not warned about', async () => {
    await pg.evaluate(i => openJob(i), par); await pg.waitForTimeout(300);
    if ((await pg.$$('[data-kid-open]')).length !== 1) throw new Error('tag count wrong');
    if (await pg.$('[data-bill-openkids]')) throw new Error('warned while nothing had gone out');
  });
  await t('once the invoice is paid, it says one of them isn\'t marked finished', async () => {
    await pg.evaluate(i => { Store.setPayment(Store.job(i), { status:'paid' }); openJob(i); }, par); await pg.waitForTimeout(300);
    const w = await text('[data-bill-openkids]');
    if (!/1 of these isn't marked finished, but this invoice is marked paid/.test(w)) throw new Error('warning: ' + w);
    const st = await pg.evaluate(i => Store.job(i).status, kids[1]);
    if (st !== 'scheduled') throw new Error('the job was changed to ' + st);
    await pg.evaluate(() => closeModal());
  });

  /* R8f */
  await t('a finished job\'s unticked materials don\'t read as still to pick up', async () => {
    const r = await pg.evaluate(() => { const i = __mk({ materials: [{ id: uid('mat'), text:'Elbow', qty:2, cost:null, got:false, addedAt:1 }] });
      openJob(i); const p = document.querySelector('#modal-root').innerText; const shop = Store.pickupList().some(x => x.rec.id === i);
      closeModal(); return { p, shop }; });
    if (/still to pick up/.test(r.p)) throw new Error('still says to pick up');
    if (!/1 never ticked as picked up · job finished/.test(r.p)) throw new Error('no plain words');
    if (r.shop) throw new Error('it is on the shopping list');
  });
  await t('an open job still says what is left to pick up', async () => {
    const p = await pg.evaluate(() => { const i = __mk({ status:'scheduled', materials: [{ id: uid('mat'), text:'Elbow', qty:2, cost:null, got:false, addedAt:1 }] });
      openJob(i); const p = document.querySelector('#modal-root').innerText; closeModal(); Store.job(i).status = 'cancelled'; Store.save(); return p; });
    if (!/1 still to pick up/.test(p)) throw new Error(p.slice(0, 200));
  });

  /* R8o */
  await t('a customer with only a city says "No street address", the same in the list and on the customer', async () => {
    const id = await pg.evaluate(() => { const c = { id: uid('cus'), name:'Ingrid Testperson', phone:'', email:'', address:'', city:'Edmonton', zone:'city', notes:'' };
      Store.data.customers.push(c); Store.save(); go('customers'); render(); return c.id; });
    await pg.waitForTimeout(200);
    const row = await pg.evaluate(i => document.querySelector(`tr[data-customer="${i}"]`).innerText, id);
    if (!/No street address/.test(row)) throw new Error('list: ' + row);
    await pg.evaluate(i => openCustomer(i), id); await pg.waitForTimeout(300);
    if (!await pg.$('[data-no-street]')) throw new Error('the customer shows a dash');
  });
  await t('the travel time is labelled as his zone setting, not a drive time from the address', async () => {
    const p = await text('#modal-root');
    if (!/Travel zone/i.test(p)) throw new Error('no label');
    if (!/not worked out from the address/i.test(p)) throw new Error('no explanation');
    await pg.evaluate(() => closeModal());
  });

  await b.close();
  if (errs.length){ console.log('\n' + errs.length + ' problem(s)'); errs.forEach(e => console.log('  - ' + e)); process.exit(1); }
  console.log('\nall good');
})();
