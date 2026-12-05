/* Waivers signed from a link, ahead of the job or with the estimate.

   R7-b, Dec 1: he asked whether the auger waiver could go out with the
   estimate, so a sewer customer signs both before he arrives. Waivers could
   only be signed on site, on his device. Signing there stays the usual way
   (his rule since Nov 5); this is the option.

   A waiver going out is frozen when he makes it, rides the same signing
   table and functions as an estimate (nothing to run in Supabase), is
   ticked and signed on her phone, and comes back as an ordinary signed
   waiver. Invented names throughout.                                      */
const REPO_DIR = process.env.APP_DIR || require('path').join(__dirname, '..');
const { chromium } = require(process.env.PW || 'playwright-core');
const APP='http://127.0.0.1:54321/index.html', URL_='http://127.0.0.1:54321', KEY='sb_publishable_test';
const errs=[];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args:['--no-sandbox'] });
  const t=async(n,fn)=>{try{await fn();console.log('  ok  '+n);}catch(e){console.log('  FAIL '+n+' :: '+e.message);errs.push(n+': '+e.message);}};
  await fetch(URL_+'/__reset');
  const pg = await b.newPage({ viewport:{width:1280,height:1100} });
  pg.on('pageerror',e=>errs.push('APP PAGEERROR: '+e.message));
  pg.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push('APP CONSOLE: '+m.text())});
  pg.on('dialog', d => { errs.push('BROWSER POP-UP: ' + d.message()); d.dismiss(); });
  await pg.goto(APP); await pg.waitForTimeout(400);
  await pg.evaluate(([u,k]) => { Cloud.cfg={url:u,key:k,email:'',deviceId:'T'}; Cloud.saveCfg();
    return Cloud.signIn('allen@example.com','correct-horse').then(()=>Cloud.syncNow()); }, [URL_,KEY]);
  await pg.waitForTimeout(900);

  const customer = async () => {
    const c = await b.newPage({ viewport:{width:390,height:844} });
    c.on('pageerror', e => errs.push('CUSTOMER PAGEERROR: ' + e.message));
    c.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errs.push('CUSTOMER CONSOLE: '+m.text())});
    return c;
  };
  const sign = async c => {
    const pad = await c.$('#pad'); await pad.scrollIntoViewIfNeeded(); await c.waitForTimeout(200);
    const box = await pad.boundingBox();
    await c.mouse.move(box.x+30, box.y+box.height*0.6); await c.mouse.down();
    for (let i=1;i<=16;i++) await c.mouse.move(box.x+30+i*14, box.y+box.height*(0.6-Math.sin(i/2.2)*0.25));
    await c.mouse.up(); await c.mouse.move(5,5); await c.waitForTimeout(200);
  };
  const root = c => c.evaluate(() => document.querySelector('#root').innerText.replace(/\s+/g,' '));
  const rows = () => fetch(URL_+'/__links').then(r => r.json());
  const counts = () => pg.evaluate(() => Store.data.signedWaivers.length);

  const ids = await pg.evaluate(() => {
    const c = { id: uid('cust'), name: 'Morgan Example', phone: '7805550142', email: 'morgan@example.com',
      address: '123 Example St NW', city: 'Edmonton', notes: '' };
    Store.data.customers.push(c);
    const j = JSON.parse(JSON.stringify(Store.data.jobs[0]));
    Object.assign(j, { id: uid('job'), no: Store.nextJobNo(), customerId: c.id, type: 'Drain Cleaning',
      status: 'scheduled', log: [], waiverAsks: [] });
    Store.data.jobs.push(j);
    // the camera waiver has no blanks; find one that does, for the fill-in test
    const plain = Store.activeTemplates().find(x => !x.body.some(p => p.includes('____')));
    const blank = Store.activeTemplates().find(x => x.body.some(p => p.includes('____')));
    Store.save();
    return { cid: c.id, jid: j.id, plain: plain.id, plainTitle: plain.title, blank: blank.id };
  });

  console.log('--- ahead of the job ---');
  let link, askId;
  await t('"Send one to sign ahead" makes a link to that one waiver, with her name in it', async () => {
    await pg.evaluate(i => openJob(i), ids.jid); await pg.waitForTimeout(300);
    await pg.click(`[data-wv-pick="job:${ids.jid}"]`); await pg.waitForTimeout(250);
    await pg.click(`[data-pick-template="${ids.plain}"]`); await pg.waitForTimeout(250);
    await pg.click('[data-waiver-ask]'); await pg.waitForTimeout(900);
    const note = await pg.inputValue('#wv-note');
    link = (note.match(/https?:\/\/\S+/) || [])[0];
    if (!link || !/#t=[0-9a-f]{32}/.test(link)) throw new Error('no link: ' + note);
    askId = await pg.evaluate(i => Store.job(i).waiverAsks[0].id, ids.jid);
    const r = (await rows()).find(x => x.estimate_id === 'wv:' + askId);
    if (!r || r.payload.kind !== 'waiver') throw new Error('no waiver row');
    if (!r.payload.body.join(' ').includes('Morgan Example') && !r.payload.customer.includes('Morgan')) throw new Error('not made out to her');
  });
  await t('making the link is not sending it — nothing says sent until he says it went', async () => {
    if (await pg.evaluate(id => Store.findWaiverAsk(id).ask.sentAt, askId)) throw new Error('marked sent already');
    await pg.click('[data-wv-sent="Copied"]'); await pg.waitForTimeout(250);
    await pg.click('[data-wv-went="yes"]'); await pg.waitForTimeout(400);
    if (!await pg.evaluate(id => Store.findWaiverAsk(id).ask.sentAt, askId)) throw new Error('not marked sent');
    const tx = await pg.$eval('#modal-root [data-waiver-asks]', e => e.innerText);
    if (!/waiting for a signature/.test(tx)) throw new Error(tx);
  });
  await t('what she reads was fixed when he made it — editing the template later changes nothing', async () => {
    const before = (await rows()).find(x => x.estimate_id === 'wv:' + askId).payload.body.join('|');
    await pg.evaluate(id => { const t = Store.waiverTemplate(id); t.body = ['CHANGED LATER']; Store.save(); }, ids.plain);
    const ask = await pg.evaluate(id => Store.findWaiverAsk(id).ask.body.join('|'), askId);
    if (ask !== before || /CHANGED LATER/.test(ask)) throw new Error('the frozen copy moved');
  });

  console.log('--- on her phone ---');
  let c;
  await t('she sees the waiver, and it will not sign until every line is ticked', async () => {
    c = await customer(); await c.goto(link); await c.waitForTimeout(900);
    const tx = await root(c);
    if (!tx.toLowerCase().includes(ids.plainTitle.toLowerCase()) || !/Please confirm each one/i.test(tx)) throw new Error(tx.slice(0, 300));
    await sign(c);
    await c.evaluate(() => document.querySelector('#go').click()); await c.waitForTimeout(500);
    if (!await c.isVisible('#ack-err')) throw new Error('let her sign with lines unticked');
    if ((await rows()).find(x => x.estimate_id === 'wv:' + askId).signed_at) throw new Error('recorded anyway');
  });
  await t('ticked, named and signed, it is accepted — once', async () => {
    await c.$$eval('.ack', bs => bs.forEach(x => x.checked = true));
    await c.fill('#nm', 'Morgan Example');
    await c.evaluate(() => document.querySelector('#go').click()); await c.waitForTimeout(900);
    if (!/Signed — thank you/.test(await root(c))) throw new Error(await root(c));
    await c.goto('about:blank'); await c.goto(link); await c.waitForTimeout(900);
    if (!/Already signed/.test(await root(c)) || await c.$('#pad')) throw new Error('offered again: ' + await root(c));
    await c.close();
  });
  await t('it comes back as a signed waiver on the job, from the text she read', async () => {
    await pg.evaluate(() => Cloud.pullSignLinks()); await pg.waitForTimeout(400);
    const n = await counts();
    const w = await pg.evaluate(i => Store.signedForJob(i)[0], ids.jid);
    if (!w || w.signerName !== 'Morgan Example') throw new Error(JSON.stringify(w));
    if (w.body.join(' ').includes('CHANGED LATER')) throw new Error('built from today\'s template, not what she signed');
    if (!/own device/.test(w.how || '')) throw new Error('does not say how it was signed');
    await pg.evaluate(() => Cloud.pullSignLinks()); await pg.waitForTimeout(300);
    // a second look at the same signed row must not make a second waiver
    if (await counts() !== n) throw new Error('landed again on the next look');
    if (await pg.evaluate(i => Store.signedForJob(i).length, ids.jid) !== 1) throw new Error('more than one on the job');
  });

  console.log('--- with the estimate ---');
  let eid, elink;
  await t('a waiver with blanks will not go until the blanks are filled', async () => {
    eid = await pg.evaluate(cid => {
      const e = { id: uid('est'), no: 7401, createdAt: Date.now(), status:'draft', type:'Drain Cleaning', service:'main line',
        description:'Main line backing up', validDays:30, customerId: cid,
        items:[{ desc:'Auger the main', kind:'flat', qty:1, price:350 }], flatPrice:null,
        materials:[], timeEntries:[], photos:[], log:[], visitDate:null, window:'Anytime', techId:null, scopeOf:null, chosen:null };
      Store.data.estimates.push(e); Store.save(); closeModal(); openEstimate(e.id); return e.id;
    }, ids.cid);
    await pg.waitForTimeout(300);
    await pg.click(`[data-wv-pick="estimate:${eid}"]`); await pg.waitForTimeout(250);
    await pg.click(`[data-pick-template="${ids.blank}"]`); await pg.waitForTimeout(250);
    await pg.click('[data-waiver-ask]'); await pg.waitForTimeout(250);
    if (!await pg.isVisible('#wv-fill-err')) throw new Error('let it go with blanks');
    if (await pg.evaluate(i => (Store.estimate(i).waiverAsks || []).length, eid)) throw new Error('added anyway');
    await pg.fill('#wv-fill', 'Roots at the property line, camera recommended');
    await pg.click('[data-waiver-ask]'); await pg.waitForTimeout(400);
    const tx = await pg.$eval(`[data-est-waivers="${eid}"]`, e => e.innerText);
    if (!/goes out with the estimate/.test(tx)) throw new Error(tx);
  });
  await t('an unsent one can be taken off, after a yes', async () => {
    await pg.click(`[data-wv-pick="estimate:${eid}"]`); await pg.waitForTimeout(250);
    await pg.click(`[data-pick-template="${ids.plain}"]`); await pg.waitForTimeout(250);
    await pg.click('[data-waiver-ask]'); await pg.waitForTimeout(400);
    if (await pg.evaluate(i => Store.estimate(i).waiverAsks.length, eid) !== 2) throw new Error('second not added');
    await pg.locator(`[data-wv-drop^="${eid}:"]`).last().click(); await pg.waitForTimeout(250);
    await pg.click('#ask-root [data-ask="yes"]'); await pg.waitForTimeout(400);
    if (await pg.evaluate(i => Store.estimate(i).waiverAsks.length, eid) !== 1) throw new Error('not taken off');
  });
  await t('the estimate\'s message says a waiver follows, and its link leads on to it', async () => {
    await pg.click(`[data-link-estimate="${eid}"]`); await pg.waitForTimeout(1300);
    const note = await pg.inputValue('#lk-note');
    if (!/short waiver to sign/.test(note)) throw new Error(note);
    elink = note.match(/https?:\/\/\S+/)[0];
    const est = (await rows()).filter(x => x.estimate_id === eid);
    if (!est.length || !(est[0].payload.waivers || []).length) throw new Error('estimate payload carries no waiver');
    if (await pg.$('[data-wv-drop]')) throw new Error('a waiver already in a live link can still be taken off');
    await pg.click('[data-copy-link][data-sent-id]'); await pg.waitForTimeout(300);
    await pg.click('[data-link-went="yes"]'); await pg.waitForTimeout(300);
  });
  await t('she approves the estimate, then signs the waiver on the same page', async () => {
    c = await customer(); await c.goto(elink); await c.waitForTimeout(900);
    await c.fill('#nm', 'Morgan Example'); await sign(c);
    await c.evaluate(() => document.querySelector('#go').click()); await c.waitForTimeout(1200);
    const tx = await root(c);
    if (!/Approved — thank you/.test(tx) || !/One more thing/.test(tx)) throw new Error(tx.slice(0, 300));
    await c.click('[data-wv]'); await c.waitForTimeout(1200);
    const w = await root(c);
    if (!/Roots at the property line/.test(w)) throw new Error('fill-ins missing: ' + w.slice(0, 300));
    await c.$$eval('.ack', bs => bs.forEach(x => x.checked = true));
    await c.fill('#nm', 'Morgan Example'); await sign(c);
    await c.evaluate(() => document.querySelector('#go').click()); await c.waitForTimeout(900);
    if (!/Signed — thank you/.test(await root(c))) throw new Error(await root(c));
    await c.goto('about:blank'); await c.goto(elink); await c.waitForTimeout(1000);
    if (/One more thing/.test(await root(c))) throw new Error('still asking for a signed waiver');
    await c.close();
  });
  await t('back in the app: approved, a job made, and the waiver is on that job', async () => {
    await pg.evaluate(() => { closeModal(); return Cloud.pullSignLinks(); }); await pg.waitForTimeout(500);
    const r = await pg.evaluate(i => { const e = Store.estimate(i); const w = Store.signedForEstimate(i)[0];
      return { st: e.status, job: e.jobId, wjob: w && w.jobId, fill: w && w.fillIns }; }, eid);
    if (r.st !== 'approved' || !r.job) throw new Error(JSON.stringify(r));
    if (r.wjob !== r.job) throw new Error('waiver not on the new job: ' + JSON.stringify(r));
    if (!/Roots/.test(r.fill || '')) throw new Error('fill-ins lost');
  });
  await t('an estimate with no waivers sends exactly what it always did', async () => {
    const other = await pg.evaluate(async cid => {
      const e = { id: uid('est'), no: 7402, createdAt: Date.now(), status:'draft', type:'Leak Repair', service:'',
        description:'Drip', validDays:30, customerId: cid, items:[{ desc:'Trap', kind:'labor', qty:1, price:145 }],
        flatPrice:null, materials:[], timeEntries:[], photos:[], log:[], visitDate:null, window:'Anytime', techId:null, scopeOf:null, chosen:null };
      Store.data.estimates.push(e); Store.save(); await Cloud.publishSignLinks(e); return e.id;
    }, ids.cid);
    const r = (await rows()).filter(x => x.estimate_id === other);
    if (!r.length) throw new Error('nothing published, so this proves nothing');
    if (r.some(x => 'waivers' in x.payload)) throw new Error('payload grew a waivers key');
  });

  await b.close();
  const hard = errs.filter(e=>/CONSOLE|PAGEERROR|POP-UP/.test(e));
  console.log('\n=== js errors: '+hard.length+' | failures: '+(errs.length-hard.length)+' ===');
  errs.forEach(e=>console.log('  '+e));
  process.exit(errs.length?1:0);
})();
