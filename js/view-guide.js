'use strict';
/* =====================================================================
   view-guide.js: the Guide tab: how to use the app, in the order
   you'd actually use it. Plain static text; each topic folds open.
   ===================================================================== */

function viewGuide() {
  const topics = GUIDE_TOPICS.map((t, i) => `
    <details data-keep="guide-${i}" class="guide-topic" ${i === 0 ? 'open' : ''}>
      <summary>${t.title}</summary>
      <div class="guide-body">${t.body}</div>
    </details>`).join('');
  return `<div class="card guide">
    <h2>How to use Meet Day Handler</h2>
    <p class="hint" style="margin-top:-4px">Tap a topic to open it. Everything saves automatically as you type.</p>
    ${topics}
  </div>`;
}

const GUIDE_TOPICS = [
  {
    title: '1. The short version',
    body: `
      <ol>
        <li><b>Meet &amp; Flights:</b> set the meet date, your session's start time, and how many lifters are in each flight.</li>
        <li><b>Lifters:</b> add each lifter: details, attempts, and warm-ups.</li>
        <li><b>After weigh-ins:</b> fill in openers, lifting order and rack heights.</li>
        <li><b>Meet day:</b> keep the <b>Now</b> tab open, use <b>Live tracking</b> on the Timeline so warm-up times follow the real pace, and tap ✓ / ✗ after each attempt.</li>
        <li><b>Before you leave home:</b> save a backup and a PDF (Save / Load).</li>
      </ol>
      <p>Two habits that help: put a <b>*</b> in anything you still need to find out, and tap <b>Mark as checked</b> on sections you've confirmed.</p>`,
  },
  {
    title: '2. Setting up the meet (Meet & Flights tab)',
    body: `
      <ul>
        <li><b>Meet date:</b> turns on the live clock and countdowns on the day.</li>
        <li><b>Units:</b> kg for USAPL. Every weight also shows the lb amount in small grey text.</li>
        <li><b>Avg seconds per attempt:</b> the planned pace (60 s is typical). Live tracking replaces it with the real pace on the day.</li>
        <li><b>Time per warm-up set:</b> how long one warm-up set takes (loading, walk-out, reps). 1 minute by default.</li>
        <li><b>Flag overlaps closer than:</b> warns when two of your lifters need you within that many minutes of each other.</li>
        <li><b>Competition collars on warm-ups:</b> tick this if the warm-up room uses collars. It changes the plate maths. Attempts on the platform always include collars.</li>
        <li><b>Sessions:</b> set the scheduled squat start, and list the flights <i>in lifting order</i> with how many lifters are in each.
          <b>Getting the flight sizes right matters most</b>: every time estimate depends on them.</li>
        <li><b>Gap between flights / Break between lifts:</b> usually a few minutes and about 20 minutes.</li>
        <li><b>USAPL qualifying totals</b> download automatically from USAPL's published sheet. Open "Show the totals as read from the sheet" to spot-check them.</li>
      </ul>`,
  },
  {
    title: '3. Adding lifters (Lifters tab)',
    body: `
      <ul>
        <li><b>+ Add lifter</b>, or paste several at once from a spreadsheet under <b>Save / Load → Paste lifters</b>.</li>
        <li><b>Sex, weight class, division, equipment and "On team scoring roster"</b> pick the right Collegiate Nats and Raw Nats qualifying totals.
          To use a different number, type it in the <b>Override</b> box.</li>
        <li><b>Session and flight:</b> which flight they lift in. This sets all their times.</li>
        <li><b>Attempts:</b> type a single weight (<code>210</code>) or a range (<code>230-235</code>, or <code>230 235</code>).
          Each attempt shows its estimated time and the lb amount.</li>
        <li><b>Totals &amp; qualifying</b> shows whether openers, 2nds and 3rds reach each qualifying total, and the deadlift needed after the 2nd/3rd squat and bench.</li>
      </ul>`,
  },
  {
    title: '4. Warm-ups and stretching',
    body: `
      <ul>
        <li>Each set is a <b>% of the base</b> (usually that lift's opener), or a <b>fixed weight</b> (or the word <code>bar</code>) in the "or fixed" box.</li>
        <li><b>Rest after</b> is the real rest between sets: from <i>finishing</i> one set to starting the next.
          On the <b>last set</b> it's from finishing the final warm-up to the opener.</li>
        <li>Each set itself is allowed <b>Time per warm-up set</b> (1 min by default; Meet tab) for loading, walking out and lifting. The times shown are when each set <i>starts</i>.</li>
        <li>Times count <b>backwards from the opener</b>, so when the opener time moves, every warm-up moves with it.</li>
        <li>If the opener is a range, choose whether warm-ups use its low end, middle or high end.</li>
        <li><b>Stretching before set 1:</b> minutes of stretching/mobility before the first warm-up (set 0 for none), plus notes on what to do.
          It shows on the Timeline as "start stretching".</li>
        <li><b>Plates / side</b> are worked out for you, rounded to the loading increment set on the Meet tab.</li>
        <li><b>Copy to other lifts</b> copies this lift's sets to the lifter's other two lifts (each uses its own opener).
          <b>Apply to all lifters</b> copies them to everyone. Both ask before changing anything.</li>
      </ul>`,
  },
  {
    title: '5. Keeping track: * and "Mark as checked"',
    body: `
      <ul>
        <li>Put a <b>*</b> in any box you still need to fill in: <code>*</code>, <code>200*</code>, <code>12*</code>.
          It stays highlighted until you remove the *, and the lifter list shows "✱ 2 to fill in". The * doesn't affect any maths.</li>
        <li><b>Mark as checked</b> on a section once you've confirmed it. It turns green and folds away; <b>Show</b> lets you peek.
          The lifter list shows progress, e.g. "✓ 5/7 checked".</li>
        <li>A section with * fields can't be marked checked until they're filled in.</li>
        <li>Copying or resetting warm-ups un-checks the warm-ups that changed, so you look at them again.</li>
      </ul>`,
  },
  {
    title: '6. Weigh-ins: openers, lifting order and rack heights',
    body: `
      <ul>
        <li>Openers go in at weigh-ins. Update any that changed.</li>
        <li><b>Meet-day details → Order #</b>: where the lifter <i>opens</i> in their flight (1 = first). Once openers are in, check the flight's order on LiftingCast or the posted flight sheet.
          This is what makes the warm-up times accurate. Rounds 2 and 3 don't matter for warm-ups.</li>
        <li><b>Rack heights</b> (squat; bench and safeties) are also confirmed at weigh-ins. They show next to every attempt on the Timeline and in the PDF.</li>
        <li>Check bench and deadlift order again before those lifts, since people sometimes change those openers.</li>
      </ul>`,
  },
  {
    title: '7. On meet day (Now and Timeline tabs)',
    body: `
      <ul>
        <li><b>Now tab:</b> one big card for each lifter who is busy (or will be within 20 minutes): what they're doing now, what's next, and a countdown.
          Everyone else is listed underneath. Use <b>Preview a time</b> before the meet to see what it will show at any point in the day.</li>
        <li><b>Tap anything for details:</b> a marker on the chart, a run-sheet row, or a "Next" card opens a popup with the time, weight, plates, rack height or stretching notes.</li>
        <li><b>Countdown bar:</b> on the meet date, it shows the time and your next few events (stretching, warm-ups, attempts) counting down.</li>
        <li><b>Run sheet:</b> every warm-up and attempt in time order, with weights, plates and rack heights. Past rows grey out; the next one is highlighted.</li>
        <li><b>Overlaps:</b> times two of your lifters need you at once. Fix them by nudging someone's rest times.</li>
        <li><b>Live tracking:</b> pick the lift on the platform. When the first lifter of the flight is called, tap <b>First attempt starting</b>, then <b>Next attempt starting</b> each time the next lifter is called.
          <ul>
            <li>Track the flight that's <i>on the platform</i>, even if your lifter is in a later flight: that's when they warm up.</li>
            <li>Times re-sync immediately. After about 4 taps it measures the real pace (keep <b>Use measured pace</b> ticked).
              That pace carries over to the next flight and to bench and deadlift until you've tapped enough there.</li>
            <li>Too busy to tap? Use <b>Jump to a specific spot</b> every few minutes: pick the flight, round and lifter number on the platform and tap <b>Happening now</b>.</li>
            <li>The card shows how many attempts until each of your lifters is up.</li>
          </ul></li>
        <li><b>Results:</b> on the Lifters tab, tap <b>✓</b> or <b>✗</b> after each attempt, and type the weight actually taken if it changed. The live projection and "deadlift needed" update.</li>
        <li><b>Not tracking live?</b> On the Meet tab, set <b>Running behind (min)</b> or type a lift's <b>actual start</b> time.</li>
      </ul>`,
  },
  {
    title: '8. Saving, backups and working offline',
    body: `
      <ul>
        <li><b>Everything saves automatically</b> in this browser as you type ("Saved …" at the top right).</li>
        <li><b>Save backup now</b> (Save / Load → Backups) keeps a named copy, e.g. "after weigh-ins". Named backups are never deleted automatically.
          The app also keeps one automatic copy per day (last 7 days) and one before every import or erase.</li>
        <li><b>Export plan (.json)</b> saves a file you can import on another device. Backups only live in this browser, so export a file too.</li>
        <li><b>Before the meet:</b> the <b>Pre-meet plan (PDF)</b> has attempts, totals and warm-ups without times, order or rack heights, which aren't known until weigh-ins.</li>
        <li><b>After weigh-ins:</b> make the <b>Full plan with times (PDF)</b> and an <b>offline copy (.html)</b>, a single file that works with no internet.</li>
        <li><b>Install it:</b> iPhone: Safari → Share → Add to Home Screen. Android: Chrome menu → Install app. It then opens with no signal.
          On iPhone the installed app keeps its <i>own</i> saved plan, separate from Safari's: plan inside the app, or export/import between them.</li>
        <li>Open the site once with signal after any update so your phone picks up the new version.</li>
        <li><b>Info tab:</b> add screenshots of anything important (meet schedule, flight sheets, weigh-in times, venue map). Tag each to a lifter or leave it General, add a caption, tap to view full screen. Like the rulebook, they're stored on the device and open with no signal, but aren't in your plan file or backups.</li>
        <li><b>Rulebook tab:</b> load the official USAPL rulebook PDF once on each device. It's then stored there and opens with no signal. It isn't part of your plan file or backups.</li>
      </ul>`,
  },
  {
    title: '9. Good to know',
    body: `
      <ul>
        <li>Times are estimates. Lifting order shifts round to round, so treat "attempts out" as the most reliable number on the day.</li>
        <li>Watch the rack being set while the bar is loaded. If it doesn't match the submitted height, tell the platform crew before the lifter touches the bar.</li>
        <li>Nothing you enter is online: plans live only on your devices, unless you publish a <code>data.json</code> with the site.</li>
        <li>Dropdowns can't take a *; use the Notes box for anything about them.</li>
      </ul>`,
  },
];
