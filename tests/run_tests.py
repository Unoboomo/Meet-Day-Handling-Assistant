"""
Meet Day Handler: automated test suite (246 checks).

Runs the real app in a headless Chrome and checks the maths, every feature,
upgrading old saved plans, damaged data, offline mode and app updates.

Setup (once):   pip install playwright && python -m playwright install chromium
Run:            python tests/run_tests.py          (from the repo folder)

The USAPL sheet is replaced by tests/mock-usapl-sheet.csv, so no internet is needed.
"""
import asyncio, json, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.async_api import async_playwright

SRC = Path(__file__).resolve().parent.parent          # the repo folder
WORK = Path(tempfile.mkdtemp(prefix='mdh-tests-'))     # scratch space for downloads
SITE = WORK / 'site'                                   # a copy of the site we can modify
def free_port():
    import socket
    with socket.socket() as sock:
        sock.bind(('localhost', 0))
        return sock.getsockname()[1]
PORT = free_port()   # never collide with another server left running
def fresh_site():
    shutil.rmtree(SITE, ignore_errors=True)
    shutil.copytree(SRC, SITE, ignore=shutil.ignore_patterns('tests', '.git'))
fresh_site()
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--directory', str(SITE)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
URL = f'http://localhost:{PORT}/index.html'
MOCK = (Path(__file__).parent / 'mock-usapl-sheet.csv').read_text()
TINY_PDF = (b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj "
            b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
TINY_PNG = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc0000003010100c9fe92ef0000000049454e44ae426082')
RULEBOOK_URL = 'https://www.usapowerlifting.com/assets/general/PDFs/USAPL-Rulebook-v2026.2.pdf'
results=[]
def check(name,cond,detail=''):
    results.append((name,bool(cond),detail)); print(('PASS ' if cond else 'FAIL ')+name+('' if cond else f'  -> {detail}'))

OLD_V1={"version":1,"meet":{"name":"Old Meet","date":"2026-12-12","unit":"kg","roundTo":"2.5","bar":"20","secPerAttempt":"60","conflictMin":"2"},
 "sessions":[{"id":"s1","name":"Session 1","start":"09:00","delay":"0","flightChangeMin":"3","liftBreakMin":"20","flights":[{"name":"A","count":"12"},{"name":"B","count":"11"}],"overrides":{"squat":"","bench":"","dead":""}}],
 "lifters":[{"id":"l1","name":"Old Lifter","cls":"83kg","division":"Collegiate","notes":"wraps","sessionId":"s1","flight":"A","pos":{"squat":"5","bench":"7","dead":"6"},
   "attempts":{"squat":["210","222.5","230-235"],"bench":["135","142.5","147.5-150"],"dead":["250","265","272.5-280"]},"quals":{"collegiate":"590","rawNats":"640"},
   "warmups":{"squat":{"base":"squat","custom":"","basis":"low","sets":[{"pct":"","fixed":"bar","reps":"5","rest":"3"},{"pct":"50","fixed":"","reps":"3","rest":"4"}]}},
   "myFutureField":{"keep":"me"}}],
 "ui":{"tab":"timeline","sel":"l1","tlSession":"all"},"someTopLevelThing":[1,2,3]}

async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch()
    async def newctx(**kw):
        ctx=await b.new_context(viewport={'width':1300,'height':900},accept_downloads=True,**kw)
        async def qt(route): await route.fulfill(status=200,body=MOCK,headers={'content-type':'text/csv','access-control-allow-origin':'*'})
        await ctx.route('https://docs.google.com/**',qt)
        return ctx
    async def newctx_mobile():
        ctx=await b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=2,accept_downloads=True)
        async def qt(route): await route.fulfill(status=200,body=MOCK,headers={'content-type':'text/csv','access-control-allow-origin':'*'})
        await ctx.route('https://docs.google.com/**',qt)
        return ctx
    async def page(ctx,errs):
        pg=await ctx.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.on('console',lambda m: m.type=='error' and 'data.json' not in m.text and '404' not in m.text and errs.append('console: '+m.text))
        pg.on('dialog',lambda d: asyncio.ensure_future(d.accept())); return pg
    E=lambda pg,js: pg.evaluate(js)

    # ================= 1. pure functions & math =================
    ctx=await newctx(); errs=[]; pg=await page(ctx,errs)
    await pg.goto(URL); await pg.wait_for_timeout(500)
    r=await E(pg,"""()=>({
      a1:parseAttempt('200'),a2:parseAttempt('200-205'),a3:parseAttempt('205–200'),a4:parseAttempt('200 kg'),a5:parseAttempt('147,5'),a6:parseAttempt('abc'),a7:parseAttempt(''),a8:parseAttempt('200 to 205kg'),
      c1:normalizeClass('-82.5kg'),c2:normalizeClass('140kg+'),c3:normalizeClass('120+'),c4:normalizeClass('83kg'),
      p1:platesPerSide(20),p2:platesPerSide(60),p3:platesPerSide(232.5),p4:platesPerSide(101.25),
      r1:roundWarmup(84),r2:roundWarmup(10),t1:formatTime(544),t2:formatTime(-5),t3:formatTime(13*60+5.6),pt:parseTime('09:30'),n1:toNumber('1,5'),n2:toNumber(''),n3:toNumber(null)})""")
    check('parseAttempt single',r['a1']=={'lo':200,'hi':200})
    check('parseAttempt range',r['a2']=={'lo':200,'hi':205} and r['a3']=={'lo':200,'hi':205})
    check('parseAttempt unit suffix',r['a4']=={'lo':200,'hi':200} and r['a8']=={'lo':200,'hi':205},r)
    check('parseAttempt comma decimal',r['a5']=={'lo':147.5,'hi':147.5})
    check('parseAttempt junk/empty -> null',r['a6'] is None and r['a7'] is None)
    check('normClass',[r['c1'],r['c2'],r['c3'],r['c4']]==['82.5','140+','120+','83'],r)
    check('plates',r['p1']=='bar' and r['p2']=='20' and r['p3']=='25 + 25 + 25 + 25 + 5 + 1.25' and r['p4']=='25 + 15 + 0.5 (+0.13)',r)
    c=await E(pg,"()=>[platesPerSide(60,true),platesPerSide(232.5,true),platesPerSide(25,true),platesPerSide(22.5,true),platesPerSide(20,true),platesPerSide(60,false)]")
    check('collar maths (2.5 kg each side)',c==['15 + 2.5 + collar','25 + 25 + 25 + 25 + 2.5 + 1.25 + collar','collars only','1.25, no collars','bar','20'],c)
    check('rounding to 2.5 and min bar',r['r1']==85 and r['r2']==20)
    check('time formatting',r['t1']=='9:04 AM' and r['t2']=='11:55 PM' and r['t3']=='1:06 PM' and r['pt']==570,r)
    check('num parsing',r['n1']==1.5 and r['n2'] is None and r['n3'] is None)

    # ================= 2. example plan: schedule, warmups, QTs =================
    await pg.click('nav button:has-text("Save / Load")'); await pg.click('[data-act=loadExample]'); await pg.wait_for_timeout(200)
    r=await E(pg,"""()=>{const s=state.sessions[0],sc=sessionSchedule(s);const l1=state.lifters[0],l2=state.lifters[1];
      const w=computeWarmups(l1,'squat');
      return {sqA:[formatTime(sc.squat.flights[0].start),formatTime(sc.squat.flights[0].end)],sqB:formatTime(sc.squat.flights[1].start),bpA:formatTime(sc.bench.flights[0].start),dlB:formatTime(sc.dead.flights[1].end),
       l1sq:attemptTimes(l1).squat.map(formatTime),l2sq1:formatTime(attemptTimes(l2).squat[0]),
       wu:w.sets.map(x=>[x.weight,formatTime(x.time)]),
       qc1:effectiveQualifying(l1,'col'),qn1:effectiveQualifying(l1,'nat'),qc2:effectiveQualifying(l2,'col'),qn2:effectiveQualifying(l2,'nat'),T:plannedTotals(l1)}}""")
    check('flight timing (12 lifters x 3 x 60s)',r['sqA']==['9:00 AM','9:36 AM'] and r['sqB']=='9:39 AM' and r['bpA']=='10:32 AM' and r['dlB']=='1:16 PM',r)
    check('attempt times by lift-order position',r['l1sq']==['9:04 AM','9:16 AM','9:28 AM'] and r['l2sq1']=='9:41 AM',r)
    # opener 9:04; each set takes 1 min + its rest after (3,3,3,4,4,4,6 → 27 min rest + 7 sets)
    check('warm-up weights & start times (set time + rest after, backwards from opener)',r['wu'][0]==[20,'8:30 AM'] and r['wu'][1]==[85,'8:34 AM'] and r['wu'][-1]==[197.5,'8:57 AM'],r['wu'])
    r2=await E(pg,"""()=>{state.meet.setMinutes='0';const w=computeWarmups(state.lifters[0],'squat').sets.map(x=>formatTime(x.time));
       state.meet.setMinutes='2';const w2=computeWarmups(state.lifters[0],'squat').sets.map(x=>formatTime(x.time));state.meet.setMinutes='1';return [w[0],w[6],w2[0],w2[6]]}""")
    check('time per set: 0 = old start-to-start timing, 2 = longer',r2==['8:37 AM','8:58 AM','8:23 AM','8:56 AM'],r2)
    check('stretching ends when set 1 starts (with set time)',await E(pg,"formatTime(computeWarmups(state.lifters[0],'squat').stretch.time)")=='8:20 AM')
    check('QT: collegiate team roster M82.5=600, raw nats open=672.5',r['qc1']['value']==600 and r['qn1']['value']==672.5,r)
    check('QT: independent F60=360, junior F60=345',r['qc2']['value']==360 and r['qn2']['value']==345,r)
    q=await E(pg,"""()=>{const d=qualifyingData();return {tF:d.collegiate.team.raw.F.kg,tM:d.collegiate.team.raw.M.kg,iF:d.collegiate.independent.raw.F.kg,iM:d.collegiate.independent.raw.M.kg,
       natF:Object.keys(d.nationals.raw.F),natFOpen:d.nationals.raw.F.Open,natMOpen44:d.nationals.raw.M.Open['52'],eqF:Object.keys(d.nationals.equipped.F),youth:d.nationals.raw.F['Youth (8-13)']['52'],cov:qualifyingCoverage(d)}}""")
    check('sheet: collegiate TEAM roster = team table, not high school',q['tF']['44']==165 and q['tF']['60']==280 and q['tM']['52']==300 and q['tM']['82.5']==600,q['tF'])
    check('sheet: collegiate INDEPENDENT table found (title only says "Independent" in the mixed-case subtitle)',q['iF']['44']==195 and q['iF']['60']==360 and q['iM']['52']==330 and q['iM']['82.5']==700,q['iF'])
    check('sheet: high school Varsity/JV rows never used',all(v not in (122.5,130,152.5,198,199,201,202) for v in list(q['tF'].values())+list(q['iF'].values())))
    check('sheet: "Regional" in a note does not end the Raw Nationals section',q['natFOpen']['52']==335 and 'Master 1 (40-49)' in q['natF'],q['natF'])
    check('sheet: Regionals table ignored (no 1s/2s)',q['natFOpen']['44']==215 and q['natMOpen44']==310)
    check('sheet: division notes kept as text, equipped divisions separate',q['youth'].startswith('A Raw Total') and 'Teen(14-19)' in q['eqF'] and 'Teen(14-19)' not in q['natF'],q['eqF'])
    check('sheet: all three tables present',q['cov']=={'nationalsRaw':True,'team':True,'independent':True})
    check('planned totals',r['T'][0]=={'lo':595,'hi':595} and r['T'][2]=={'lo':650,'hi':665})

    # delay & override
    r=await E(pg,"""()=>{const s=state.sessions[0];s.delay='10';let a=formatTime(sessionSchedule(s).squat.start);s.delay='0';s.overrides.bench='11:00';const sc=sessionSchedule(s);const b=formatTime(sc.bench.start),d=formatTime(sc.dead.start);s.overrides.bench='';return {a,b,d}}""")
    check('running-behind delay shifts squat',r['a']=='9:10 AM',r)
    check('actual-start override shifts bench and later lifts',r['b']=='11:00 AM' and r['d']=='12:32 PM',r)

    # ================= 3. UI editing =================
    await pg.click('nav button:has-text("Lifters")')
    el=pg.locator('[data-k="attempts.squat.0"]'); await el.click(); await el.press('End'); await pg.keyboard.type('-215')
    check('typing keeps focus across re-renders',await pg.locator('[data-k="attempts.squat.0"]').input_value()=='210-215' and await E(pg,"document.activeElement.dataset.k")=='attempts.squat.0')
    await E(pg,"()=>{state.lifters[0].attempts.squat[0]='210';savePlan();render()}")
    await pg.select_option('[data-k=cls]','67.5'); await pg.select_option('[data-k=sex]','F')
    check('changing sex clears an invalid weight class (67.5 is men-only)',await E(pg,"currentLifter().cls")=='')
    await pg.select_option('[data-k=sex]','M'); await pg.select_option('[data-k=cls]','82.5')
    await pg.click('[data-k=roster]')
    check('roster checkbox -> independent QT 700',await E(pg,"effectiveQualifying(currentLifter(),'col').value")==700)
    await pg.click('[data-k=roster]')
    await pg.fill('[data-k="quals.rawNats"]','650')
    check('manual override wins over sheet',await E(pg,"effectiveQualifying(currentLifter(),'nat')")=={'value':650,'source':'manual'})
    await pg.fill('[data-k="quals.rawNats"]','')
    # warm-up edits
    n0=await E(pg,"currentLifter().warmups.squat.sets.length")
    await pg.click('[data-act=addWarmupSet][data-l=squat]'); check('add warm-up set',await E(pg,"currentLifter().warmups.squat.sets.length")==n0+1)
    await pg.click(f'[data-act=removeWarmupSet][data-l=squat][data-i="{n0}"]'); check('remove warm-up set',await E(pg,"currentLifter().warmups.squat.sets.length")==n0)
    await pg.select_option('[data-k="warmups.bench.base"]','custom'); await pg.fill('[data-k="warmups.bench.custom"]','100')
    check('custom base weight',await E(pg,"computeWarmups(currentLifter(),'bench').sets[1].weight")==40)
    await pg.select_option('[data-k="warmups.bench.base"]','bench')
    await E(pg,"()=>{currentLifter().attempts.squat[0]='200-210';currentLifter().warmups.squat.basis='high';savePlan();render()}")
    check('range opener: high end basis',await E(pg,"warmupBase(currentLifter(),'squat')")==210)
    await E(pg,"()=>{currentLifter().attempts.squat[0]='210';currentLifter().warmups.squat.basis='low';savePlan();render()}")
    same="JSON.stringify(state.lifters[1].warmups.squat.sets)===JSON.stringify(state.lifters[0].warmups.squat.sets)"
    await E(pg,"()=>{state.lifters[0].warmups.squat.sets[0].rest='9';savePlan();render()}")   # make lifter 1's sets differ
    await pg.click('[data-act=askConfirm][data-key^="lifters:"][data-key$=":squat"]')
    check('"Apply to all lifters" asks first and changes nothing yet',not await E(pg,same) and await pg.locator('.confirm').count()==1)
    await pg.click('.confirm [data-act=cancelConfirm]')
    check('Cancel closes the question and changes nothing',not await E(pg,same) and await pg.locator('.confirm').count()==0)
    await pg.click('[data-act=askConfirm][data-key^="lifters:"][data-key$=":squat"]')
    await pg.click('[data-act=addWarmupSet][data-l=bench]')
    check('tapping any other button closes the question',await pg.locator('.confirm').count()==0 and not await E(pg,same))
    await pg.click('[data-act=removeWarmupSet][data-l=bench][data-i="7"]')
    await pg.click('[data-act=askConfirm][data-key^="lifters:"][data-key$=":squat"]')
    await pg.click('.confirm [data-act=applyWarmupsToAll]')
    check('"Yes" applies warm-ups to all lifters',await E(pg,same) and await pg.locator('.confirm').count()==0)
    # copy one lift's warm-up to the lifter's other lifts
    await E(pg,"()=>{const w=currentLifter().warmups.squat;w.sets=[{pct:'',fixed:'bar',reps:'8',rest:'2'},{pct:'50',fixed:'',reps:'4',rest:'3'},{pct:'90',fixed:'',reps:'1',rest:'7'}];savePlan();render()}")
    await pg.click('[data-act=askConfirm][data-key^="lifts:"][data-key$=":squat"]')
    check('"Copy to other lifts" asks first',await pg.locator('.confirm').count()==1 and await E(pg,"currentLifter().warmups.bench.sets.length")!=3)
    await pg.click('.confirm [data-act=copyWarmupToOtherLifts]')
    r=await E(pg,"""()=>{const l=currentLifter();return {bench:l.warmups.bench.sets.map(s=>[s.pct,s.fixed,s.reps,s.rest]),dead:l.warmups.dead.sets.length,
       base:[l.warmups.bench.base,l.warmups.dead.base],w:computeWarmups(l,'bench').sets.map(s=>s.weight),other:state.lifters[1].warmups.bench.sets.length}}""")
    check('copy to other lifts: same sets on bench and deadlift',r['bench']==[['','bar','8','2'],['50','','4','3'],['90','','1','7']] and r['dead']==3,r)
    check('copy to other lifts: each lift uses its own opener',r['base']==['bench','dead'] and r['w']==[20,67.5,122.5],r)
    check('copy to other lifts: other lifters untouched',r['other']!=3)

    # ----- collars toggle -----
    check('collars off by default',await E(pg,"state.meet.collars")==False)
    wu=lambda: E(pg,"[...document.querySelectorAll('.wu.lift-squat .wut tbody tr')].map(r=>r.children[6].textContent.trim())")
    before=await wu()
    opener_plates=await E(pg,"document.querySelector('.wu.lift-squat .wut tr.opener').children[3].textContent.trim()")
    check('opener plates always include collars (platform)',opener_plates.endswith('collar'),opener_plates)
    await pg.locator('.wu.lift-squat [data-k=collars]').click()
    after=await wu()
    check('toggle on a warm-up card turns collars on for warm-up plates',await E(pg,"state.meet.collars")==True and after[1]!=before[1] and after[1].endswith('collar'),(before[1],after[1]))
    check('the same toggle shows on every warm-up card',await pg.locator('.wu [data-k=collars]:checked').count()==3)
    check('run sheet: attempts with collars',(await E(pg,"eventPlates(allEvents().find(e=>e.kind==='att'))")).endswith('collar'))
    await pg.locator('.wu.lift-squat [data-k=collars]').click()
    check('toggle off again',await E(pg,"state.meet.collars")==False and (await wu())[1]==before[1])

    # ----- meet-day details: order # and rack heights together -----
    check('order # and rack heights are in one meet-day section',await pg.locator('.dayof [data-k="pos.squat"]').count()==1 and await pg.locator('.dayof [data-k="rack.squat"]').count()==1
          and await pg.locator('.dayof [data-k="rack.bench"]').count()==1 and await pg.locator('.dayof [data-k="rack.benchSafety"]').count()==1 and await pg.locator('.dayof [data-k="rack.dead"]').count()==0)
    check('rack boxes open the full keyboard',await pg.locator('[data-k="rack.squat"]').get_attribute('inputmode')=='text')
    await pg.fill('[data-k="rack.squat"]','12'); await pg.fill('[data-k="rack.bench"]','6 out'); await pg.fill('[data-k="rack.benchSafety"]','3')
    r=await E(pg,"""()=>{const ev=allEvents().filter(e=>e.lid===currentLifter().id&&e.kind==='att');return {sq:ev.find(e=>e.L==='squat').rack,bp:ev.find(e=>e.L==='bench').rack,dl:ev.find(e=>e.L==='dead').rack,wu:allEvents().find(e=>e.kind==='wu').rack}}""")
    check('rack heights attach to attempts (not warm-ups, not deadlift)',r=={'sq':'rack 12','bp':'rack 6 out · safeties 3','dl':'','wu':None},r)
    await pg.click('nav button:has-text("Timeline")')
    check('run sheet shows rack heights next to attempts',await pg.locator('.evt td:has-text("rack 12")').count()==3 and await pg.locator('.evt td:has-text("safeties 3")').count()==3)
    check('PDF shows rack heights',('Rack heights' in await E(pg,"reportHTML()")) and ('rack 6 out' in await E(pg,"reportHTML()")))
    await pg.click('nav button:has-text("Lifters")')

    # ----- stretching / mobility block -----
    st=await E(pg,"""()=>{const l=currentLifter();const c=computeWarmups(l,'squat');return {gap:c.sets[0].time-c.stretch.time,first:c.sets[0].time,min:c.stretch.minutes,
       ev:allEvents().filter(e=>e.lid===l.id&&e.kind==='stretch').map(e=>e.L)}}""")
    check('stretching: 10 min block by default, ending at the first warm-up set',st['gap']==10 and st['min']==10,st)
    check('stretching: one timeline event per lift',st['ev']==['squat','bench','dead'],st['ev'])
    check('stretching: notes box suggests lift-specific ideas',('hips' in await pg.locator('[data-k="warmups.squat.stretchNotes"]').get_attribute('placeholder')) and ('pecs' in await pg.locator('[data-k="warmups.bench.stretchNotes"]').get_attribute('placeholder')))
    await pg.fill('[data-k="warmups.squat.stretchMin"]','15'); await pg.fill('[data-k="warmups.squat.stretchNotes"]','90/90 hips, <b>ankles</b>')
    check('stretching: changing minutes moves the start',await E(pg,"(c=>c.sets[0].time-c.stretch.time)(computeWarmups(currentLifter(),'squat'))")==15)
    await pg.click('nav button:has-text("Timeline")')
    check('stretching: run sheet shows it with the notes (escaped)',await pg.locator('.evt tr.stretch:has-text("start stretching / mobility (15 min)")').count()>=1 and await pg.locator('.evt tr.stretch b').count()==0
          and await pg.locator('.evt tr.stretch:has-text("<b>ankles</b>")').count()==1)
    check('stretching: shown on the chart',await pg.locator('.g-stretch').count()>=3)
    check('stretching: never counted as an overlap',await E(pg,"findOverlaps(allEvents()).every(([a,b])=>a.kind!=='stretch'&&b.kind!=='stretch')"))
    check('stretching: in the PDF',('Stretching / mobility · 15 min' in await E(pg,"reportHTML()")))
    await pg.click('nav button:has-text("Lifters")')
    await pg.fill('[data-k="warmups.bench.stretchNotes"]','bench notes')
    await pg.click('[data-act=askConfirm][data-key^="lifts:"][data-key$=":squat"]'); await pg.click('.confirm [data-act=copyWarmupToOtherLifts]')
    r=await E(pg,"()=>{const w=currentLifter().warmups;return [w.bench.stretchMin,w.bench.stretchNotes,w.dead.stretchMin]}")
    check('copy to other lifts: stretching time copies, each lift keeps its own notes',r==['15','bench notes','15'],r)
    await pg.fill('[data-k="warmups.dead.stretchMin"]','0')
    check('stretching set to 0 removes the block',await E(pg,"computeWarmups(currentLifter(),'dead').stretch")is None and await E(pg,"allEvents().some(e=>e.lid===currentLifter().id&&e.L==='dead'&&e.kind==='stretch')")==False)
    await pg.click('[data-act=resetWarmups][data-l=squat]'); await pg.click('[data-act=resetWarmups][data-l=bench]'); await pg.click('[data-act=resetWarmups][data-l=dead]')

    # ----- "*" marks fields still to fill in -----
    await pg.fill('[data-k="attempts.squat.0"]','210*')
    el=pg.locator('[data-k="attempts.squat.0"]')
    check('* highlights the field (and it is not an error)',('todo' in (await el.get_attribute('class'))) and ('invalid' not in (await el.get_attribute('class'))))
    check('* is ignored by the maths ("210*" = 210)',await E(pg,"warmupBase(currentLifter(),'squat')")==210 and await E(pg,"plannedTotals(currentLifter())[0].lo")==595)
    await pg.fill('[data-k="attempts.bench.2"]','*'); await pg.fill('[data-k="rack.squat"]','*')
    await pg.fill('[data-k="warmups.dead.sets.0.fixed"]','bar*'); await pg.fill('[data-k="warmups.dead.sets.1.pct"]','55*')
    check('"*" alone is a to-do, not "can\'t read this"',('invalid' not in (await pg.locator('[data-k="attempts.bench.2"]').get_attribute('class'))) and await pg.locator('text=can’t read this').count()==0)
    check('"bar*" still means the bar, "55*" still means 55%',await E(pg,"computeWarmups(currentLifter(),'dead').sets.slice(0,2).map(s=>s.weight).join()")=='20,137.5')
    check('every marked field is highlighted',await pg.locator('#view input.todo').count()==5)
    check('roster and lifter page show how many are left',await pg.locator('.ros.on .todo-count:has-text("5 to fill in")').count()==1 and await pg.locator('.todo-note:has-text("5 fields")').count()==1)
    for k,v in [('attempts.squat.0','210'),('attempts.bench.2','147.5-150'),('rack.squat','12'),('warmups.dead.sets.0.fixed',''),('warmups.dead.sets.1.pct','55')]:
        await pg.fill(f'[data-k="{k}"]',v)
    check('removing the * clears the highlight and the count',await pg.locator('#view input.todo').count()==0 and await pg.locator('.todo-count').count()==0 and await pg.locator('.todo-note').count()==0)
    await pg.fill('[data-k="warmups.dead.sets.0.pct"]','40')
    await pg.click('nav button:has-text("Meet")'); await pg.fill('[data-k=name][data-scope=meet]','Example Meet*')
    check('works in meet settings too',('todo' in (await pg.locator('[data-k=name][data-scope=meet]').get_attribute('class'))))
    await pg.fill('[data-k=name][data-scope=meet]','Example Meet'); await pg.click('nav button:has-text("Lifters")')

    # ----- sections can be marked as checked -----
    sec=lambda k: f'.card[data-section="{k}"]'
    await pg.click(f'{sec("attempts")} [data-act=toggleChecked]')
    check('checking a section folds it and turns it green',await pg.locator(f'{sec("attempts")}.is-checked.is-collapsed').count()==1 and await pg.locator(f'{sec("attempts")} input').count()==0)
    check('roster shows progress',await pg.locator('.ros.on .check-count:has-text("1/7 checked")').count()==1)
    await pg.click(f'{sec("attempts")} [data-act=togglePeek]')
    check('"Show" opens it without un-checking',await pg.locator(f'{sec("attempts")} input').count()>0 and await E(pg,"currentLifter().checked.attempts")==True)
    await pg.click(f'{sec("attempts")} [data-act=togglePeek]')
    check('"Hide" folds it again',await pg.locator(f'{sec("attempts")} input').count()==0)
    await pg.fill('[data-k="rack.squat"]','*')
    check('a section with * fields shows "to fill in" instead of the check button',await pg.locator(f'{sec("dayof")} .todo-count:has-text("1 to fill in")').count()==1 and await pg.locator(f'{sec("dayof")} [data-act=toggleChecked]').count()==0)
    await E(pg,"()=>{currentLifter().checked.dayof=true;savePlan();render()}")
    check('a stored check is ignored while * fields remain (nothing hidden)',await pg.locator(f'{sec("dayof")}.is-checked').count()==0 and await pg.locator(f'{sec("dayof")} input.todo').count()==1)
    await pg.fill('[data-k="rack.squat"]','12')
    check('once filled in, the check applies',await pg.locator(f'{sec("dayof")}.is-checked.is-collapsed').count()==1)
    for k in ['squat','bench','dead']: await pg.click(f'{sec(k)} [data-act=toggleChecked]')
    await pg.click(f'{sec("squat")} [data-act=togglePeek]')
    await pg.click('[data-act=askConfirm][data-key^="lifts:"][data-key$=":squat"]'); await pg.click('.confirm [data-act=copyWarmupToOtherLifts]')
    check('copying warm-ups un-checks the lifts that changed',await E(pg,"[currentLifter().checked.squat,currentLifter().checked.bench,currentLifter().checked.dead].join()")=='true,false,false')
    await pg.click('[data-act=resetWarmups][data-l=squat]')
    check('reset un-checks that lift',await E(pg,"currentLifter().checked.squat")==False)
    await pg.reload(); await pg.wait_for_timeout(400)
    check('checks are saved; "Show" is not',await E(pg,"[currentLifter().checked.attempts,currentLifter().checked.dayof].join()")=='true,true' and await pg.locator(f'{sec("attempts")}.is-collapsed').count()==1)
    await pg.click('nav button:has-text("Meet")')
    await pg.click(f'{sec("settings")} [data-act=toggleChecked]'); await pg.click(f'{sec("session")} [data-act=toggleChecked]')
    check('meet settings and sessions can be checked',await E(pg,"state.meet.checked.settings===true&&state.sessions[0].checked.session===true") and await pg.locator('.card.is-collapsed').count()==2)
    await pg.click(f'{sec("settings")} [data-act=toggleChecked]'); await pg.click(f'{sec("session")} [data-act=toggleChecked]')
    await pg.click('nav button:has-text("Lifters")')
    await E(pg,"()=>{currentLifter().checked={};savePlan();render()}")
    check('un-checking shows everything again',await pg.locator('.card.is-collapsed').count()==0)

    # ================= 4. results & projection =================
    for sel in ['[data-act=markResult][data-l=squat][data-n="0"][data-v=good]','[data-act=markResult][data-l=squat][data-n="1"][data-v=miss]','[data-act=markResult][data-l=squat][data-n="2"][data-v=good]']: await pg.click(sel)
    check('good on a range attempt w/o weight warns',await pg.locator('text=enter weight taken').count()==1)
    await pg.fill('[data-k="results.squat.2.w"]','232.5')
    await pg.click('[data-act=markResult][data-l=bench][data-n="0"][data-v=good]')
    P=await E(pg,"projection(currentLifter())")
    check('projection = made + rest of plan',P['total']=={'lo':652.5,'hi':662.5} and P['banked']==367.5,P)
    await pg.click('[data-act=markResult][data-l=squat][data-n="0"][data-v=good]')  # toggle off
    check('tapping again clears a result',await E(pg,"currentLifter().results.squat[0].res")=='')
    await E(pg,"()=>{const l=currentLifter();l.results.dead.forEach(x=>x.res='miss');savePlan();render()}")
    P=await E(pg,"projection(currentLifter())")
    check('three missed deadlifts -> bombed, no total',P['total'].get('bombed')==True)
    check('bombed badge shown',await pg.locator('text=no total (bombed a lift)').count()>=1)
    await E(pg,"()=>{const l=currentLifter();l.results.dead.forEach(x=>x.res='');l.results.squat[0].w='215';savePlan();render()}")
    check('changed opener (taken weight) drives warm-ups',await E(pg,"warmupBase(currentLifter(),'squat')")==215)
    await E(pg,"()=>{const l=currentLifter();LIFTS.forEach(L=>l.results[L].forEach(x=>{x.res='';x.w=''}));savePlan();render()}")

    # ================= 5. live tracking =================
    await pg.click('nav button:has-text("Timeline")')
    await pg.click('[data-act=liveNext]')
    r=await E(pg,"""()=>{const s=state.sessions[0];return {mode:sessionSchedule(s).squat.mode,tap:s.live.squat.taps[0]}}""")
    check('first tap starts live mode at flight A round 1 lifter 1',r['mode']=='live' and r['tap']['f']==0 and r['tap']['p']==0 and 'd' in r['tap'],r)
    r=await E(pg,"""()=>{const s=state.sessions[0];const t0=nowMinutes();s.live.squat.taps=[0,1,2,3,4,5].map(i=>({f:0,r:0,p:i,at:t0+i*1.5,d:todayStr()}));savePlan();render();
      const sc=sessionSchedule(s);const l1=state.lifters[0];return {per:sc.squat.pace,measured:sc.squat.measured,l1att2:attemptTimes(l1).squat[1]-(t0+5*1.5),bpShift:sc.bench.start}}""")
    check('measured pace from taps (90 s/attempt)',abs(r['per']-1.5)<1e-9 and abs(r['measured']-1.5)<1e-9,r)
    check('lifter time re-anchored (11 slots ahead x 1.5 min)',abs(r['l1att2']-16.5)<1e-6,r)
    txt=await pg.locator('.live').first.inner_text()
    check('live card shows attempts-until',('in 11 attempts' in txt),txt[:300])
    # fast taps (5 s apart) are ignored, and the card explains why
    await E(pg,"""()=>{const s=state.sessions[0];const t0=nowMinutes();s.live.squat.taps=[0,1,2,3,4].map(i=>({f:0,r:0,p:i,at:t0+i*5/60,d:todayStr()}));savePlan();render()}""")
    check('fast taps (5 s) are ignored normally, and the card says why',await E(pg,"sessionSchedule(state.sessions[0]).squat.measured")is None
          and await pg.locator('.live:has-text("your taps are 5 s apart")').count()==1)
    await pg.uncheck('.live [data-k=useMeasured]')
    check('card says when "Use measured pace" is off',('measured pace" is off' in await pg.locator('.live').first.inner_text()))
    await pg.check('.live [data-k=useMeasured]')
    await E(pg,"""()=>{const s=state.sessions[0];const t0=nowMinutes();s.live.squat.taps=[0,1,2,3,4,5].map(i=>({f:0,r:0,p:i,at:t0+i*1.5,d:todayStr()}));savePlan();render()}""")
    # pace carries over: new flight, and into the next lifts
    r=await E(pg,"""()=>{const s=state.sessions[0];const t0=nowMinutes();
       s.live.squat.taps=[0,1,2,3,4,5].map(i=>({f:0,r:0,p:i,at:t0+i*1.5,d:todayStr()})).concat([{f:1,r:0,p:0,at:t0+40,d:todayStr()}]);
       s.live.bench.taps=[];savePlan();render();const sc=sessionSchedule(s);
       return {sq:sc.squat.pace,sqInfo:sc.squat.paceInfo,bp:sc.bench.pace,bpMode:sc.bench.mode,bpInfo:sc.bench.paceInfo}}""")
    check('new flight keeps the last flight\'s measured pace (no reset to 60 s)',abs(r['sq']-1.5)<1e-9 and r['sqInfo']['flight']==0,r)
    check('later lifts use the measured pace before they are tracked',abs(r['bp']-1.5)<1e-9 and r['bpMode']=='plan' and r['bpInfo']['lift']=='squat',r)
    txt=await pg.locator('.live').first.inner_text()
    check('live card says where the pace came from',('from flight A' in txt),txt[:300])
    await pg.click('nav button:has-text("Meet")')
    check('Meet tab marks lifts predicted at the real pace',await pg.locator('.sched td:has-text("real pace")').count()>=1)
    await pg.click('nav button:has-text("Timeline")')
    await E(pg,"""()=>{const s=state.sessions[0];const t0=nowMinutes();s.live.squat.taps=[0,1,2,3,4,5].map(i=>({f:0,r:0,p:i,at:t0+i*1.5,d:todayStr()}));savePlan();render()}""")
    await pg.click('[data-act=liveUndo]'); check('undo removes last tap',await E(pg,"state.sessions[0].live.squat.taps.length")==5)
    await pg.click('.live details summary'); await E(pg,"render()")
    check('jump-to-spot section stays open across re-renders',await E(pg,"document.querySelector('details[data-keep]').open"))
    await pg.select_option('[data-k$=".f"][data-scope=ui]',index=1); await pg.select_option('[data-k$=".r"][data-scope=ui]',index=2); await pg.fill('[data-k$=".p"][data-scope=ui]','4')
    await pg.click('[data-act=liveJump]')
    t=await E(pg,"state.sessions[0].live.squat.taps.at(-1)")
    check('jump-to-spot sets flight B round 3 lifter 4',t['f']==1 and t['r']==2 and t['p']==3,t)
    # stale (yesterday) taps ignored
    await E(pg,"()=>{const s=state.sessions[0];s.live.squat.taps=[{f:0,r:0,p:3,at:600,d:'2000-01-01'}];savePlan();render()}")
    check('taps from a previous day are ignored',await E(pg,"sessionSchedule(state.sessions[0]).squat.mode")=='plan' and await pg.locator('text=Old taps from a previous day').count()==1)
    await pg.click('[data-act=liveNext]')
    check('next tap after stale taps starts fresh',await E(pg,"state.sessions[0].live.squat.taps.length")==1)
    # out-of-range taps (flight removed) don't crash
    await E(pg,"()=>{const s=state.sessions[0];s.live.bench.taps=[{f:5,r:0,p:0,at:600}];savePlan();render()}")
    await pg.click('nav button:has-text("Meet")'); await pg.click('nav button:has-text("Timeline")')
    check('invalid taps ignored without crashing',await E(pg,"sessionSchedule(state.sessions[0]).bench.mode")=='plan')
    await pg.click('nav button:has-text("Meet")'); await pg.click('[data-act=deleteFlight][data-i="1"]')
    check('deleting a flight resets live taps',await E(pg,"state.sessions[0].live.squat.taps.length")==0)
    check('lifter in deleted flight flagged, no crash',await E(pg,"attemptTimes(state.lifters[1])") is None)
    await pg.click('[data-act=addFlight]'); await pg.fill('[data-k="flights.1.count"]','11')
    check('re-added flight B reattaches lifter',await E(pg,"!!attemptTimes(state.lifters[1])"))
    # flight rename keeps lifters attached
    await pg.fill('[data-k="flights.1.name"]','C')
    check('renaming a flight keeps its lifters',await E(pg,"state.lifters[1].flight")=='C')
    await pg.fill('[data-k="flights.1.name"]','B')

    # ================= 6. every tab renders =================
    for t in ['Lifters','Meet','Timeline','Save / Load']:
        await pg.click(f'nav button:has-text("{t}")'); await pg.wait_for_timeout(100)
    await pg.set_viewport_size({'width':390,'height':844})
    for t in ['Lifters','Timeline']:
        await pg.click(f'nav button:has-text("{t}")'); await pg.screenshot(path=f'{WORK}/mobile_{t}.png',full_page=False)
    await pg.set_viewport_size({'width':1300,'height':900})
    check('no JS errors so far',not errs,errs)

    # ================= 6b. phones: keyboard, zoom, dropdowns =================
    mctx=await newctx_mobile(); merrs=[]; mp=await page(mctx,merrs)
    await mp.goto(URL); await mp.wait_for_timeout(300)
    await mp.click('nav button:has-text("Save / Load")'); await mp.click('[data-act=loadExample]'); await mp.click('nav button:has-text("Lifters")')
    att=mp.locator('[data-k="attempts.squat.2"]')
    check('attempt boxes open the full keyboard (has a dash)',await att.get_attribute('inputmode')=='text')
    check('every box uses the standard keyboard',await E(mp,"[...document.querySelectorAll('#view input[type=text]')].every(e=>e.getAttribute('inputmode')==='text')"))
    # the box being typed in must stay the SAME element (phones reset the keyboard if it's replaced)
    await E(mp,"()=>{window.__box=document.querySelector('[data-k=\"rack.squat\"]');window.__box.focus()}")
    await mp.keyboard.type('12*-3')
    check('typing never replaces the box (keyboard stays put), even when a warning appears above it',
          await E(mp,"document.activeElement===window.__box && window.__box.isConnected && currentLifter().rack.squat==='12*-3' && !!document.querySelector('.todo-note')"))
    await mp.keyboard.press('Backspace'); await mp.keyboard.press('Backspace'); await mp.keyboard.press('Backspace'); await mp.keyboard.press('Backspace')
    check('...and deleting works the same way',await E(mp,"document.activeElement===window.__box && currentLifter().rack.squat==='1' && !document.querySelector('.todo-note')"))
    await att.click(); await att.fill(''); await mp.keyboard.type('230-237.5')
    check('typing a range with a dash works on a phone',await E(mp,"currentLifter().attempts.squat[2]")=='230-237.5')
    check('space also works as a range separator',await E(mp,"JSON.stringify(parseAttempt('200 205'))")=='{"lo":200,"hi":205}')
    sizes=await E(mp,"[...document.querySelectorAll('#view input[type=text], #view select')].map(e=>parseFloat(getComputedStyle(e).fontSize))")
    check('phone fields are 16px+ (stops iPhone zooming in on tap)',min(sizes)>=16,min(sizes))
    await mp.select_option('[data-k=division]',index=1)
    check('picking from a dropdown saves it and does not re-focus the dropdown',await E(mp,"currentLifter().division")!='Open' and await E(mp,"document.activeElement.tagName")!='SELECT')
    await mp.click('[data-k=roster]')
    check('checkbox works on a phone',await E(mp,"currentLifter().roster")==False)
    await mp.click('nav button:has-text("Now")'); await mp.fill('#nowPreview','08:30'); await mp.dispatch_event('#nowPreview','change')
    check('Now tab fits a phone screen',await E(mp,"document.documentElement.scrollWidth")<=392)
    check('no JS errors on phone',not merrs,merrs)
    await mctx.close()

    # ================= 6c. Now tab, event popups, stretching counts =================
    await pg.click('nav button:has-text("Save / Load")'); await pg.click('[data-act=loadExample]')
    await pg.click('nav button:has-text("Lifters")')
    stxt=await pg.locator('.wu.lift-squat .stretch-row').inner_text()
    check('stretching row shows ≈ attempts · minutes before opener',('att ·' in stxt and 'before opener' in stxt),stxt)
    await pg.click('nav button:has-text("Now")')
    check('Now tab is the first tab',(await pg.locator('nav button').first.inner_text())=='Now')
    async def preview(t):
        await pg.fill('#nowPreview',t); await pg.dispatch_event('#nowPreview','change'); await pg.wait_for_timeout(100)
    await preview('08:30')
    cards=await pg.locator('.now-card').all_inner_texts()
    check('Now @8:30: lifter 1 is doing squat warm-up 1, next is warm-up 2 in 4:00',len(cards)==1 and 'Squat warm-up 1' in cards[0] and 'Squat warm-up 2' in cards[0] and '4:00' in cards[0],cards)
    check('Now: lifters not busy yet are listed under Later',await pg.locator('.now-later:has-text("Example Lifter 2")').count()==1)
    await preview('08:25')
    check('Now @8:25: stretching',('stretching' in (await pg.locator('.now-card').first.inner_text())))
    await preview('08:31')
    check('Now @8:31: resting between sets',('Resting' in (await pg.locator('.now-card').first.inner_text())))
    await preview('06:00')
    check('Now @6:00: nobody busy, everyone under Later',await pg.locator('.now-card').count()==0 and await pg.locator('.now-later').count()==2)
    await pg.click('[data-act=clearNowPreview]')
    check('"Back to now" clears the preview (and it is never saved)',await E(pg,"nowPreview")=='' and 'nowPreview' not in await E(pg,"localStorage.getItem('meetHandler.v1')"))
    await preview('08:30')
    await pg.click('.now-next')
    check('tapping "Next" opens its details',await pg.locator('.popup:has-text("Squat warm-up 2")').count()==1)
    await pg.keyboard.press('Escape')
    check('Escape closes the popup',await pg.locator('.popup').count()==0)
    await pg.click('[data-act=clearNowPreview]')
    await pg.click('nav button:has-text("Timeline")')
    await pg.locator('.g-at').first.click()
    p=await pg.locator('.popup').inner_text()
    check('clicking a chart marker opens a popup with time, weight, plates',('1st attempt' in p and 'Time' in p and 'Plates' in p),p)
    await pg.click('.popup-backdrop',position={'x':5,'y':5})
    check('clicking outside closes it',await pg.locator('.popup').count()==0)
    await pg.locator('.evt tbody tr').nth(1).click()
    p=await pg.locator('.popup').inner_text()
    check('run-sheet rows open the popup too (warm-up shows set and rest)',('Set' in p and 'rest' in p and 'Before opener' in p),p)
    await pg.locator('.popup [data-act=openLifterFromPopup]').click()
    check('"Open lifter" goes to that lifter',await E(pg,"state.ui.tab")=='lifters' and await pg.locator('.popup').count()==0)
    check('no JS errors (Now / popup)',not errs,errs)

    # ================= 6d. regression tests for the bug sweep =================
    await pg.click('nav button:has-text("Save / Load")'); await pg.click('[data-act=loadExample]')
    # printing: Timeline "Print" must not print a leftover plan
    await E(pg,"()=>{document.body.classList.add('printing');window.print=()=>{};}")
    await pg.click('nav button:has-text("Timeline")'); await pg.click('[data-act=printPage]')
    check('Timeline "Print" clears a leftover plan printout',await E(pg,"!document.body.classList.contains('printing')"))
    await E(pg,"printPlan('premeet')"); await pg.wait_for_timeout(120)
    check('plan printout stays in print mode until the print dialog closes',await E(pg,"document.body.classList.contains('printing')"))
    await E(pg,"window.dispatchEvent(new Event('afterprint'))")
    check('...and leaves print mode afterwards',await E(pg,"!document.body.classList.contains('printing')"))
    # popup shows overlaps
    await E(pg,"()=>{state.lifters[1].flight='A';state.lifters[1].pos.squat='5';state.lifters[1].warmups.squat=clone(state.lifters[0].warmups.squat);state.meet.conflictMin='2';savePlan();render()}")
    k=await E(pg,"(()=>{const ev=allEvents('all');findOverlaps(ev);const e=ev.find(x=>x.overlap);return e?eventKey(e):null})()")
    await E(pg,f"()=>{{openEventKey={json.dumps(k)};render()}}")
    check('popup shows the overlap warning',k is not None and await pg.locator('.popup:has-text("overlaps with another lifter")').count()==1)
    await pg.keyboard.press('Escape')
    # Now tab: attempt beats stretching when they overlap
    r=await E(pg,"""()=>{const l=state.lifters[0];const at=attemptTimes(l).squat[0];
       const fake=[{lid:l.id,L:'bench',kind:'stretch',t:at-5,minutes:20,notes:''},{lid:l.id,L:'squat',kind:'att',n:0,t:at,r:null,res:''}];
       return lifterStatus(l,fake,at+0.5).current.kind}""")
    check('Now: an attempt on the platform wins over stretching that overlaps it',r=='att',r)
    # Now tab on a non-meet day without preview: no fake live status
    await E(pg,"()=>{state.meet.date='2000-01-01';nowPreview='';savePlan()}")
    await pg.click('nav button:has-text("Now")')
    check('Now: not the meet date → no live cards, just when each lifter starts',await pg.locator('.now-card').count()==0 and await pg.locator('.now-later:has-text("starts")').count()==2)
    await E(pg,"()=>{state.meet.date=todayStr();savePlan()}")
    # deleting the session the Timeline is filtered to
    await pg.click('nav button:has-text("Meet")'); await pg.click('[data-act=addSession]')
    sid=await E(pg,"state.sessions[1].id")
    await E(pg,f"()=>{{state.ui.tlSession={json.dumps(sid)};savePlan()}}")
    await pg.click('nav button:has-text("Meet")')
    await pg.locator(f'[data-act=deleteSession][data-sid="{sid}"]').click()
    check('deleting the session the Timeline shows resets it to all sessions',await E(pg,"state.ui.tlSession")=='all')
    # boxes the app never fills keep what you typed through a re-render
    await pg.click('nav button:has-text("Save / Load")')
    await pg.fill('#backupName','half typed'); await pg.fill('#csvIn','name\nSomeone'); await E(pg,"document.activeElement.blur();render()")
    check('typed backup name and pasted CSV survive a page refresh',await pg.input_value('#backupName')=='half typed' and await pg.input_value('#csvIn')=='name\nSomeone')
    await pg.click('[data-act=saveBackupNow]')
    check('...and the name box clears after saving',await pg.input_value('#backupName')=='')
    await pg.fill('#csvIn','')
    # duplicate: fresh meet day
    await pg.click('nav button:has-text("Lifters")')
    await pg.click('[data-act=markResult][data-l=squat][data-n="0"][data-v=good]'); await E(pg,"()=>{currentLifter().checked.attempts=true;savePlan();render()}")
    await E(pg,"()=>{currentLifter().checked.info=true;savePlan();render()}")
    check('Duplicate / Delete stay visible when the Lifter card is checked',await pg.locator('.card[data-section="info"].is-collapsed [data-act=duplicateLifter]').count()==1)
    await E(pg,"()=>{currentLifter().checked.info=true;savePlan();render()}")
    await pg.click('[data-act=duplicateLifter]')
    check('duplicating a lifter does not copy their results or checked marks',await E(pg,"currentLifter().name.endsWith('(copy)') && !currentLifter().results.squat[0].res && Object.keys(currentLifter().checked).length===0"))
    # round 2: renaming a flight letter by letter through another flight's name
    await E(pg,"()=>{const s=state.sessions[0];s.flights=[{name:'A',count:'12'},{name:'B',count:'11'}];state.lifters[0].flight='A';state.lifters[1].flight='B';savePlan();render()}")
    await pg.click('nav button:has-text("Meet")')
    box=pg.locator('[data-k="flights.1.name"]'); await box.click(); await box.press('End'); await box.press('Backspace')
    await pg.keyboard.type('A'); await pg.keyboard.type('B')
    check('renaming flight B → "AB" (passing through "A") only moves flight B\'s lifters',await E(pg,"[state.lifters[0].flight,state.lifters[1].flight].join()")=='A,AB',await E(pg,"[state.lifters[0].flight,state.lifters[1].flight].join()"))
    await box.fill('B'); await E(pg,"document.activeElement.blur()")
    # round 2: silly settings
    r=await E(pg,"""()=>{const l=state.lifters[0];const a=attemptTimes(l).squat[0];state.meet.secPerAttempt='-30';const b=attemptTimes(l).squat[0];state.meet.secPerAttempt='60';
       const w=l.warmups.squat.sets[0].rest;l.warmups.squat.sets[0].rest='-10';const t=computeWarmups(l,'squat').sets[0].time;l.warmups.squat.sets[0].rest='0';const t0=computeWarmups(l,'squat').sets[0].time;l.warmups.squat.sets[0].rest=w;return [a===b,t===t0]}""")
    check('negative seconds-per-attempt or rest can\'t run time backwards',r==[True,True],r)
    await E(pg,"()=>{state.sessions[0].flights[0].count='999999';state.meet.secPerAttempt='999999';savePlan()}")
    await pg.click('nav button:has-text("Timeline")')
    w=await E(pg,"document.querySelector('.g-inner').scrollWidth"); ticks=await pg.locator('.g-tick').count()
    check('absurd settings (999 999 lifters / seconds) keep the chart a sane size',w<20000 and ticks<400,(w,ticks))
    await E(pg,"()=>{state.sessions[0].flights[0].count='12';state.meet.secPerAttempt='60';savePlan();render()}")
    await pg.click('nav button:has-text("Timeline")'); await pg.locator('.g-at').first.click()
    await pg.emulate_media(media='print')
    check('an open popup is hidden when printing',await E(pg,"getComputedStyle(document.getElementById('popup')).display")=='none')
    await pg.emulate_media(media='screen'); await pg.keyboard.press('Escape')
    check('no JS errors (bug-sweep checks)',not errs,errs)
    await E(pg,"()=>{listBackups().filter(b=>b.manual).forEach(b=>deleteBackup(b.key));keepQualifyingCache(examplePlan());state.ui.tab='lifters';savePlan();render()}")   # clean slate for later tests

    # ================= 6f. multi-line stretching notes =================
    nctx=await newctx(); nerrs=[]; npg=await page(nctx,nerrs)
    await npg.goto(URL); await npg.wait_for_timeout(300)
    await npg.evaluate("keepQualifyingCache(examplePlan());state.ui.tab='lifters';savePlan();render()")
    nb=npg.locator('textarea.notes-box[data-k="warmups.squat.stretchNotes"]')
    check('stretching notes are a growing text box',await nb.count()==1 and await nb.get_attribute('rows')=='1')
    h1=await nb.evaluate('e=>e.offsetHeight')
    await nb.click(); await nb.fill(''); await nb.type('hips 90/90\nankle rocks\nbanded t-spine')
    check('box grows with more lines, keeps focus',await nb.evaluate('e=>e.offsetHeight')>h1+20 and await nb.evaluate('e=>e===document.activeElement'))
    check('line breaks are saved',await E(npg,"state.lifters[0].warmups.squat.stretchNotes")=='hips 90/90\nankle rocks\nbanded t-spine')
    pre=await E(npg,"preMeetReportHTML()"); full=await E(npg,"reportHTML()")
    check('both PDFs keep the notes on separate lines','notes-text">hips 90/90\nankle rocks\nbanded t-spine<' in pre and 'notes-text">hips 90/90\nankle rocks\nbanded t-spine<' in full)
    check('short lists squeeze the notes onto one line',await E(npg,"oneLine('hips\\n\\nankles \\n')")=='hips · ankles')
    await nb.type(' *'); await npg.wait_for_timeout(100)
    check('* still highlights the notes box',await nb.evaluate("e=>e.classList.contains('todo')"))
    check('no JS errors (notes box)',not nerrs,nerrs)
    await nctx.close()

    # ================= 6g. Info tab: screenshots =================
    import struct, zlib
    def png(w,h,rgb):
        raw=b''.join(b'\x00'+bytes(rgb)*w for _ in range(h))
        ch=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
        return b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(raw))+ch(b'IEND',b'')
    ictx=await newctx(); ierrs=[]; ip=await page(ictx,ierrs)
    await ip.goto(URL); await ip.wait_for_timeout(300)
    await ip.evaluate("keepQualifyingCache(examplePlan());savePlan();render()")
    await ip.click('nav button:has-text("Info")')
    check('Info tab: empty state + add button',await ip.locator('.card.empty:has-text("No screenshots yet")').count()==1 and await ip.locator('#shotFile').count()==1)
    await ip.set_input_files('#shotFile',files=[{'name':'schedule.png','mimeType':'image/png','buffer':png(40,60,(200,30,30))},
                                                {'name':'map.png','mimeType':'image/png','buffer':png(60,40,(30,30,200))}]); await ip.wait_for_timeout(400)
    check('two screenshots added and shown',await ip.locator('.shot').count()==2 and 'Added 2' in await ip.locator('#shotsMsg').inner_text())
    await ip.set_input_files('#shotFile',files=[{'name':'notes.txt','mimeType':'text/plain','buffer':b'hi'}]); await ip.wait_for_timeout(300)
    check('non-images are refused',"isn't an image" in await ip.locator('#shotsMsg').inner_text() and await ip.locator('.shot').count()==2)
    cap=ip.locator('.shot input[data-shot-caption]').first
    await cap.fill('Flight B order'); await cap.press('Tab'); await ip.wait_for_timeout(200)
    lid=await E(ip,"state.lifters[1].id")
    await ip.locator('.shot select[data-shot-about]').first.select_option(lid); await ip.wait_for_timeout(300)
    await ip.reload(); await ip.wait_for_timeout(500); await ip.click('nav button:has-text("Info")')
    check('screenshots, caption and lifter tag survive a reload',await ip.locator('.shot').count()==2 and await ip.locator('.shot input[data-shot-caption]').first.input_value()=='Flight B order'
          and await ip.locator('.shot select[data-shot-about]').first.input_value()==lid)
    check('filter chips: All / General / tagged lifter',await ip.locator('.chip').count()==3)
    await ip.locator('.chip').nth(2).click()
    check('filtering by lifter shows only theirs',await ip.locator('.shot').count()==1)
    await ip.locator('.chip').first.click()
    await ip.locator('.shot-thumb').first.click()
    check('tap opens full-screen viewer with caption and 1 of 2',await ip.locator('.shot-viewer:has-text("Flight B order"):has-text("1 of 2")').count()==1)
    await ip.keyboard.press('ArrowRight')
    check('arrow / › moves to the next one',await ip.locator('.shot-viewer:has-text("2 of 2")').count()==1)
    await ip.keyboard.press('Escape')
    check('Escape closes the viewer',await ip.locator('.shot-viewer').count()==0)
    await ip.locator('.shot [data-act=askConfirm]').first.click()
    await ip.locator('.shot .confirm [data-act=deleteShot]').click(); await ip.wait_for_timeout(300)
    await ip.reload(); await ip.wait_for_timeout(500); await ip.click('nav button:has-text("Info")')
    check('delete asks first, then removes it for good',await ip.locator('.shot').count()==1)
    check('screenshots are not saved inside the plan','image/png' not in (await E(ip,"localStorage.getItem('meetHandler.v1')")) and 'Flight B' not in (await E(ip,"localStorage.getItem('meetHandler.v1')")))
    check('rulebook still works alongside screenshots (same device storage)',await E(ip,"deviceStore('files','readonly',s=>s.count()).then(n=>n>=0)"))
    check('no JS errors (Info tab)',not ierrs,ierrs)
    await ictx.close()

    # ================= 6e. Rulebook tab =================
    rctx=await newctx(); rerrs=[]; rp=await page(rctx,rerrs)
    await rp.goto(URL); await rp.wait_for_timeout(300)
    await rp.click('nav button:has-text("Rulebook")')
    check('Rulebook tab: nothing stored yet → download button and manual steps',await rp.locator('[data-act=rulebookDownload]').count()==1 and await rp.locator('.rulebook-steps a[href*="USAPL-Rulebook"]').count()==1)
    await rctx.route(RULEBOOK_URL,lambda route: asyncio.ensure_future(route.abort()))
    await rp.click('[data-act=rulebookDownload]'); await rp.wait_for_timeout(400)
    check('USAPL blocks the download → clear fallback message',('download the PDF, then pick it' in await rp.locator('#rulebookMsg').inner_text()))
    await rp.set_input_files('#rulebookFile',files=[{'name':'notes.pdf','mimeType':'application/pdf','buffer':b'hello, not a pdf'}]); await rp.wait_for_timeout(300)
    check('a file that isn\'t really a PDF is refused',("isn't a PDF" in await rp.locator('#rulebookMsg').inner_text()) and await E(rp,"rulebookInfo")is None)
    await rp.set_input_files('#rulebookFile',files=[{'name':'USAPL-Rulebook-v2026.2.pdf','mimeType':'application/pdf','buffer':TINY_PDF}]); await rp.wait_for_timeout(400)
    check('picking the PDF stores it, shows the version and "works offline"',await rp.locator('.card:has-text("Version 2026.2"):has-text("Works offline")').count()==1)
    check('"Open rulebook" opens the stored copy',(await rp.locator('#rulebookOpen').get_attribute('href')).startswith('blob:'))
    check('the rulebook is not saved inside the plan (keeps plans and backups small)','Rulebook' not in (await E(rp,"localStorage.getItem('meetHandler.v1')") or '') or 'blob' not in await E(rp,"localStorage.getItem('meetHandler.v1')"))
    await rp.reload(); await rp.wait_for_timeout(400); await rp.click('nav button:has-text("Rulebook")')
    check('still there after a reload',await rp.locator('.card:has-text("Version 2026.2")').count()==1)
    await rp.click('[data-act=askConfirm][data-key="rulebook:remove"]')
    check('Remove asks first',await rp.locator('.confirm:has-text("Remove the rulebook")').count()==1 and await E(rp,"!!rulebookInfo"))
    await rp.click('.confirm [data-act=rulebookRemove]'); await rp.wait_for_timeout(300)
    check('Remove deletes it',await E(rp,"rulebookInfo")is None and await rp.locator('[data-act=rulebookDownload]').count()==1)
    await rctx.unroute_all(behavior='ignoreErrors')
    async def serve_pdf(route): await route.fulfill(status=200,body=TINY_PDF,headers={'content-type':'application/pdf','access-control-allow-origin':'*'})
    await rctx.route(RULEBOOK_URL,serve_pdf)
    await rp.click('[data-act=rulebookDownload]'); await rp.wait_for_timeout(500)
    check('if USAPL allows it, "Download from USAPL" saves it in one tap',await rp.locator('.card:has-text("Version 2026.2")').count()==1)
    rerrs=[e for e in rerrs if 'ERR_FAILED' not in e]   # the simulated blocked download
    check('no JS errors (rulebook)',not rerrs,rerrs)
    await rctx.close()

    # ================= 7. export / import round trip =================
    await pg.click('nav button:has-text("Save / Load")')
    async with pg.expect_download() as d: await pg.click('[data-act=exportPlan]')
    dl=await d.value; path=str(WORK)+'/export.json'; await dl.save_as(path); exp=json.load(open(path))
    check('export has version + data',exp['version']==2 and len(exp['lifters'])==2 and 'app' in exp)
    await E(pg,"()=>{state.lifters[0].name='CHANGED';savePlan()}")
    await pg.set_input_files('#importFile',path); await pg.wait_for_timeout(300)
    check('import restores exported plan',await E(pg,"state.lifters[0].name")=='Example Lifter 1')
    check('backup made before import',await E(pg,"listBackups().some(x=>x.label.startsWith('before-import'))"))
    json.dump({"hello":"world"},open(str(WORK)+'/junk.json','w'))
    await pg.set_input_files('#importFile',str(WORK)+'/junk.json'); await pg.wait_for_timeout(300)
    check('non-plan JSON rejected, plan untouched',await E(pg,"state.lifters.length")==2)
    # restore a snapshot
    await E(pg,"()=>{state.lifters[0].name='CHANGED AGAIN';savePlan();render()}")
    await pg.click('nav button:has-text("Lifters")'); await pg.click('nav button:has-text("Save / Load")')
    await pg.locator('[data-act=restoreBackup]').first.click(); await pg.wait_for_timeout(200)
    check('restore from backup works',await E(pg,"state.lifters[0].name")!='CHANGED AGAIN')

    # ================= 7b. manual backups + guide =================
    await pg.click('nav button:has-text("Save / Load")')
    await pg.fill('#backupName','after weigh-ins'); await pg.click('[data-act=saveBackupNow]')
    check('"Save backup now" keeps a named backup',await pg.locator('text=✓ Backup saved.').count()==1 and await pg.locator('.sched b:has-text("after weigh-ins")').count()==1)
    await E(pg,"""()=>{for(let d=1;d<=10;d++)localStorage.setItem('meetHandler.snap.2025-01-'+String(d).padStart(2,'0'),JSON.stringify({lifters:[],savedAt:d}));pruneDailyBackups(7)}""")
    check('named backups are never pruned (daily ones are)',await E(pg,"listBackups().filter(b=>b.manual).length")==1 and 0<await E(pg,"Object.keys(localStorage).filter(k=>/snap\\.2025-01/.test(k)).length")<10)
    await E(pg,"()=>{state.lifters[0].name='CHANGED BEFORE RESTORE';savePlan();render()}")
    await pg.click('nav button:has-text("Lifters")'); await pg.click('nav button:has-text("Save / Load")')
    await pg.locator('tr:has(b:has-text("after weigh-ins")) [data-act=restoreBackup]').click(); await pg.wait_for_timeout(200)
    check('restore a named backup',await E(pg,"state.lifters[0].name")!='CHANGED BEFORE RESTORE')
    await pg.click('nav button:has-text("Save / Load")')
    await pg.locator('tr:has(b:has-text("after weigh-ins")) [data-act=askConfirm]').click()
    check('delete asks first',await pg.locator('tr:has(b:has-text("after weigh-ins")) .confirm').count()==1 and await E(pg,"listBackups().filter(b=>b.manual).length")==1)
    await pg.locator('tr:has(b:has-text("after weigh-ins")) .confirm [data-act=deleteBackup]').click()
    check('delete removes it',await E(pg,"listBackups().filter(b=>b.manual).length")==0)
    await pg.click('nav button:has-text("Guide")')
    check('Guide tab: 9 topics, first one open',await pg.locator('.guide-topic').count()==9 and await E(pg,"document.querySelector('.guide-topic').open"))
    await pg.locator('.guide-topic summary:has-text("On meet day")').click(); await E(pg,"render()")
    check('Guide: opened topics stay open',await E(pg,"[...document.querySelectorAll('.guide-topic')].find(d=>d.querySelector('summary').textContent.includes('On meet day')).open"))
    await pg.click('nav button:has-text("Save / Load")')

    # ----- pre-meet plan (no times, order, rack heights or results) -----
    await E(pg,"()=>{const l=state.lifters[0];l.rack.squat='12';l.rack.bench='6';l.results.squat[0].res='good';l.warmups.squat.stretchNotes='hips';savePlan()}")
    pre=await E(pg,"preMeetReportHTML()")
    import re as _re
    time_re=r'\d{1,2}:\d\d\s?(?:AM|PM)'
    check('time check works (control: full plan has times)',bool(_re.search(time_re,await E(pg,"reportHTML()"))))
    check('pre-meet plan: no clock times',not _re.search(time_re,pre),_re.findall(r'.{30}'+time_re,pre)[:3])
    check('pre-meet plan: no rack heights, order or results',all(w not in pre for w in ['Rack','rack 12','order SQ','✓ good','Run sheet','att ·']))
    check('pre-meet plan: has attempts, totals, warm-ups, rest and stretching',all(w in pre for w in ['230–235','Collegiate (','6 min, then opener','>3 min<','Rest after','min to load, walk out and lift','Stretching / mobility · 10 min','hips','25 + 5']) ,pre[:200])
    check('pre-meet plan: one page per lifter',pre.count('class="pb"')==len(await E(pg,"state.lifters"))-1)
    await pg.click('[data-act=printPreMeetPlan]'); await pg.wait_for_timeout(200)
    check('pre-meet plan button works',not errs,errs)
    await E(pg,"()=>{const l=state.lifters[0];l.rack.squat='';l.rack.bench='';l.results.squat[0].res='';l.warmups.squat.stretchNotes='';savePlan();render()}")

    # ================= 8. CSV paste =================
    csv='name,sex,class,division,equipment,team_roster,session,flight,squat_pos,squat_rack,bench_rack,bench_safety,squat1,squat2,squat3,bench1,dead1\n"Smith, Jo",F,-63kg,Junior,raw,no,Session 1,A,2,9,4,2,100,105,"110-112.5",55,130\nExample Lifter 2,,,,,,,,,,,,,,,60,\n'
    await pg.fill('#csvIn',csv); await pg.click('[data-act=importPastedLifters]')
    r=await E(pg,"""()=>{const j=state.lifters.find(l=>l.name==='Smith, Jo'),e=state.lifters.find(l=>l.name==='Example Lifter 2');return {j:j&&{sex:j.sex,cls:j.cls,div:j.division,roster:j.roster,sq:j.attempts.squat,pos:j.pos.squat},e:{bp:e.attempts.bench[0],sq:e.attempts.squat[0]}}}""")
    check('CSV: quoted comma in name, class normalised, Junior -> Junior (20-23), roster no',r['j']=={'sex':'F','cls':'63','div':'Junior (20-23)','roster':False,'sq':['100','105','110-112.5'],'pos':'2'},r)
    check('CSV: existing lifter updated, blanks left alone',r['e']=={'bp':'60','sq':'120'},r)
    check('CSV: rack heights imported',await E(pg,"JSON.stringify(state.lifters.find(l=>l.name==='Smith, Jo').rack)")=='{"squat":"9","bench":"4","benchSafety":"2"}')
    tsv='name\tbench2\nSmith, Jo\t57.5\n'; await pg.fill('#csvIn',tsv); await pg.click('[data-act=importPastedLifters]')
    check('tab-separated paste (from Google Sheets)',await E(pg,"state.lifters.find(l=>l.name==='Smith, Jo').attempts.bench[1]")=='57.5')

    # ================= 9. XSS safety =================
    await E(pg,"()=>{state.lifters[0].name='<img src=x onerror=window.__x=1>';state.lifters[0].notes='\"><script>window.__x=2</script>';state.lifters[0].rack.squat='<img src=x onerror=window.__x=3>';savePlan();render()}")
    for t in ['Lifters','Timeline','Meet']: await pg.click(f'nav button:has-text("{t}")')
    await E(pg,"document.getElementById('printArea').innerHTML=reportHTML()")
    check('user text is escaped everywhere (no script runs)',await E(pg,"window.__x")is None)
    await E(pg,"()=>{state.lifters[0].name='Example Lifter 1';state.lifters[0].notes='';savePlan()}")

    # ================= 10. PDF + run-sheet CSV + offline copy =================
    await pg.click('nav button:has-text("Save / Load")')
    await E(pg,"document.getElementById('printArea').innerHTML=reportHTML();document.body.classList.add('printing')")
    await pg.emulate_media(media='print'); await pg.pdf(path=str(WORK)+'/plan.pdf'); await pg.emulate_media(media='screen'); await E(pg,"document.body.classList.remove('printing')")
    check('PDF generated',os.path.getsize(str(WORK)+'/plan.pdf')>20000)
    async with pg.expect_download() as d: await pg.click('[data-act=downloadRunSheet]')
    dl=await d.value; await dl.save_as(str(WORK)+'/run.csv'); rows=open(str(WORK)+'/run.csv').read().splitlines()
    check('run-sheet CSV has lb column and rows',rows[0].startswith('Time,Lifter,Lift,Event,Weight (kg),lb') and len(rows)>40,rows[:2])
    async with pg.expect_download() as d: await pg.click('[data-act=downloadOfflineCopy]')
    dl=await d.value; await dl.save_as(str(WORK)+'/offline.html')
    check('no JS errors in main flow',not errs,errs)
    await ctx.close()

    # offline copy opens from file:// in a clean browser
    ctx=await newctx(); errs=[]; pg=await page(ctx,errs)
    await pg.goto(f'file://{WORK}/offline.html'); await pg.wait_for_timeout(500)
    check('offline .html copy opens with the plan inside',await E(pg,"state.lifters.length")==3 and not errs,errs)
    html=open(str(WORK)+'/offline.html').read()
    check('offline copy is self-contained (no external js/css)','src="js/' not in html and 'href="css/' not in html and html.count('<script')>=18)
    await pg.click('nav button:has-text("Timeline")'); await pg.click('nav button:has-text("Save / Load")')
    async with pg.expect_download() as d: await pg.click('[data-act=downloadOfflineCopy]')
    dl=await d.value; await dl.save_as(str(WORK)+'/offline2.html')
    p3=await page(ctx,errs); await p3.goto(f'file://{WORK}/offline2.html'); await p3.wait_for_timeout(400)
    check('an offline copy made FROM an offline copy also works',await E(p3,"state.lifters.length")==3 and not errs,errs)
    await ctx.close()

    # ================= 11. upgrading OLD saved plans =================
    ctx=await newctx(); errs=[]; pg=await page(ctx,errs)
    await pg.goto(f'http://localhost:{PORT}/manifest.webmanifest'); await E(pg,f"localStorage.setItem('meetHandler.v1',{json.dumps(json.dumps(OLD_V1))})"); await pg.goto(URL); await pg.wait_for_timeout(500)
    r=await E(pg,"""()=>{const l=state.lifters[0];return {v:state.version,name:l.name,cls:l.cls,q:l.quals,sets:l.warmups.squat.sets.length,bench:l.warmups.bench.sets.length,res:l.results.squat.length,
      keep:l.myFutureField,top:state.someTopLevelThing,live:Object.keys(state.sessions[0].live),snap:!!localStorage.getItem('meetHandler.snap.pre-upgrade-v1')}}""")
    check('v1 plan upgraded to v2',r['v']==2,r)
    check('v1 data intact (name, attempts, manual QTs, custom warm-ups)',r['name']=='Old Lifter' and r['q']=={'collegiate':'590','rawNats':'640'} and r['sets']==2 and r['bench']==7,r)
    check('old free-text class "83kg" kept as 83',r['cls']=='83')
    check('new fields filled in (results, live)',r['res']==3 and r['live']==['squat','bench','dead'])
    check('old plan gets collars=off',await E(pg,"state.meet.collars")==False)
    check('old plan gets 1 min per warm-up set',await E(pg,"state.meet.setMinutes")=='1')
    check('old plan starts with nothing checked',await E(pg,"JSON.stringify([state.lifters[0].checked,state.sessions[0].checked,state.meet.checked])")=='[{},{},{}]')
    check('old plan gets 10 min stretching and keeps its custom sets',await E(pg,"[state.lifters[0].warmups.squat.stretchMin,state.lifters[0].warmups.squat.sets.length].join()")=='10,2')
    check('old plan gets empty rack heights',await E(pg,"JSON.stringify(state.lifters[0].rack)")=='{"squat":"","bench":"","benchSafety":""}')
    check('unknown fields preserved (forward compatible)',r['keep']=={'keep':'me'} and r['top']==[1,2,3],r)
    check('pre-upgrade backup kept',r['snap'])
    for t in ['Lifters','Meet','Timeline','Save / Load']: await pg.click(f'nav button:has-text("{t}")')
    check('old plan renders on every tab without errors',not errs,errs)
    stored=json.loads(await E(pg,"localStorage.getItem('meetHandler.v1')"))
    check('upgraded plan saved back with unknown fields',stored['lifters'][0].get('myFutureField')=={'keep':'me'} and stored['version']==2)
    await ctx.close()

    # cached totals from the OLD (buggy) parser are thrown away and re-downloaded
    ctx=await newctx(); errs=[]; pg=await page(ctx,errs)
    bad=json.loads(json.dumps(OLD_V1)); bad['version']=2
    bad['qt']={'fetchedAt':int(time.time()*1000),'data':{'nationals':{'raw':{'F':{'Open':{'52':1}},'M':{'Open':{'52':1}}}},'collegiate':{'team':{'raw':{'M':{'kg':{'83':212.5}}}},'independent':{}},'count':3}}
    bad['lifters'][0].update({'sex':'M','cls':'82.5','roster':True,'quals':{'collegiate':'','rawNats':''}})
    await pg.goto(f'http://localhost:{PORT}/manifest.webmanifest'); await E(pg,f"localStorage.setItem('meetHandler.v1',{json.dumps(json.dumps(bad))})"); await pg.goto(URL); await pg.wait_for_timeout(600)
    check('totals cached by the old parser are replaced on next open',await E(pg,"state.qt.parser")==2 and await E(pg,"effectiveQualifying(state.lifters[0],'col').value")==600)
    await ctx.close()

    # plan from a NEWER app version
    ctx=await newctx(); errs=[]; pg=await page(ctx,errs)
    newer=json.loads(json.dumps(OLD_V1)); newer['version']=7; newer['lifters'][0]['brandNew']={'x':1}
    await pg.goto(f'http://localhost:{PORT}/manifest.webmanifest'); await E(pg,f"localStorage.setItem('meetHandler.v1',{json.dumps(json.dumps(newer))})"); await pg.goto(URL); await pg.wait_for_timeout(400)
    check('newer-format plan loads with a notice',await pg.locator('text=made by a newer version').count()==1)
    stored=json.loads(await E(pg,"localStorage.getItem('meetHandler.v1')"))
    check('newer-format plan: version and unknown fields not lost',stored['version']==7 and stored['lifters'][0]['brandNew']=={'x':1},stored.get('version'))
    await ctx.close()

    # corrupt / weird data
    for label,raw in [('garbage JSON','{not json'),('wrong types',json.dumps({"version":2,"lifters":[{"name":5,"attempts":{"squat":"200"},"warmups":{"squat":{"sets":"nope"}},"pos":None},None,"x"],"sessions":"bad","ui":None})),('empty object','{}'),('array','[]')]:
        ctx=await newctx(); errs=[]; pg=await page(ctx,errs)
        await pg.goto(f'http://localhost:{PORT}/manifest.webmanifest'); await E(pg,f"localStorage.setItem('meetHandler.v1',{json.dumps(raw)})"); await pg.goto(URL); await pg.wait_for_timeout(400)
        for t in ['Lifters','Meet','Timeline','Save / Load']: await pg.click(f'nav button:has-text("{t}")')
        check(f'survives {label}',not errs and await E(pg,"!!state&&Array.isArray(state.lifters)"),errs)
        await ctx.close()

    # ================= 12. two tabs stay in sync =================
    ctx=await newctx(); errs=[]; p1=await page(ctx,errs); await p1.goto(URL); await p1.wait_for_timeout(300)
    await p1.click('nav button:has-text("Save / Load")'); await p1.click('[data-act=loadExample]')
    p2=await page(ctx,errs); await p2.goto(URL); await p2.wait_for_timeout(300)
    await E(p1,"()=>{state.lifters[0].name='Edited in tab 1';savePlan()}"); await p2.wait_for_timeout(300)
    check('second tab picks up changes from the first',await E(p2,"state.lifters[0].name")=='Edited in tab 1')
    await ctx.close()

    # ================= 13. offline + updates (service worker) =================
    ctx=await newctx(); errs=[]; pg=await page(ctx,errs)
    await pg.goto(URL); await pg.wait_for_timeout(300); await pg.click('nav button:has-text("Save / Load")'); await pg.click('[data-act=loadExample]')
    await pg.click('nav button:has-text("Info")')
    await pg.set_input_files('#shotFile',files=[{'name':'s.png','mimeType':'image/png','buffer':TINY_PNG}]); await pg.wait_for_timeout(300)
    await pg.click('nav button:has-text("Rulebook")')
    await pg.set_input_files('#rulebookFile',files=[{'name':'USAPL-Rulebook-v2026.2.pdf','mimeType':'application/pdf','buffer':TINY_PDF}]); await pg.wait_for_timeout(300)
    await pg.wait_for_function("offlineStatus==='ready'",timeout=10000); await pg.reload(); await pg.wait_for_timeout(500)
    check('service worker controls the page',await E(pg,"!!navigator.serviceWorker.controller"))
    cached=await E(pg,"caches.open('mdh-v3').then(c=>c.keys()).then(k=>k.map(r=>new URL(r.url).pathname))")
    check('service worker cached every app file',all(f'/{p}' in cached for p in ['css/styles.css','js/main.js','js/view-timeline.js','js/storage.js','js/view-guide.js']),cached)
    await ctx.set_offline(True); await pg.reload(); await pg.wait_for_timeout(600)
    check('reload with no network: app + plan still there',await E(pg,"state.lifters.length")==2)
    await pg.click('nav button:has-text("Rulebook")')
    await pg.click('nav button:has-text("Info")')
    check('screenshots open offline too',await pg.locator('.shot img').count()==1)
    await pg.click('nav button:has-text("Rulebook")')
    check('rulebook stored before going offline still opens offline',await pg.locator('.card:has-text("Version 2026.2")').count()==1)
    await ctx.set_offline(False)
    # push an "update" to the site: must be picked up when online
    s=open(f'{SITE}/js/storage.js').read().replace("const APP_VERSION = '","const APP_VERSION = 'UPDATED-"); open(f'{SITE}/js/storage.js','w').write(s)
    await pg.reload(); await pg.wait_for_timeout(600)
    check('updates pushed to the site reach an installed device when online',(await E(pg,"APP_VERSION")).startswith('UPDATED-'))
    check('saved plan survives an app update',await E(pg,"state.lifters.length")==2)
    await ctx.set_offline(True); await pg.reload(); await pg.wait_for_timeout(600)
    check('offline after update serves the NEW version',(await E(pg,"APP_VERSION")).startswith('UPDATED-'))
    await ctx.set_offline(False)
    # dead venue wi-fi: network hangs -> cached copy within ~3 s
    async def hang(route):
        await asyncio.sleep(8); await route.continue_()
    await ctx.route(f'http://localhost:{PORT}/index.html',hang)
    t0=time.time(); await pg.reload(timeout=20000); dt=time.time()-t0
    check(f'hanging network falls back to cache in ~3 s (took {dt:.1f}s)',dt<6 and await E(pg,"state.lifters.length")==2)
    await ctx.unroute_all(behavior='ignoreErrors')
    check('no JS errors in offline tests',not errs,errs)
    await ctx.close()

    # first visit ever on a slow network must still load (not an error page)
    fresh_site()
    ctx=await newctx(); errs=[]; pg=await page(ctx,errs)
    await pg.goto(URL); await pg.wait_for_function("offlineStatus==='ready'",timeout=10000)
    await E(pg,"caches.keys().then(ks=>Promise.all(ks.map(k=>caches.delete(k))))")
    async def slow(route):
        await asyncio.sleep(4.5); await route.continue_()
    await ctx.route(f'http://localhost:{PORT}/index.html',slow)
    await pg.reload(timeout=20000); await pg.wait_for_timeout(300)
    check('slow network with empty cache waits for the page instead of failing',await E(pg,"typeof state==='object'"))
    await ctx.unroute_all(behavior='ignoreErrors')
    await ctx.close()
    await b.close()
  srv.terminate()
  bad=[r for r in results if not r[1]]
  print(f'\n{len(results)-len(bad)}/{len(results)} passed')
  for r in bad: print('FAILED:',r[0],r[2])
  return bad
if __name__ == '__main__':
    try:
        failed = asyncio.run(main())
    finally:
        srv.terminate()              # always stop the test web server
        shutil.rmtree(WORK, ignore_errors=True)
    sys.exit(1 if failed else 0)
