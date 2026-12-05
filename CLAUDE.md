# Working in this repo

This is the field-service dispatch app for **Poseidon Plumbing & Gasfitting
Ltd.**, Edmonton. It is used every day, by one person, to run a real business
with real customers and real money. It is not a demo.

Daryl is a working plumber, not a programmer. He reads what you write and acts
on it. Being wrong costs him time and sometimes money, and a mistake can reach
a customer — a bad work type once went out in a text to a woman about a job she
hadn't booked.

Read this whole file before your first change.

---

## The one rule the rest serve

**Never state something as true that you have not checked.**

Almost every bad hour on this project came from a confident claim that turned
out to be false: a default that asserted a specific wrong answer, a "deployed"
that wasn't, a green test run that had already been invalidated, a contractor's
"done" that wasn't done. When you don't know, say so. When you can check, check.

---

## Before you ship anything

1. **Run the whole suite, serially.** `./tests/run.sh`
2. **Do not edit source while it runs.** It reads files off disk; a change
   mid-run makes the result meaningless, green included. This has been done
   twice and both runs had to be thrown away.
3. **A merge is not a deploy.** After merging, fetch the live page and grep for
   the thing you just added before telling him it's live.
4. **A failing test is information.** Decide whether the test or the code is
   wrong — both happen. Updating a stale expectation is right; weakening an
   assertion to get green is not.
5. **Never report a green run you can't vouch for.** If anything disturbed it,
   throw it out, rerun, and say that you did.

---

## What it is

One file: `index.html`, about 12,500 lines. **No framework, no build step, no
dependencies, no bundler.** That is deliberate and it is why it has never once
broken because a package changed. Keep it that way.

- **State** lives in `Store.data`, persisted to `localStorage` under
  `pcp.dispatch.v1`, and synced to Supabase as **one JSON row** in `shops`.
- **`Store.backfill()`** migrates older saved shops. Anything added to the data
  shape goes there too, and must never overwrite what he has edited.
- **Concurrency** is a `rev` guard: a device says which revision it is
  replacing, so two devices colliding asks a question instead of losing work.
- **`renderQuiet()` / `viewHasLiveInput()`** stop a view being rebuilt while
  he's typing in it. Note `viewHasLiveInput` only checks inside `#view` —
  **modals in `#modal-root` are not covered**, so a modal that rebuilds itself
  must read its own fields back first.

### The other pages

- `sign.html` — the customer signs an estimate. Served from **his own domain**
  (`poseidonplumbing.ca/sign`), not here. It is a Cloudflare Workers static-assets
  site built from `allendaryl33/poseidon-website`, whose `build.sh` curls this
  repo's `sign.html` and `invoice.html` from `main` on every build. So a change
  here reaches customers only when that site is rebuilt — pushing to this repo
  alone does not deploy it. Before that was set up, both pages sat untracked in
  the site's `dist/` and a rebuild could have dropped them.
- `invoice.html` — the customer views an invoice and can save a PDF.
- Both get everything from the URL **hash** (`#…`), which browsers never send
  to a server, so tokens and keys stay out of access logs and referrers.

### Supabase

- `shops` (the whole shop as one row), `shop_backups`, `estimate_links`,
  `invoice_links`, `inquiries`, `push_subs`.
- **`anon` has no table rights.** The only anon-reachable surface is a handful
  of `security definer` RPCs with narrow signatures.
- **Grants are not automatic in this project.** New tables need explicit grants,
  and the role matters: the signed-in app is `authenticated`, not `anon`. Both
  the push functions and the `shops` read failed in production for exactly this.
- The `.sql` files in the root are run by hand in the Supabase SQL editor, in
  order. `supabase-estimate-options.sql` goes after `supabase-signing.sql` (it
  replaces `sign_estimate`, same signature, so the existing grants carry);
  `supabase-reminders-cron.sql` goes **last**, after its Edge Function exists.
- **Nothing in a session can verify that a `.sql` file was actually run** —
  `anon` has no table rights and the RPCs answer identically either way. Both of
  the recent ones were confirmed by someone pasting a query back, not by the
  session: the options guard with
  `select pg_get_functiondef('public.sign_estimate(text,text,text,text)'::regprocedure)
  ilike '%already been approved%'`, and the cron header with
  `select jobname, command like '%x-reminder-secret%' from cron.job`. Ask for
  the output; do not take "it's done" and do not claim it yourself.

### Hosting

- **GitHub Pages, from `main`.** The repo is public *because Pages will not
  serve a private repo on a free plan.* Nothing sensitive is in here, and that
  is the actual safeguard — not the visibility flag.
- **Never change repository visibility or Pages settings.** Someone did; the
  whole live app 404'd until it was put back.
- `sw.js` is a service worker that is **network-first on purpose**. The
  installed app opens `start_url: "./"` with no cache-buster, so cache-first
  would silently serve last week's build. Supabase traffic bypasses the cache
  entirely — an offline copy of the shop would show yesterday's jobs as today's.

---

## What is actually in there

A map, not a tour. 12,500 lines is too many to read, and the risk is not that
you break a rule — the rules are below — but that you rebuild something that
already exists, or miss the thing your change is about to collide with. Grep
the names.

**Estimates can hold options.** One estimate, two or three ways to do the same
job, each with its own lines and price; she picks one. An option *is* an
estimate in shape, so `estAsOption(e, opt)` hands one to the pricing, the
payload builder, the printed sheet and the signing page and none of them can
tell the difference — there is deliberately no second copy of that logic.
`LINE_KINDS` / `estOptions` / `estLiveOptions` / `estBucket` (which bucket the
line editor writes to) / `chooseOption` / `estimateRange`. `estimateTotal` on an
undecided multi-option estimate returns the **lowest**; screens show the spread
via `estimateMoney`, never one of two prices as the answer. Nothing picks an
option for the customer — not the signing sheet, not the approved-by-phone
button. `tests/estopts.js`, `tests/signopts.js`.

**Publishing an estimate makes one signing row per option.** `publishSignLinks`
mints a token each and puts the whole set (label, price, token) in every row's
payload, so one link can show her both without the database knowing what an
option is. `sign.html` renders the chooser from `payload.options`.
`supabase-estimate-options.sql` makes "approving one closes the others" true in
the database rather than only on the page. Which token was which option is
matched locally, off `opt.tokens`.

**A quote visit is an appointment.** An estimate can be booked for a look
before it can be priced: `visitDate` / `estVisitsOn` / `setVisit` / `estCard`,
and it sits in a tray above the schedule until it is dragged onto a day.
`msgView` / `msgSubject` present a job and an estimate in the one shape the
message templates read, so "I'm on my way" works for both without a second set
of templates. `tests/estvisit.js`, `tests/estmsg.js`.

**Several jobs can go on one invoice.** `billWith` points a job at the one
being billed; `billedTotal` / `invoiceLines` / `taxOn` aggregate, while
`jobTotal` stays **per job** because Time & Money's revenue reads it and rolling
children in would double-count. `canBillTogether` refuses in plain English
rather than quietly. `couldJoin` offers her other finished work at the moment he
is looking at the invoice. A change of scope quoted against a job lands on that
job's invoice (`scopeOf`). `tests/billwith.js`, `tests/scopejob.js`,
`tests/invpick.js`.

**A second visit keeps the job number.** #1005 then #1005B, not a new number:
`anotherVisit` / `nextVisitLetter`, and the letter comes from a `visitSeq`
counter on the parent, never recomputed from whoever is left — deleting C must
not hand C back out to a different day. `tests/revisit.js`.

**The clock and the bill are two different numbers, and nothing copies one into
the other.** He worked twelve hours on Deanna's job and it billed zero, which
also dropped it out of `invToSend` entirely. The job now says so in words and
offers one tap (`clockOkAt` records that he said they are meant to differ), and
`clockedNotBilled` names such jobs on the money screen. It never writes his
hours for him. `tests/clockbill.js`.

**A waiver can be signed from a link** (R7-b, Dec 5) — ahead of a job, or
attached to an estimate so her signing page leads on to it after she
approves. Signing on site stays his default (Nov 5); this is the option.
It rides on `estimate_links` with `estimate_id = "wv:" + ask.id` and
`payload.kind = "waiver"`, through the same three RPCs, so **no SQL was
needed** and `sign_estimate`'s one-signature rule covers it. `askWaiver`
freezes the merged text and fill-ins at creation (`rec.waiverAsks`);
`landWaiverAsk` turns a signed row into an ordinary signed waiver from that
frozen copy, once; `convertEstimate` moves one signed with the estimate onto
the job. `sign.html` routes on `payload.kind` (`renderWaiver`). An unsent one
can be taken off; one in a live link can't. `tests/waiverlink.js`.

**It tells him when it is out of date.** An installed app kept in the
background never reloads, so `sw.js` being network-first only helps when it
is opened fresh — on Dec 5 his phone was still on the build before waiver
links and he sent "on my way" without one. `Update` fetches the page every
time it comes to the front (and every 30 minutes), compares the inline
script and style text to what is running, and shows "A new version of the
app is ready" with an Update button. It reloads only on his tap, asks first
if a window is open, and says nothing when it can't reach the server.
`tests/update.js`.

**His own Google Calendar shows on the board.** The `Cal` module reads it
through the `personal-calendar` Edge Function; `Cal.knows(d)` gates everything,
so a day that has not been read is never drawn as free, and `personalStrip`
has an error state that says so out loud rather than showing an empty day.
`tests/calendar.js`.

---

## Things learned the hard way. Do not undo these.

**Never let a fallback state a confident wrong answer.** `leadJobType` used to
fall back to `JOB_TYPES[0]`, which was "Drain Cleaning" — so an unmatched
inquiry became a drain job with total confidence, and a customer got a text
about drain cleaning for her shower rebuild. Unknown reads as **"Other"**.
"Other" never reaches a customer as the word "other"; their own wording stands
in. `workPhrase()` / `workLabel()` exist for this.

**Honest failure beats quiet wrongness.** Always. An error he can see beats a
plausible lie.

**Don't record something you only hope happened.** Handing a text to the phone
was logged as "sent", so backing out of Messages still marked the job done. iOS
never reports whether send was pressed — so the app **asks** ("Did it go?")
instead of assuming. `beginSend` / `finishSend` / `resumePendingSend`.

**Never silently rewrite his records.** Renaming a work type carries its jobs
and estimates because he asked and it says how many moved. Deleting one carries
nothing. Dropdowns always include the record's own current value so a stale
value can't be silently replaced on the next save.

That last rule is why line tags are **retired, never renamed**. `LINE_KINDS` is
what a new line may be tagged (`labor`, `part`, `sub`); `RETIRED_KINDS` holds
tags that still exist on records but are offered nowhere new (`flat`, shown as
"Fixed price"). `kindOptions(cur)` always includes `cur`, including a tag this
version has never heard of. Renaming `flat`'s label to "Sub" — which is the
obvious reading of "change Flat rate to Sub" — would have marked ten of his own
fixed-price jobs (sewer camera, backflow test, boiler service, haul-away) as
subcontracted, in the records the tag exists for. `tests/linetags.js` fails six
ways if anyone tries it again, and names all ten.

**Anything already sent is frozen.** Signing and invoice payloads are captured
at publish time. A later edit must never change what somebody already agreed
to. Re-sending creates a *second* live link, it does not replace the first.

**Confirm before anything irreversible**, and look at what you're about to
overwrite first.

---

## Tests

`tests/` — 64 suites, plus `mock-supabase.js` and screenshot tools.

    npm install --no-save playwright-core
    ./tests/run.sh

They drive a **real browser against the real page through the DOM**, the way he
would. They don't test internals. Names are sentences about what he gets
("backing out records nothing at all"), not function names.

- **Serial, always.** They share one mock backend and each resets it; two at
  once wipe each other and invent failures.
- **Assert against a snapshot, not a constant.** "The log is empty" breaks as
  soon as an earlier test legitimately writes to it.
- **Some paths can't be driven headlessly.** Following an `sms:` link makes
  headless Chromium stop delivering clicks to the page entirely — verified with
  a capture-phase spy. Where you hit that, test the halves separately and
  **write a comment saying why**.
- A console error or page error is a failure even if every assertion passed.

---

## Git

- Branch, never commit to `main` directly.
- **PRs are squash-merged**, so after a merge your branch's history diverges
  from `main` even though the content matches. The next change starts by
  rebuilding the branch on `origin/main`, or the following PR shows a phantom
  conflict.
- Commit messages say **why**. The diff already says what. There are 130+ of
  them and they are the record of this project's reasoning.
- Push only when the suite is green.

---

## Talking to him

- **Pushing is not shipping, and he reads "pushed" as "done".** The harness
  rule is to open no pull request unless asked, which is right — but stopping
  there and saying "pushed" has already cost him an evening: good work sat on
  a branch, he looked at the app, saw nothing, and assumed the session had
  failed or lacked access. So whenever work stops short of the live app, say
  so in those words and say what is left: *"this is on branch X, nothing is
  live — say the word and I'll open the PR and merge it."* Then after merging,
  fetch the live page and grep for it, because GitHub Pages can take five
  minutes and a merge is not a deploy. The same goes for a change to
  `sign.html` or `invoice.html`, which needs a `poseidon-website` rebuild on
  top of that.
- **Lead with what's wrong.** Then what works.
- **Give him clickable links and pasteable code.** He does not browse file
  trees or open files from a repo. If a step needs a file's contents, put the
  contents in the message. He has asked for this explicitly; getting it wrong
  wastes his time.
- **Say "I don't know" plainly**, and say what you did *not* do, every time.
- **Own a mistake in one sentence** and move on.
- **He pushes back when something smells wrong, and he is usually right.** He
  caught a message claiming "sent" when he'd backed out, a work type that
  didn't match what the customer picked, and an instruction that cost him a
  day's data. Check before defending.
- **Victor** is a contractor/agent who handles the website, DNS and Supabase
  deploys. He works fast and is useful, but he has got it wrong more than once
  — a stale API key, a repo visibility change that took the app down. **Verify
  his work rather than relaying it**, and he operates with Daryl's full GitHub
  rights, so permissions won't contain him.

---

## Working alongside his other sessions

He runs more than one session on this repo, and they do not see each other.
Two things follow:

- **A session's repositories are chosen when it starts.** A new chat without
  `allendaryl33/Countdown-` attached has no code and no copy of this file, so
  it will know none of this. If he says a session "doesn't have access", that
  is almost always it — not a permissions problem.
- **Verify another session's work rather than relaying it**, the same as
  Victor's. Branch and commit exist? Diff does what it claims? Suite green on
  that commit, run here? All four were true of
  `claude/great-faraday-sx80a5`, and checking took minutes.

## Settled since, so don't re-raise it

- The reminder function's open endpoint is closed. `nightly-reminder` now
  checks an `x-reminder-secret` header against the `REMINDER_SECRET` function
  secret and returns 401 otherwise, skipping the check only when the secret is
  unset. Its source is tracked at
  `poseidon-website/supabase/functions/nightly-reminder/index.ts`.
  `supabase-reminders-cron.sql` sends that header — with a **placeholder**, as
  it does for the service key, because this repo is public.

## Parked, waiting on him (he asked these be set aside, not dropped)

- **What the ten retired `flat` price-book items should become.** They sit
  under "Fixed price" and nothing moves them. Asked again Nov 26, he said
  leave them alone for now. Don't raise it until he does.

## What a line tag actually drives

**Not invoicing.** Totals are `qty × price` whatever the tag. It drives the
`hr` suffix on the printed estimate, the Price Book headings, the optgroups in
"Add from price book", and the split by kind. `convertEstimate` carries `kind`
onto the job's `parts` (since Nov 9); each job shows "Lines by kind", and Time
& Money has **"Billed, by kind"** across finished jobs (`Store.jobKindSplit`,
which adds up to `jobTotal` exactly: billed hours are Labor, a flat job's price
is its own bucket, untagged is "Not tagged"). Sub there is what he *charged*.
What he *paid* a sub is a Materials line ticked Sub (`m.sub`, `Store.subPaid`)
— the same list the bookkeeper's receipts export reads, which gains a "Paid
to sub" column; no separate box, so there is one source. Margin is shown only
where a job has both a Sub line billed and a line ticked paid; otherwise it
says which half is missing. `tests/subreport.js`.
Neither the signing payload nor a frozen approval carries a tag, which is why
re-tagging can never change an estimate already out for signature.

## Open, as of the last session

- **The waiver templates have never been reviewed by a lawyer or an insurer**,
  and they are attached to live jobs. Flagged repeatedly. Still open.
- Stripe: bank account → Stripe account → webhook. The one-tap receipt prompt
  is designed but parked until that lands.
- **`stripe-paid`'s source is now in git**, at
  `poseidon-website/supabase/functions/stripe-paid/index.ts` (website commit
  d70fa14), with `verifyStripeSignature()` checked before anything else.
  Whether the deployed function matches that file, and whether the Stripe
  webhook endpoint and `STRIPE_WEBHOOK_SECRET` are set, has not been checked
  by any session. Ask for proof before real cards.
