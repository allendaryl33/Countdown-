/* A job billed on another job's invoice says where its money went.

   R7-c, Dec 3 (invented names and amounts below): a $500 drain repipe went
   on the bathroom package's invoice, and that invoice was paid in full. The
   Invoices page was right. But the repipe's own Payment section read only
   its own record — which nothing ever fills in, because the payment goes
   down on the job that raised the invoice — so it said Not invoiced, $0
   received, $500 owing. Opening it looked like money still out.

   Now it reads the invoice it went on. Nothing is written to either job:
   both records are compared before and after.                           */
const REPO_DIR = process.env.APP_DIR || require('path').join(__dirname, '..');
const { chromium } = require(process.env.PW || 'playwright-core');
const APP=`file://${REPO_DIR}/index.html`, errs=[];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args:['--no-sandbox'] });
  const t=async(n,fn)=>{try{await fn();console.log('  ok  '+n);}catch(e){console.log('  FAIL '+n+' :: '+e.message);errs.push(n+': '+e.message);}};
  const pg = await b.newPage({ viewport:{width:1280,height:1000} });
  pg.on('console',m=>{if(m.type()==='error')errs.push('CONSOLE: '+m.text())});
  pg.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
  await pg.goto(APP); await pg.waitForTimeout(500);
  await pg.evaluate(()=>localStorage.clear()); await pg.reload(); await pg.waitForTimeout(400);

  const ids = await pg.evaluate(() => {
    Object.assign(Store.data.settings, { gst:'', gstRate:0 });
    const base = Store.data.jobs[0];
    const mk = over => { const j = Object.assign(JSON.parse(JSON.stringify(base)), { id: uid('job'), no: Store.nextJobNo(),
      status:'complete', scheduledDate: todayStr(), laborHours:0, laborRate:100, flatPrice:null, billWith:null,
      timeEntries:[], materials:[], parts:[], payment: blankPayment(), invoiceNo: null, log: [] }, over);
      Store.data.jobs.push(j); return j; };
    const pkg = mk({ description:'Bathroom package', flatPrice: 3530 });
    const rep = mk({ description:'Drain repipe', flatPrice: 500, customerId: pkg.customerId });
    Store.billTogether(rep, pkg);
    Store.save(); return { pkg: pkg.id, rep: rep.id };
  });
  const snap = () => pg.evaluate(i => JSON.stringify([Store.job(i.pkg), Store.job(i.rep)]), ids);
  const payText = () => pg.evaluate(i => { const c = document.querySelector('#modal-root [data-billed-via]');
    return c ? (c.innerText + ' ' + c.nextElementSibling.innerText).replace(/\s+/g,' ') : ''; }, ids);
  const open = id => pg.evaluate(id => { closeModal(); openJob(id); }, id).then(() => pg.waitForTimeout(300));

  await t('before the invoice goes out, it says it goes on the package\'s invoice — not "Not invoiced"', async () => {
    await open(ids.rep);
    const tx = await payText();
    if (!/Bills with PO/.test(tx) || !/hasn't gone out yet/.test(tx)) throw new Error(tx);
    if (/Not invoiced/.test(tx)) throw new Error(tx);
  });

  let before;
  await t('invoiced and part paid: it shows what is owing on that invoice, and no share is guessed', async () => {
    await pg.evaluate(i => { const p = Store.job(i.pkg); p.invoiceNo = 1003;
      Store.setPayment(p, { status:'invoiced' }); Store.setPayment(p, { amountPaid: 2000, method:'Interac e-Transfer' }); Store.save(); }, ids);
    before = await snap();
    await open(ids.rep);
    const tx = await payText();
    if (!/Part paid · on PO/.test(tx) || !/INV-1003/.test(tx) || !/\$2,030\.00 still owing on that invoice/.test(tx)) throw new Error(tx);
    if (!/Balance on that invoice/.test(tx)) throw new Error('claimed a balance of its own: ' + tx);
    if (/\$500\.00 owing|Balance \$500/.test(tx)) throw new Error(tx);
  });
  await t('paid in full: Billed with the PO and invoice, paid on the day, balance $0.00', async () => {
    await pg.evaluate(i => { Store.setPayment(Store.job(i.pkg), { status:'paid', amountPaid: 4030 }); Store.save(); }, ids);
    before = await snap();
    await open(ids.rep);
    const tx = await payText();
    const day = await pg.evaluate(i => fmtDate(ymd(new Date(Store.job(i.pkg).payment.paidAt))), ids);
    if (!new RegExp('Billed with PO [\\w-]+, INV-1003 — paid ' + day).test(tx)) throw new Error(tx);
    if (!/Balance \$0\.00/.test(tx) || !/Paid · on PO/.test(tx)) throw new Error(tx);
    const head = await pg.$eval('#modal-root .modal', e => e.innerText.slice(0, 300));
    if (/Not invoiced/.test(head)) throw new Error('header still says Not invoiced: ' + head);
  });
  await t('the PO link opens the job the invoice belongs to', async () => {
    await pg.click('#modal-root [data-billed-via] .linkish, #modal-root [data-billed-via] + p .linkish'); await pg.waitForTimeout(300);
    const tx = await pg.$eval('#modal-root .modal', e => e.innerText);
    if (!/Bathroom package/.test(tx)) throw new Error('opened something else');
  });
  await t('looking changed nothing on either job', async () => {
    if (await snap() !== before) throw new Error('a record was written');
  });
  await t('its card on Today shows no money owing and no Take payment', async () => {
    const h = await pg.evaluate(i => stopCard(Store.job(i.rep)), ids);
    if (/owing/.test(h) || /Take payment/.test(h)) throw new Error('still asks for the $500');
  });
  await t('billed on its own again, it goes back to its own record', async () => {
    await pg.evaluate(i => { Store.billSeparately(Store.job(i.rep)); }, ids);
    await open(ids.rep);
    if (await pg.$('#modal-root [data-billed-via]')) throw new Error('still pointing at the other invoice');
    const badge = await pg.evaluate(i => payBadge(Store.job(i.rep)), ids);
    if (!/Not invoiced/.test(badge)) throw new Error(badge);
  });

  await b.close();
  const hard = errs.filter(e=>/CONSOLE|PAGEERROR/.test(e));
  console.log('\n=== js errors: '+hard.length+' | failures: '+(errs.length-hard.length)+' ===');
  errs.forEach(e=>console.log('  '+e));
  process.exit(errs.length?1:0);
})();
