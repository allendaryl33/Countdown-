/* Round 8, group 3: things he could only find by going looking.

   - A waiver sent and not signed, or a job without its usual waiver, was
     only visible inside that one job.
   - A lead marked "not a job" opened nothing, so what they asked for was
     gone from view.
   - "Collected $0.00, December so far" beside three paid invoices read as
     nothing collected, ever.

   Invented people throughout. */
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

  /* ---------- R8g ---------- */
  const setup = await pg.evaluate(() => {
    const tpl = Store.activeTemplates()[0];
    const j = Store.data.jobs.find(x => isOpen(x));
    j.type = Object.keys(Store.data.settings.typeWaivers || JOB_TYPE_WAIVERS).find(k => (Store.typeWaivers(k) || []).length);
    // a sent, unsigned link on this job
    const ask = Store.askWaiver('job', j, tpl, '');
    ask.tokens = ['tok_test']; ask.sentAt = Date.now() - 86400000;
    Store.save();
    return { jid: j.id, no: j.no, title: tpl.title, usual: Store.missingFor(j).map(t => t.title) };
  });

  await t('the Waivers page has an Outstanding tab with a count', async () => {
    await pg.evaluate(() => { go('waivers'); render(); }); await pg.waitForTimeout(200);
    const b = await text('[data-waiver-tab="outstanding"]');
    if (!/Outstanding \(\d+\)/.test(b)) throw new Error('tab: ' + b);
  });
  await t('a waiver sent and not signed is listed there, with the job it is for', async () => {
    await pg.click('[data-waiver-tab="outstanding"]'); await pg.waitForTimeout(200);
    const w = await text('[data-wv-waiting]');
    if (!w.includes(setup.title)) throw new Error('not listed: ' + w);
    if (!w.includes('PO ' + setup.no)) throw new Error('no job: ' + w);
    if (!/waiting for a signature/.test(w)) throw new Error('no status: ' + w);
  });
  await t('once it is signed, it leaves the list', async () => {
    await pg.evaluate(id => { const x = Store.waiverAsksForJob(Store.job(id))[0]; x.ask.signedId = 'sw_test'; Store.save(); render(); }, setup.jid);
    await pg.waitForTimeout(200);
    const w = await text('[data-wv-waiting]');
    if (w.includes(setup.title)) throw new Error('still listed');
  });
  await t('an open job missing its usual waiver is listed, and tapping it opens the job', async () => {
    const r = await pg.evaluate(() => {
      const t = Object.keys(Store.data.settings.typeWaivers || JOB_TYPE_WAIVERS).find(k => (Store.typeWaivers(k) || []).length);
      const j = Store.data.jobs.find(x => isOpen(x) && !(x.waiverAsks || []).length);
      j.type = t; Store.save(); render();
      return { id: j.id, no: j.no, miss: Store.missingFor(j).map(x => x.title) };
    });
    await pg.waitForTimeout(200);
    if (!r.miss.length) throw new Error('setup: nothing missing');
    const m = await text('[data-wv-missing]');
    if (!m.includes('PO ' + r.no) || !m.includes(r.miss[0])) throw new Error('not listed: ' + m);
    await pg.click(`[data-wv-missing] [data-job="${r.id}"]`); await pg.waitForTimeout(300);
    const open = await pg.evaluate(() => document.getElementById('modal-root').children.length);
    if (!open) throw new Error('nothing opened');
    await pg.evaluate(() => closeModal());
  });
  await t('a finished or cancelled job is not nagged about', async () => {
    const r = await pg.evaluate(() => Store.jobsMissingWaivers().every(x => isOpen(x.j)));
    if (!r) throw new Error('a closed job is listed');
  });

  /* ---------- R8m ---------- */
  const lead = await pg.evaluate(() => {
    const l = Store.addManualLead({ name:'Wilhelmina Testcase', phone:'7805550199', what:'Kitchen tap drips, wants a quote for a new one', address:'1 Nowhere Rd' });
    Store.leadDone(l.id, 'drop'); Store.save(); go('leads'); render(); return l.id;
  });
  await pg.waitForTimeout(250);
  await t('a dealt-with lead card shows the phone and what they asked for', async () => {
    const s = await text('[data-lead-sum]');
    if (!/780/.test(s) || !/Kitchen tap/.test(s)) throw new Error('card: ' + s);
  });
  await t('tapping a "not a job" lead opens what they sent', async () => {
    await pg.click(`.stop-main[data-lead-view="${lead}"]`); await pg.waitForTimeout(300);
    const d = await text('[data-lead-detail]');
    if (!/Kitchen tap drips/.test(d)) throw new Error('detail: ' + d);
    if (!/Marked not a job/.test(d)) throw new Error('no outcome: ' + d);
    await pg.evaluate(() => closeModal());
  });
  await t('and the What they sent button does the same, without putting it back', async () => {
    await pg.click(`button[data-lead-view="${lead}"]`); await pg.waitForTimeout(300);
    if (!/Kitchen tap drips/.test(await text('[data-lead-detail]'))) throw new Error('nothing opened');
    const still = await pg.evaluate(id => !!(Store.data.leadsDone || {})[id], lead);
    if (!still) throw new Error('viewing it put it back');
    await pg.evaluate(() => closeModal());
  });

  /* ---------- R8l ---------- */
  await t('Collected shows the all-time total next to this month', async () => {
    await pg.evaluate(() => {
      const j = Store.data.jobs[0]; j.status = 'complete'; j.parts = [{ desc:'Work', qty:1, price:500 }]; j.flatPrice = null; j.billWith = null;
      Store.setPayment(j, { status:'paid', amountPaid: 500 });
      j.payment.paidAt = new Date(2026, 0, 15).getTime();   // paid in January, not this month
      Store.save(); go('invoices'); render();
    });
    await pg.waitForTimeout(200);
    const f = await text('[data-collected-all]');
    const expect = await pg.evaluate(() => money(Store.invPaid().reduce((s,j) => s + (Number(j.payment.amountPaid) || 0), 0)));
    if (!f.includes(expect + ' all time')) throw new Error('foot: ' + f + ' expected ' + expect);
  });

  await b.close();
  if (errs.length){ console.log('\n' + errs.length + ' problem(s)'); errs.forEach(e => console.log('  - ' + e)); process.exit(1); }
  console.log('\nall good');
})();
