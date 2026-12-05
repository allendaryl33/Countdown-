/* Round 8, group 1: numbers that disagreed with each other, or said the
   opposite of the truth. Found in a friction sweep of the live app, Dec 4.

   Invented people and jobs throughout. Each test sets up the shape that was
   wrong, not his records. */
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

  const text = sel => pg.evaluate(s => (document.querySelector(s) || {}).innerText || '', sel);
  const panel = () => text('#modal-root');
  const view = () => text('#view');

  /* A clean slate: no finished or past-dated work but ours. */
  const mk = await pg.evaluate(() => {
    const today = todayStr();
    Store.data.jobs.forEach(j => { j.status = 'scheduled'; j.scheduledDate = today; j.payment = null; j.billWith = null; });
    const base = Store.data.jobs[0];
    window.__mk = over => { const j = Object.assign(JSON.parse(JSON.stringify(base)), { id: uid('job'), no: Store.nextJobNo(),
      status:'complete', scheduledDate: today, laborHours: 0, laborRate: 145, flatPrice: null, billWith: null,
      timeEntries: [], parts: [], materials: [], materialCost: 0, payment: null, log: [], estimateId: null, quotedTotal: null }, over);
      Store.data.jobs.push(j); Store.save(); return j.id; };
    return true;
  });

  /* ---------- R8a: past their date ---------- */
  const late = await pg.evaluate(() => __mk({ status:'scheduled', scheduledDate: addDays(todayStr(), -26), description:'late one' }));

  await t('a job still Scheduled for a day that has gone carries a Past due flag in the Jobs list', async () => {
    await pg.evaluate(() => { App.filters = { when:'all', status:'', techId:'', type:'' }; go('jobs'); render(); });
    await pg.waitForTimeout(250);
    const flag = await pg.evaluate(i => { const r = document.querySelector(`tr[data-job="${i}"]`); return r && r.querySelector('[data-pastdue]') ? r.querySelector('[data-pastdue]').innerText : null; }, late);
    if (!flag) throw new Error('no flag on the row');
    if (!/past due · 26 days/i.test(flag)) throw new Error('says: ' + flag);
  });

  await t('the dashboard no longer says everything is fine while one sits past its date', async () => {
    await pg.evaluate(() => { go('dashboard'); render(); }); await pg.waitForTimeout(250);
    const v = await view();
    if (!/1 job past its scheduled date/i.test(v)) throw new Error('no count in Needs attention');
    if (/Everything is assigned/i.test(v)) throw new Error('still says everything is assigned');
  });

  await t('tapping that line lists just the late ones', async () => {
    await pg.click('[data-pastdue-head]'); await pg.waitForTimeout(250);
    const rows = await pg.$$eval('#view tr[data-job]', r => r.map(x => x.dataset.job));
    if (rows.length !== 1 || rows[0] !== late) throw new Error('rows: ' + rows.length);
  });

  await t('Today shows it under "Past their date", instead of only "Nothing booked"', async () => {
    await pg.evaluate(() => { go('today'); render(); }); await pg.waitForTimeout(250);
    if (!await pg.$(`[data-today-pastdue]`)) throw new Error('no section');
    if (!await pg.$(`#view .stop[data-job="${late}"]`)) throw new Error('the job is not in it');
  });

  await t('a finished or cancelled job from the past is not past due', async () => {
    const r = await pg.evaluate(i => { const j = Store.job(i); const a = isPastDue(j);
      j.status = 'complete'; const b = isPastDue(j); j.status = 'cancelled'; const c = isPastDue(j);
      j.status = 'new'; j.scheduledDate = null; const d = isPastDue(j);
      j.status = 'cancelled'; Store.save(); return [a,b,c,d]; }, late);
    if (JSON.stringify(r) !== '[true,false,false,false]') throw new Error(JSON.stringify(r));
  });

  /* ---------- R8b: one answer to "ready to invoice" ---------- */
  await t('a finished $0 job is not "ready to invoice" on the dashboard, the same as on Invoices', async () => {
    const z = await pg.evaluate(() => __mk({ description:'a $0 return visit' }));
    const r = await pg.evaluate(() => { go('dashboard'); render(); const d = document.querySelector('[data-inv-go="tosend"]');
      const dash = d ? d.innerText : ''; go('invoices'); render();
      return { dash, inv: Store.invToSend().length }; });
    if (/· 1\b/.test(r.dash)) throw new Error('dashboard counts it: ' + r.dash);
    await pg.evaluate(i => { Store.job(i).status = 'cancelled'; Store.save(); }, z);
  });
  await t('and a real one shows the same count and sum on both', async () => {
    const z = await pg.evaluate(() => __mk({ description:'real', parts:[{ desc:'Valve', qty:1, price:200 }] }));
    const r = await pg.evaluate(() => { go('dashboard'); render();
      const dash = document.querySelector('[data-inv-go="tosend"]').innerText;
      go('invoices'); render();
      const st = [...document.querySelectorAll('#view .stat')].find(s => /Ready to invoice/i.test(s.innerText)).innerText;
      return { dash, st }; });
    const sum = r.st.match(/\$[\d,.]+/)[0];
    if (!r.dash.includes(sum) || !/· 1\b/.test(r.dash)) throw new Error(r.dash + ' vs ' + r.st);
    await pg.evaluate(i => { Store.job(i).status = 'cancelled'; Store.save(); }, z);
  });

  /* ---------- R8d / R8e: a flat job's own record ---------- */
  const flat = await pg.evaluate(() => __mk({ description:'flat reno', flatPrice: 2800, quotedTotal: 2800,
    parts: [{ desc:'Tile and fittings', qty:1, price:730 }],
    timeEntries: [{ id: uid('te'), startedAt: Date.now() - 3*3600000, endedAt: Date.now() - 3600000, note:'' }],
    materials: [{ id: uid('mat'), text:'Vanity', qty:1, cost: 1200, got:true, addedAt: 1 },
                { id: uid('mat'), text:'Tiling (sub)', qty:1, cost: 500, got:true, sub:true, addedAt: 2 },
                { id: uid('mat'), text:'Fittings', qty:4, cost: 12.5, got:false, addedAt: 3 }] }));
  const kid = await pg.evaluate(f => __mk({ description:'change of scope', billWith: f, parts:[{ desc:'Extra', qty:1, price:500 }] }), flat);
  await pg.evaluate(f => { Store.setPayment(Store.job(f), { status:'paid', amountPaid: Store.invoiceTotal(Store.job(f)) }); Store.save(); }, flat);
  const openFlat = async () => { await pg.evaluate(i => openJob(i), flat); await pg.waitForTimeout(350); };

  await t('the lines and the job are two differently named totals, and the job total is the one it bills', async () => {
    await openFlat();
    const p = await panel();
    if (!/Lines total\s*\$730\.00/.test(p)) throw new Error('no "Lines total $730.00"');
    const ft = await text('[data-flat-total]');
    if (!/\$3,530\.00/.test(ft) || !/flat \$2,800\.00 \+ priced lines \$730\.00/.test(ft)) throw new Error('flat total row: ' + ft);
    const tot = await pg.evaluate(i => Store.jobTotal(Store.job(i)), flat);
    if (tot !== 3530) throw new Error('setup: jobTotal ' + tot);
  });

  await t('the quote comparison uses what it bills: $730 more than quoted, not "under quote −$2,070"', async () => {
    const p = await panel();
    if (/Under quote|2,070/.test(p)) throw new Error('still the old, wrong comparison');
    const d = await text('[data-quote-diff]');
    if (d.trim() !== '$730.00') throw new Error('diff: ' + d);
    if (!/More than quoted by/.test(p)) throw new Error('no plain words');
    if (/[−-]\$/.test(d)) throw new Error('a minus sign');
  });

  await t('a flat job with hours on the clock says it is not billed by the hour', async () => {
    if (!await pg.$('[data-flat-nohours]')) throw new Error('no note beside the labour line');
  });

  await t('the payment card shows the invoice it balances against, and where the extra comes from', async () => {
    const r = await text('[data-pay-invtotal]');
    if (!/Invoice total/.test(r) || !/\$4,030\.00/.test(r)) throw new Error('got: ' + r);
    if (!/1 other job \$500\.00/.test(r)) throw new Error('no explanation of the $500: ' + r);
  });

  await t('the amount-received hint says what the box holds, not "leave at 0"', async () => {
    const p = await panel();
    if (/Leave at 0/.test(p)) throw new Error('old hint still there');
  });

  /* R8e */
  await t('parts cost empty and Materials has a total: it asks, with this job\'s own figure', async () => {
    const ask = await text('[data-matcost-ask]');
    if (!/Materials total \$1,750\.00/.test(ask)) throw new Error('asks with: ' + ask);
    const mc = await pg.evaluate(i => Store.job(i).materialCost, flat);
    if (mc) throw new Error('it filled it in by itself: ' + mc);
  });

  await t('No keeps the box empty, stops asking, and writes it down', async () => {
    await pg.click('[data-matcost-no]'); await pg.waitForTimeout(350);
    if (await pg.$('[data-matcost-ask]')) throw new Error('still asking');
    const j = await pg.evaluate(i => Store.job(i), flat);
    if (j.materialCost) throw new Error('No set a cost');
    if (!(j.log || []).some(l => /Kept parts cost empty/.test(l.text || l))) throw new Error('not in the log');
  });

  await t('a changed Materials list asks again, and Yes uses the new total', async () => {
    await pg.evaluate(i => { Store.job(i).materials.push({ id: uid('mat'), text:'Glass', qty:1, cost: 350, got:true, addedAt: 4 }); Store.save(); }, flat);
    await openFlat();
    const ask = await text('[data-matcost-ask]');
    if (!/\$2,100\.00/.test(ask)) throw new Error('asks with: ' + ask);
    await pg.click('[data-matcost-yes]'); await pg.waitForTimeout(350);
    const j = await pg.evaluate(i => Store.job(i), flat);
    if (j.materialCost !== 2100) throw new Error('cost is ' + j.materialCost);
    if (!(j.log || []).some(l => /Parts cost set to \$2,100\.00 from the Materials list/.test(l.text || l))) throw new Error('not in the log');
    if (await pg.$('[data-matcost-ask]')) throw new Error('still asking once it is set');
  });

  await t('a job with nothing costed in Materials is never asked', async () => {
    const r = await pg.evaluate(() => { const i = __mk({ description:'plain', parts:[{ desc:'x', qty:1, price:10 }],
      materials:[{ id: uid('mat'), text:'Tape', qty:1, cost:null, got:false, addedAt:1 }] }); openJob(i);
      const a = !!document.querySelector('[data-matcost-ask]'); closeModal(); Store.job(i).status = 'cancelled'; Store.save(); return a; });
    if (r) throw new Error('asked about a $0 list');
  });

  /* ---------- Time & Money ---------- */
  await pg.evaluate(() => closeModal());
  const untyped = await pg.evaluate(() => __mk({ type:'', description:'no type', laborHours: 0,
    timeEntries:[{ id: uid('te'), startedAt: Date.now() - 4*3600000 - 1000, endedAt: Date.now(), note:'' }] }));
  await pg.evaluate(() => { App.moneyRange = 30; go('timemoney'); render(); }); await pg.waitForTimeout(300);

  await t('every rate on Time & Money divides out from the hours shown beside it', async () => {
    const rows = await pg.$$eval('#view table:not(.kind-report):not(.sub-report) tbody tr', trs => trs.map(tr => [...tr.cells].map(c => c.innerText.trim())));
    const n = s => Number(String(s).replace(/[^0-9.]/g, ''));
    const bad = rows.filter(r => r.length > 5 && n(r[2]) > 0 && /\/hr/.test(r[r.length-1]))
      .filter(r => { const kept = n(r[4]) - (r.length === 8 ? n(r[5]) : 0);
        return Math.abs(Math.round(kept / n(r[2]) * 100) / 100 - n(r[r.length-1])) > 0.005; });
    if (!rows.length) throw new Error('no rows');
    if (bad.length) throw new Error(JSON.stringify(bad));
  });

  await t('the footer no longer invites adding the quoting hours on top', async () => {
    const v = await view();
    if (!/not added on top/i.test(v)) throw new Error('footer unchanged');
  });

  await t('a job with no work type is a named row, not a blank one, and the banner names it too', async () => {
    const cell = await pg.$$eval('[data-type-cell]', c => c.map(x => x.innerText));
    if (cell.some(x => !x.trim())) throw new Error('a blank WORK cell');
    if (!cell.includes('No work type set')) throw new Error('cells: ' + cell.join(', '));
    const v = await view();
    if (/\n\s*is your thinnest work/.test(v) || /^\s*is your thinnest/m.test(v)) throw new Error('banner starts blank');
    if (/thinnest work/.test(v) && !/no work type set are your thinnest work/i.test(v)) throw new Error('banner does not name it');
  });

  await t('sub work paid on a flat job reads "inside the flat price", and says it isn\'t a loss', async () => {
    const row = await pg.evaluate(i => { const r = document.querySelector(`.sub-report tr[data-job="${i}"]`); return r ? r.innerText : ''; }, flat);
    if (!/inside the flat price/i.test(row)) throw new Error('row: ' + row);
    if (!await pg.$('[data-sub-flatnote]')) throw new Error('no note under the table');
  });

  await t('Billed, by kind says a job can sit in more than one row', async () => {
    const v = await view();
    if (!/counted in each of those rows/i.test(v)) throw new Error('no note');
  });

  /* ---------- R8w, the two that are numbers ---------- */
  await t('open jobs show a dash for payment and total, not an empty cell', async () => {
    await pg.evaluate(() => { App.filters = { when:'upcoming', status:'', techId:'', type:'' }; go('jobs'); render(); });
    await pg.waitForTimeout(200);
    const blanks = await pg.$$eval('#view tr[data-job]', rs => rs.filter(r => [...r.cells].slice(-2).some(c => !c.innerText.trim())).length);
    if (blanks) throw new Error(blanks + ' rows with blank cells');
  });
  await t('the dashboard card says "in the last 7 days" and how many are complete in all', async () => {
    await pg.evaluate(() => { go('dashboard'); render(); }); await pg.waitForTimeout(200);
    const v = await view();
    if (!/Completed in the last 7 days/i.test(v)) throw new Error('old label');
    const all = await pg.evaluate(() => Store.data.jobs.filter(j => j.status === 'complete').length);
    if (!new RegExp(all + ' complete in all').test(v)) throw new Error('no all-time count of ' + all);
  });

  await b.close();
  if (errs.length){ console.log('\n' + errs.length + ' problem(s)'); errs.forEach(e => console.log('  - ' + e)); process.exit(1); }
  console.log('\nall good');
})();
