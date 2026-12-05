/* Round 8, group 4: words and layout. Small, but each one either said
   something untrue ("she" about a man; "due in 0 days" printing no due date),
   spoke developer ("BAKED_URL"), or put a destructive button where a thumb
   goes to close.

   Invented people throughout. */
const REPO_DIR = process.env.APP_DIR || require('path').join(__dirname, '..');
const { chromium } = require(process.env.PW || 'playwright-core');
const APP = `file://${REPO_DIR}/index.html`, errs = [];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args:['--no-sandbox'] });
  const t = async (n, fn) => { try { await fn(); console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ' :: ' + e.message); errs.push(n + ': ' + e.message); } };
  const pg = await b.newPage({ viewport:{ width:390, height:844 } });
  pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  pg.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  await pg.goto(APP); await pg.waitForTimeout(500);
  await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForTimeout(400);
  const text = s => pg.evaluate(q => (document.querySelector(q) || {}).innerText || '', s);

  /* R8k */
  await t('an estimate with options says the customer picks one, not "she"', async () => {
    const p = await pg.evaluate(() => {
      const e = Store.data.estimates[0];
      e.options = [{ id: uid('opt'), label:'A', lines:[{ desc:'x', qty:1, price:100 }] }, { id: uid('opt'), label:'B', lines:[{ desc:'y', qty:1, price:200 }] }];
      Store.save(); openEstimate(e.id); return document.getElementById('modal-root').innerText;
    });
    await pg.evaluate(() => closeModal());
    if (/\bshe\b|\bher\b/i.test(p)) throw new Error('still gendered: ' + (p.match(/.{30}\b(she|her)\b.{30}/i) || [''])[0]);
  });

  /* R8j */
  await t('Delete estimate is no longer in the footer beside Close', async () => {
    await pg.evaluate(() => openEstimate(Store.data.estimates[0].id)); await pg.waitForTimeout(300);
    const r = await pg.evaluate(() => ({
      inFoot: !!document.querySelector('#modal-root .modal-foot [data-del-estimate]'),
      zone: !!document.querySelector('#modal-root [data-del-est-zone] [data-del-estimate]') }));
    if (r.inFoot) throw new Error('still in the footer');
    if (!r.zone) throw new Error('gone altogether');
  });
  await t('and it still asks before deleting', async () => {
    const n = await pg.evaluate(() => Store.data.estimates.length);
    await pg.click('[data-del-est-zone] [data-del-estimate]'); await pg.waitForTimeout(250);
    const q = await text('#ask-root');
    if (!/cannot be undone/i.test(q)) throw new Error('no question: ' + q);
    await pg.click('[data-ask="no"]'); await pg.waitForTimeout(200);
    if (await pg.evaluate(() => Store.data.estimates.length) !== n) throw new Error('it deleted');
    await pg.evaluate(() => closeModal());
  });

  /* R8t, R8u, R8v */
  await t('payment terms of 0 days says plainly that no due date will print', async () => {
    await pg.evaluate(() => { const s = Store.data.settings; s.invoiceTermsMode = 'days'; s.invoiceTerms = 0; Store.save(); go('data'); render(); });
    await pg.waitForTimeout(250);
    const h = await text('[data-terms-zero]');
    if (!/no due date/i.test(h)) throw new Error('hint: ' + h);
    await pg.evaluate(() => { Store.data.settings.invoiceTerms = 15; Store.save(); render(); });
    if (await pg.$('[data-terms-zero]')) throw new Error('still warning at 15 days');
  });
  await t('the short-links setting is in plain words', async () => {
    const h = await text('[data-short-hint]');
    if (!h) throw new Error('no hint');
    if (/BAKED_|<code>/.test(h)) throw new Error('still jargon: ' + h);
  });
  await t('Reset to sample data is folded away, and still asks before wiping', async () => {
    const vis = await pg.isVisible('[data-action="reset"]');
    if (vis) throw new Error('the button is out in the open');
    await pg.click('[data-reset-wrap] summary'); await pg.waitForTimeout(150);
    if (!await pg.isVisible('[data-action="reset"]')) throw new Error('opening it does not show the button');
    const jobs = await pg.evaluate(() => Store.data.jobs.length);
    await pg.click('[data-action="reset"]'); await pg.waitForTimeout(250);
    if (!/Wipe all data/i.test(await text('#ask-root'))) throw new Error('no question');
    await pg.click('[data-ask="no"]'); await pg.waitForTimeout(200);
    if (await pg.evaluate(() => Store.data.jobs.length) !== jobs) throw new Error('it wiped');
  });

  /* R8w */
  await t('receipt photos carry their date and how many lines point at them', async () => {
    const cap = await pg.evaluate(() => {
      const j = Store.data.jobs[0];
      j.photos = [{ id:'ph_a', tag:'receipt', receiptDate:'2026-11-26', takenAt: 1, up:true }, { id:'ph_b', tag:'receipt', receiptDate:'2026-11-27', takenAt: 2, up:true }];
      j.materials = [{ id: uid('mat'), text:'Pipe', qty:1, cost:5, got:true, receiptPhoto:'ph_a', addedAt:1 }];
      return [photoCaption(j, j.photos[0]), photoCaption(j, j.photos[1]), photoCaption(j, { tag:'before' })];
    });
    if (cap[0] === cap[1]) throw new Error('both read the same: ' + cap[0]);
    if (!/1 line/.test(cap[0])) throw new Error(cap[0]);
    if (cap[2] !== 'before') throw new Error('other labels changed: ' + cap[2]);
  });
  await t('a run of photo entries in Activity folds into one line, and the log itself is untouched', async () => {
    const r = await pg.evaluate(() => {
      const j = Store.data.jobs[0]; const before = (j.log || []).length;
      Store.addLog(j, 'Payment recorded');
      for (let i = 0; i < 6; i++) Store.addLog(j, 'Photo added');
      Store.addLog(j, 'Photo labelled "receipt"'); Store.addLog(j, 'Photo deleted');
      Store.addLog(j, 'Status → Complete');
      openJob(j.id);
      const tl = [...document.querySelectorAll('#modal-root .timeline > li')].map(li => li.innerText);
      return { tl, len: j.log.length - before };
    });
    await pg.evaluate(() => closeModal());
    if (r.len !== 10) throw new Error('log length changed: ' + r.len);
    const folded = r.tl.filter(x => /^Photos: 6 added, 1 deleted, 1 relabelled/.test(x));
    if (folded.length !== 1) throw new Error('not folded: ' + r.tl.slice(0, 5).join(' | '));
    if (!r.tl.some(x => /Payment recorded/.test(x)) || !r.tl.some(x => /Status → Complete/.test(x))) throw new Error('real events lost');
  });

  await b.close();
  if (errs.length){ console.log('\n' + errs.length + ' problem(s)'); errs.forEach(e => console.log('  - ' + e)); process.exit(1); }
  console.log('\nall good');
})();
