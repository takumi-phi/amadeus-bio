// 公開版に対しては URL=https://takumi-phi.github.io/amadeus-bio/ を付ける。
// 架空データだけを使う。実測のTCX・JSONをここに置かない。 実行：node tests/smoke.js
const {chromium}=require('playwright'),assert=require('assert'),fs=require('fs'),path=require('path'),os=require('os');
const file=path.join(__dirname,'..','index.html'),url=process.env.URL||'file://'+file,shots=process.env.SHOTS;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bio-'));let n=0;
const ok=(name,c)=>{assert(c,name);n++;console.log('ok',name)};
const tcx=(start,pts,extra='')=>`\uFEFF<?xml version="1.0" encoding="UTF-8"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Other"><Id>x</Id><Lap StartTime="x"><AverageHeartRateBpm><Value>199</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>240</Value></MaximumHeartRateBpm><Track>${pts.map(([s,h])=>`<Trackpoint><Time>${new Date(Date.parse(start)+s*1000).toISOString()}</Time><Position><LatitudeDegrees>12.3456</LatitudeDegrees><LongitudeDegrees>98.7654</LongitudeDegrees></Position>${h===null?'':`<HeartRateBpm><Value>${h}</Value></HeartRateBpm>`}</Trackpoint>`).join('')}</Track></Lap></Activity>${extra}</Activities></TrainingCenterDatabase>`;
// waitForFunction は版によって eval を使い、ページの CSP に止められるため使わない
const until=async(p,f)=>{for(const end=Date.now()+20000;Date.now()<end;await p.waitForTimeout(50))if(await p.evaluate(f))return;throw Error('時間切れ：'+f)};
const put=(name,s)=>{const p=path.join(tmp,name);fs.writeFileSync(p,s);return p};
(async()=>{
 const src=fs.readFileSync(file,'utf8');
 ok('通信・端末内保存のコードがない',!/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|https?:\/\//.test(src));
 const b=await chromium.launch(),errs=[],reqs=[];
 const open=async(w=390,o={})=>{const c=await b.newContext({viewport:{width:w,height:800},timezoneId:'America/New_York',acceptDownloads:true,reducedMotion:'reduce',permissions:['clipboard-read','clipboard-write'],...o});const p=await c.newPage();p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&!m.location().url.endsWith('/favicon.ico')&&errs.push(m.text()));p.on('request',r=>{if(!/^(file|blob|data):/.test(r.url())&&r.url().split('#')[0]!==url&&!r.url().endsWith('/favicon.ico')&&!['icons/','manifest.webmanifest'].some(x=>r.url().startsWith(new URL(x,url).href)))reqs.push(r.url())});await p.goto(url);await p.waitForSelector('#splash',{state:'detached'});return p};
 const go=(p,h)=>p.evaluate(h=>{location.hash=h},h).then(()=>p.waitForSelector(`[data-screen=${h}]:not([hidden])`));
 const shot=async(p,x)=>shots&&p.screenshot({path:path.join(shots,x+'.png'),fullPage:true});
 let p=await open();await shot(p,'menu');

 // T01
 await p.click('#demoStart');await p.waitForSelector('.sess .hr');
 ok('T01 デモで心拍2件と翌朝差',await p.locator('.sess').count()===2&&await p.textContent('[data-k=hrv]')==='−6'&&await p.textContent('[data-k=rhr]')==='+3'&&await p.textContent('[data-k=sleep]')==='−27');
 ok('グラフが途切れで切れる',(await p.locator('.sess .hr').first().getAttribute('d')).match(/M/g).length===2);
 ok('途切れ1件と数える',(await p.textContent('.sess [data-n=gaps]')).startsWith('1'));
 await p.locator('.plot').first().scrollIntoViewIfNeeded();await p.locator('.plot').first().hover();ok('指した点の値が出る',/bpm/.test(await p.textContent('.tip')));
 ok('吹き出しがグラフに重ならない',await p.evaluate(()=>{const t=document.querySelector('.tip:not([hidden])');return t.getBoundingClientRect().bottom<=t.parentElement.querySelector('svg').getBoundingClientRect().top}));
 await shot(p,'day');
 await go(p,'file');ok('T01 デモ中は保存も復元もできない',await p.isDisabled('#save')&&await p.isDisabled('#open')&&await p.isDisabled('#copyJson'));
 await go(p,'input');ok('デモ中は追加できない',await p.isDisabled('#tcx')&&await p.isDisabled('#oSave'));
 await p.click('#demoEnd');await go(p,'day');ok('終了でデモの記録が残らない',await p.locator('.sess').count()===0);

 // T02：UTC 15:30 = 翌日 0:30 JST。0・欠落・範囲外を含む
 const pts=[...Array(300)].map((_,i)=>[i,60+(i*7)%41]);pts[10][1]=null;pts[11][1]=0;pts[12][1]=251;const good=pts.filter(q=>q[1]>0&&q[1]<=250);
 const A=put('a.tcx',tcx('2026-03-01T15:30:00Z',pts));
 await go(p,'input');await p.setInputFiles('#tcx',A);await p.waitForSelector('#tcxMsg.good');
 const mean=(good.reduce((s,q)=>s+q[1],0)/good.length).toFixed(1),mx=Math.max(...good.map(q=>q[1]));
 let t=await p.textContent('#tcxMsg');
 ok('T02 日本時間の測定日・時刻（端末は別の時間帯）',t.includes('測定日 2026-03-02、00:30:00〜00:34:59'));
 ok('T02 点数・平均・最高が独立計算と一致、ラップの集計値に影響されない',t.includes(`平均 ${mean}、最高 ${mx} bpm、297点（除いた点 3）`)&&t.includes('その他'));
 // T03 重複・空・重なり
 const cnt=()=>p.evaluate(()=>document.getElementById('fileSum').textContent);
 const rej=async(name,f,re)=>{await p.evaluate(()=>{document.getElementById('tcxMsg').className='msg'});await p.setInputFiles('#tcx',f);await p.waitForSelector('#tcxMsg.bad');ok(name,re.test(await p.textContent('#tcxMsg'))&&(await cnt()).includes('心拍の記録 1 件'))};
 await rej('T03 同じTCXは増えない',A,/重複/);
 await rej('T03 心拍のないTCXで消えない',put('e.tcx',tcx('2026-03-05T00:00:00Z',[[0,null],[1,null]])),/有効な心拍/);
 await rej('時間帯の重なりを拒否',put('o.tcx',tcx('2026-03-01T15:32:00.500Z',[[0,80],[1,81]])),/時間帯が重なる/);
 await rej('壊れたXML',put('b.tcx','<TrainingCenterDatabase><a'),/TCXとして/);
 await rej('ZIPのまま',put('z.zip','PK\u0003\u0004abc'),/展開/);
 await rej('空ファイル',put('z.tcx',''),/TCXとして/);
 await rej('複数セッション',put('m.tcx',tcx('2026-03-06T00:00:00Z',[[0,80]],'<Activity/>')),/1セッション/);
 await rej('時間帯のない時刻',put('l.tcx',tcx('2026-03-06T00:00:00Z',[[0,80]]).replace(/\.000Z<\/Time>/g,'</Time>')),/時間帯/);
 // Oura
 const oura=async(d,s,h,r)=>{await p.fill('#oDay',d);await p.dispatchEvent('#oDay','change');await p.fill('#oSleep',s);await p.fill('#oHrv',h);await p.fill('#oRhr',r);await p.click('#oSave')};
 await oura('2026-03-02','7:12','55.5','0');ok('0は拒否',await p.locator('#oMsg.bad').count()===1&&(await cnt()).includes('0 日分'));
 await oura('2026-03-02','7:12','55.5','49');await shot(p,'input');
 // 保存 → 別の画面で復元
 await go(p,'file');const save=async p=>{const[d]=await Promise.all([p.waitForEvent('download'),p.click('#save')]);const f=path.join(tmp,'s'+Date.now()+'.json');await d.saveAs(f);return f};
 const J=await save(p),j=fs.readFileSync(J,'utf8');
 ok('保存で未保存表示が消える',(await p.textContent('#status'))==='保存済み');
 ok('位置情報をJSONに残さない',!/12\.3456|98\.7654|atitude/.test(j));
 const p2=await open(1100);await go(p2,'file');await p2.setInputFiles('#open',J);await p2.waitForSelector('#openMsg.good');
 const j2=fs.readFileSync(await save(p2),'utf8'),cut=s=>{const o=JSON.parse(s);delete o.savedAt;return JSON.stringify(o)};
 ok('T03 復元後の再保存が完全一致',cut(j)===cut(j2));
 const o=JSON.parse(j);let tt=o.sessions[0].start;const back=o.sessions[0].dt.map((d,i)=>[(tt+=d),o.sessions[0].hr[i]]);
 ok('T03 全点の時刻と心拍が元のTCXと一致',JSON.stringify(back)===JSON.stringify(good.map(q=>[Date.parse('2026-03-01T15:30:00Z')+q[0]*1000,q[1]])));
 for(const[name,f]of[['壊れた心拍',x=>{x.sessions[0].hr[3]=0}],['点数不一致',x=>{x.sessions[0].hr.pop()}],['別形式',x=>{x.app='x'}],['新しい形式',x=>{x.schema=9}],['不正な日付',x=>{x.mornings['2026-02-30']={}}]]){const x=JSON.parse(j);f(x);await p2.evaluate(()=>{document.getElementById('openMsg').className='msg'});await p2.setInputFiles('#open',put('bad.json',JSON.stringify(x)));await p2.waitForSelector('#openMsg.bad');ok('復元を拒否し記録を保つ：'+name,(await p2.textContent('#fileSum')).includes('心拍の記録 1 件'))}
 // 翌朝差
 await go(p,'input');await oura('2026-03-03','405','49','52');await go(p,'day');await p.fill('#day','2026-03-02');await p.dispatchEvent('#day','change');
 ok('T03 差の符号',await p.textContent('[data-k=hrv]')==='−6.5'&&await p.textContent('[data-k=rhr]')==='+3'&&await p.textContent('[data-k=sleep]')==='−27');
 ok('深夜の注意が出る',(await p.textContent('#dayBody')).includes('深夜にかかる'));
 await go(p,'input');await oura('2026-03-03','405','','52');await go(p,'day');ok('T03 片方が空欄なら —',await p.textContent('[data-k=hrv]')==='—');
 // 未保存の保護
 await go(p,'file');await p.setInputFiles('#open',J);await p.click('#askNo');ok('未保存なら確認し、取りやめで残る',(await p.textContent('#fileSum')).includes('2 日分'));
 // 試験記録
 await go(p,'trial');await p.fill('#cmpA',(+mean-0.4).toFixed(1));await p.fill('#cmpM',String(mx));ok('Flowとの差',(await p.textContent('#cmpOut')).includes('平均の差 +0.4 bpm、最高の差 ±0 bpm'));
 await p.click('#cmpUse');await p.click('[data-id=T02-3] [data-v=pass]');await p.click('#copyTrial');await until(p,()=>!document.getElementById('toast').classList.contains('off'));
 t=await p.evaluate(()=>navigator.clipboard.readText());ok('試験記録に判定と差だけが出る',/T02-3.*合格.*JST/.test(t)&&t.includes('平均の差 +0.4')&&!t.includes(mean)&&!t.includes('55.5')&&/T04-2.*未実施/.test(t));
 await shot(p,'trial');
 // 試験の判定はデモをまたいで残る
 await go(p,'menu');await p.click('#demoStart');await go(p,'trial');await p.click('[data-id=T01-1] [data-v=pass]');await p.click('#demoEnd');
 ok('デモ中の判定が終了後も残り、記録も戻る',await p.getAttribute('[data-id=T01-1] [data-v=pass]','aria-pressed')==='true'&&(await cnt()).includes('心拍の記録 1 件'));
 // 8時間
 const L=put('long.tcx',tcx('2026-03-10T00:00:00Z',[...Array(28800)].map((_,i)=>[i,70+i%50])));await go(p,'input');const t0=Date.now();await p.click('[data-c=work]');await p.setInputFiles('#tcx',L);await until(p,()=>document.getElementById('tcxMsg').textContent.includes('28800点'));await go(p,'day');await p.waitForSelector('.sess .hr');console.log('   8時間分',Date.now()-t0,'ms、線の長さ',(await p.getAttribute('.sess .hr','d')).length);ok('8時間・1秒間隔を扱える',true);
 await p.click('[data-del]');await p.click('#askYes');ok('削除',await p.locator('.sess').count()===0);
 // 保存機能のある画面（公開版）を模す
 for(const[name,stub,re]of[['公開版で保存',`save:async r=>{window.__f=r.filename;return{status:'saved'}}`,/保存済み/],['公開版で取りやめ',`save:async()=>{throw{code:'declined'}}`,/未保存/]]){const c=await b.newContext({reducedMotion:'reduce'});const q=await c.newPage();await q.addInitScript(`window.claude={use:async()=>({${stub}})}`);await q.goto(url);await q.waitForSelector('#splash',{state:'detached'});await go(q,'input');await q.fill('#oHrv','50');await q.click('#oSave');await go(q,'file');await q.click('#save');await until(q,()=>document.getElementById('saveMsg').textContent);ok(name,re.test(await q.textContent('#status')));await c.close()}
 // ホーム画面用の設定：書いてある画像が実在し、大きさも合っている
 {const root=path.join(__dirname,'..'),size=f=>{const b=fs.readFileSync(path.join(root,f));assert(b.toString('latin1',1,4)==='PNG',f);return b.readUInt32BE(16)+'x'+b.readUInt32BE(20)},html=fs.readFileSync(path.join(root,'index.html'),'utf8'),m=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8'));
  assert(m.icons.length>=2&&m.icons.every(i=>size(i.src)===i.sizes));assert(size(html.match(/rel="apple-touch-icon" href="([^"]+)"/)[1])==='180x180');assert(/rel="manifest" href="manifest\.webmanifest"/.test(html)&&m.start_url==='./'&&m.scope==='./');ok('ホーム画面用の設定とアイコンがそろう',true)}
 // はみ出し・大きさ
 {const q=await open();let out=0;await q.route('https://example.com/**',r=>{out++;return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},body:'x'})});const n=errs.length,m=reqs.length;const blocked=await q.evaluate(()=>fetch('https://example.com/x').then(()=>false,()=>true));await q.waitForTimeout(100);errs.length=n;reqs.length=m;assert(blocked&&!out);await q.context().close();ok('CSP：外部への通信はブラウザが止める',true)}
 for(const w of[320,390,820,1200]){const q=await open(w);await q.click('#demoStart');for(const h of['menu','day','input','file','trial']){await go(q,h);const r=await q.evaluate(()=>({o:document.documentElement.scrollWidth-innerWidth,s:[...document.querySelectorAll('main button,.tabs a,.filebtn')].filter(e=>e.offsetParent&&e.getBoundingClientRect().height<43.5).length,i:[...document.querySelectorAll('input,textarea,select')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<16).length}));assert(r.o<=0&&!r.s&&!r.i,`${w} ${h} ${JSON.stringify(r)}`)}if(w===1200){await go(q,'day');await shot(q,'day-wide');await go(q,'menu');await shot(q,'menu-wide')}await q.context().close()}ok('横はみ出しなし・ボタン44px・入力16px',true);
 ok('画面のエラーなし',!errs.length||console.log(errs));ok('外部への通信なし',!reqs.length);
 await b.close();fs.rmSync(tmp,{recursive:true});console.log(n+' 件すべて合格')})().catch(e=>{console.error(e);process.exit(1)});
