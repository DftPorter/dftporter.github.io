// Draws the dashboard, organized by time: Now, Next, Latest, Later.
// Data, polling, retries and caching live in scores.js, which loads first.
const DAY=86400000;
// ?replay=flyers (or any team) replays its last game as if it were live, for
// checking the live view on a day without one.
const REPLAY=new URLSearchParams(location.search).get('replay');
const NEWS_NAME=Object.fromEntries(Object.entries(TEAM_LOGO_BY_NAME).map(([n,k])=>[k,n]));

// ── Schedules: opponent names, logos, venues and event ids ──
const games={};      // team key → parsed schedule, oldest first
let opps={};         // "nba:SAC" → {name, logo}
try{ opps=JSON.parse(localStorage.getItem('opponents')||'{}'); }catch(e){}
function readSchedule(key,raw){
  const t=TEAMS[key], evs=raw?.events||raw?.team?.events;
  if(!evs) return;
  evs.forEach(ev=>(ev.competitions?.[0]?.competitors||[]).forEach(c=>{
    if(String(c.team?.id)===t.teamId||!c.team?.abbreviation) return;
    opps[t.sport+':'+c.team.abbreviation.toUpperCase()]={
      name:c.team.shortDisplayName||c.team.displayName||c.team.abbreviation,
      logo:c.team.logo||c.team.logos?.[0]?.href||null };
  }));
  games[key]=evs.map(e=>parseEvent(e,t.teamId,t.path)).filter(Boolean).sort((a,b)=>a.dateMs-b.dateMs);
}
function loadSchedules(){
  TEAM_ORDER.forEach(k=>readSchedule(k,getCachedSchedule(k)));
  try{ localStorage.setItem('opponents',JSON.stringify(opps)); }catch(e){}
}
const opp=(key,abbr)=>opps[TEAMS[key].sport+':'+abbr]||{name:abbr,logo:null};
const gameAt=(key,ms)=>(games[key]||[]).find(g=>g.dateMs===ms);

// ── Now ──
function periodNames(t){
  const name={NBA:ordinal,NFL:ordinal,NHL:ordinal,MLB:String,MLS:n=>n<3?ordinal(n)+' half':'Extra'}[t.sport];
  return [...Array(t.periods)].map((_,i)=>'<span>'+(i>=REGULATION[t.sport]&&!['MLB','MLS'].includes(t.sport)?(i>REGULATION[t.sport]?i+1-REGULATION[t.sport]:'')+'OT':name(i+1))+'</span>').join('');
}
// Basketball and football: who led, and by how much. The rest score too rarely
// for that, so each goal or run is a mark: ours above the line, theirs below.
function renderTimeline(t,ours,theirs){
  let chart, best=null;
  if(t.sport==='NBA'||t.sport==='NFL'){
    const top=Math.max(8,...t.scores.map(s=>Math.abs(s.us-s.them)));
    const x=p=>(p/t.periods*1000).toFixed(1), y=m=>(50-m/top*48).toFixed(1);
    let d='M0 50';
    t.scores.forEach(s=>{ const m=s.us-s.them; d+='H'+x(s.at)+'V'+y(m); if(m&&(!best||Math.abs(m)>Math.abs(best))) best=m; });
    d+='H'+x(t.now)+'V50Z';
    const half=(y0,c)=>'<svg viewBox="0 '+y0+' 1000 50" preserveAspectRatio="none" class="'+c+'"><path d="'+d+'"/></svg>';
    chart='<div class="lead">'+half(0,'ours')+half(50,'theirs')+'</div>';
  } else {
    const at={};
    t.scores.forEach(s=>[['ours',s.ours],['theirs',s.theirs]].forEach(([w,n])=>{ if(n>0){ const k=w+s.at; (at[k]??={w,p:s.at,n:0}).n+=n; } }));
    chart='<div class="marks">'+Object.values(at).map(m=>'<i class="'+m.w+'" style="left:'+(m.p/t.periods*100).toFixed(2)+'%;height:'+Math.min(31,6+m.n*8)+'px"></i>').join('')+'</div>';
  }
  const note=best?'Biggest lead: '+(best>0?ours:theirs)+' by '+Math.abs(best):'';
  return {note,html:'<div class="timeline" style="--n:'+t.periods+'" aria-hidden="true">'+chart+'<div class="periods">'+periodNames(t)+'</div></div>'};
}
const sideNote=(lead,outs,rec)=>lead?lead.name+' '+lead.pts:outs!=null?outs+(outs===1?' timeout':' timeouts'):rec||'';
function renderLive(key,d){
  const t=TEAMS[key], f=d.featured, o=opp(key,f.oppAbbr);
  const [us,them]=pair(t.color,f);
  const ps=f.phiScore??0, os=f.oppScore??0;
  const mine={name:t.name,score:ps,logo:t.logo,small:f.phiHasBall?'Has the ball':sideNote(f.phiLeader,f.phiTimeouts,f.phiRecord)};
  const other={name:o.name,score:os,logo:f.oppLogo||o.logo,small:f.oppHasBall?'Has the ball':sideNote(f.oppLeader,f.oppTimeouts,f.oppRecord)};
  const note=f.note||'Live';
  const line=f.timeline&&renderTimeline(f.timeline,t.name,o.name), last=f.timeline?.scores.at(-1);
  const facts=[f.isRedZone&&'<b>Red zone</b>',f.possession&&'Ball on '+esc(f.possession),
    last&&esc(last.label+': '+last.text),line?.note&&esc(line.note),
    esc([f.broadcast,f.venue].filter(Boolean).join(', '))].filter(Boolean);
  const vars='--left:'+(f.isHome?them:us)+';--right:'+(f.isHome?us:them)
    +';--us-dark:'+ink(us,true)+';--us-light:'+ink(us,false)+';--them-dark:'+ink(them,true)+';--them-light:'+ink(them,false);
  return '<section class="live" id="live-'+key+'" aria-label="Live: '+esc(t.name+' '+ps+', '+o.name+' '+os+', '+note)+'" style="'+vars+'">'
    +(f.isHome?band(other,mine,note,f.situation):band(mine,other,note,f.situation))
    +'<div class="under">'+(line?line.html:'')+'<p class="facts">'+facts.map(x=>'<span>'+x+'</span>').join('')+'</p></div>'
    +'</section>';
}

// ── Rows ──
const open=new Set(), details={};
function row(id,cls,logos,title,sub,big,small){
  const isOpen=open.has(id);
  return '<div class="game '+cls+'"><button class="row" type="button" data-id="'+id+'" aria-expanded="'+isOpen+'">'
    +'<span class="logos">'+logos+'</span>'
    +'<span class="who"><b>'+esc(title)+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>'
    +'<span class="when">'+(big?'<span class="num">'+big+'</span>':'')+(small?'<small>'+esc(small)+'</small>':'')+'</span>'
    +'<svg class="chev" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>'
    +'</button>'+(isOpen?'<div class="panel">'+(details[id]||'<p class="muted">Loading…</p>')+'</div>':'')+'</div>';
}
const standing=d=>[d.teamRecord&&d.teamRecord.replace(/,\s*\d+\s*PTS$/i,''),d.standing&&d.standing.replace(/\s+Division$/i,'')].filter(Boolean).join(', ');
function startsIn(ms){
  const min=Math.ceil((ms-Date.now())/60000);
  return min>60?'':min<=0?'Starting now':'In '+min+' min';
}
function dayWord(ms){
  const d=new Date(ms), n=new Date();
  if(d.toDateString()===n.toDateString()) return d.getHours()>=17?'Tonight':'Today';
  if(d.toDateString()===new Date(n.getFullYear(),n.getMonth(),n.getDate()+1).toDateString()) return 'Tomorrow';
  return ms-n<6*DAY?d.toLocaleDateString('en-US',{weekday:'long'}):fmtShort(ms);
}
function nextOf(key,d){
  const m=/(vs|@) (\S+)$/.exec(d.nextGame||'');
  return m&&d.nextGameDateMs?{home:m[1]==='vs',o:opp(key,m[2]),ms:d.nextGameDateMs,g:gameAt(key,d.nextGameDateMs)}:null;
}
function nextRow({key,data:d,n}){
  const t=TEAMS[key], today=d.nextGameToday;
  return row('next-'+key,today?'next today':'next',logo(t.logo)+logo(n.o.logo),t.name+(n.home?' vs ':' at ')+n.o.name,
    [n.g?.broadcast,standing(d)].filter(Boolean).join(' · '),
    '<span data-start="'+n.ms+'">'+esc(today&&startsIn(n.ms)||time(n.ms))+'</span>',dayWord(n.ms));
}
function lastRow({key,data:d}){
  const t=TEAMS[key], g=d.lastResult, o=opp(key,g.opp);
  const verb=g.phiScore>g.oppScore?' beat ':g.phiScore<g.oppScore?' lost to ':' drew with ';
  return row('last-'+key,g.phiScore<g.oppScore?'lost':'',logo(t.logo),t.name+verb+o.name,
    dayPast(g.dateMs)+(g.home?', home':', away'),g.phiScore+'–'+g.oppScore,'');
}
function dayPast(ms){
  const n=new Date(), midnight=new Date(n.getFullYear(),n.getMonth(),n.getDate()).getTime();
  return ms>=midnight?'Today':ms>=midnight-DAY?'Yesterday':ms>=midnight-6*DAY?new Date(ms).toLocaleDateString('en-US',{weekday:'long'}):fmtShort(ms);
}
function laterRow({key,data:d,n}){
  const t=TEAMS[key], days=daysUntil(d.nextGameDateMs), off=d.featuredStatus==='offseason';
  const sub=n?(off?'Season opens ':'Next game ')+fmtShort(n.ms)+(n.home?' vs ':' at ')+n.o.name:(d.offseasonNote||'Next game not scheduled yet');
  return row('later-'+key,'',logo(t.logo),t.name,sub,'',days?days+(days===1?' day':' days'):'');
}

let last=null;
function draw(){
  if(!last) return;
  const {sorted,news}=last, focus=document.activeElement?.dataset?.id;
  const list=sorted.map(e=>({...e,n:nextOf(e.key,e.data)}));
  const live=list.filter(e=>['live','starting'].includes(e.data.featuredStatus)&&e.data.featured);
  const rest=list.filter(e=>!live.includes(e));
  const next=rest.filter(e=>e.n&&e.n.ms-Date.now()<14*DAY&&e.data.featuredStatus!=='offseason').sort((a,b)=>a.n.ms-b.n.ms);
  const latest=list.filter(e=>e.data.lastResult&&e.data.featuredStatus!=='offseason'&&Date.now()-e.data.lastResult.dateMs<14*DAY)
    .sort((a,b)=>b.data.lastResult.dateMs-a.data.lastResult.dateMs);
  const later=rest.filter(e=>!next.includes(e));
  const sec=(h,items,fn)=>items.length?'<section><h2>'+h+'</h2>'+items.map(fn).join('')+'</section>':'';
  $('now').innerHTML=live.map(e=>renderLive(e.key,e.data)).join('');
  $('games').innerHTML=sec('Next',next,nextRow)+sec('Latest',latest,lastRow)+sec('Later',later,laterRow);
  if(focus) document.querySelector('[data-id="'+focus+'"]')?.focus({preventScroll:true});
  $('news').innerHTML='<h2>Headlines</h2>'+(news.length
    ?news.map(i=>'<a href="'+esc(safeUrl(i.link))+'" target="_blank" rel="noopener noreferrer"><b>'+esc(i.title)+'</b><small>'+esc(i.team)+', '+timeAgo(i.pubDate)+'</small></a>').join('')
    :'<p class="empty">'+(newsFailed?'Headlines aren’t loading right now.':'No headlines right now.')+'</p>');
}

// ── Opened rows ──
const list=(title,items)=>items.length?'<div><h3>'+title+'</h3><ul>'+items.join('')+'</ul></div>':'';
async function schedule(key){
  if(!games[key]){
    const {path,teamId}=TEAMS[key];
    readSchedule(key,await espnFetch('https://site.api.espn.com/apis/site/v2/sports/'+path+'/teams/'+teamId+'/schedule'));
  }
  return games[key]||[];
}
async function teamPanel(key){
  const all=await schedule(key).catch(()=>[]), d=last.sorted.find(e=>e.key===key).data;
  const g=gameAt(key,d.nextGameDateMs);
  const past=all.filter(x=>x.completed).slice(-5).reverse();
  const coming=all.filter(x=>!x.completed&&x.dateMs>Math.max(Date.now(),d.nextGameDateMs||0)).slice(0,4);
  const line=(x,end)=>'<li><span>'+(x.isHome?'vs ':'at ')+esc(opp(key,x.oppAbbr).name)+'</span><span>'+end+'</span></li>';
  const news=(newsCache.byTeam[NEWS_NAME[key]]||last.news.filter(i=>i.team===NEWS_NAME[key])).slice(0,3);
  return (g?.venue?'<p class="wide muted">'+esc(g.venue)+'</p>':'')
    +list('Last '+past.length+' games',past.map(x=>line(x,(x.phiScore>x.oppScore?'Won ':x.phiScore<x.oppScore?'Lost ':'Drew ')+x.phiScore+'–'+x.oppScore)))
    +list('After that',coming.map(x=>line(x,esc(x.dateMs-Date.now()<6*DAY?dayWord(x.dateMs)+', '+time(x.dateMs):fmtShort(x.dateMs)))))
    +list('Headlines',news.map(i=>'<li><a href="'+esc(safeUrl(i.link))+'" target="_blank" rel="noopener noreferrer">'+esc(i.title)+'</a></li>'))
    ||'<p class="muted">Nothing more on this team right now.</p>';
}
async function gamePanel(key){
  const t=TEAMS[key], r=last.sorted.find(e=>e.key===key).data.lastResult;
  await schedule(key);
  const g=gameAt(key,r.dateMs);
  if(!g?.eventId) return '<p class="muted">No box score for this game yet.</p>';
  const sum=await fetchSummary(t.path,g.eventId);
  const plays=t.sport==='NBA'?[]:parseTimeline(sum,t.path,t.teamId).scores;
  const cs=(sum.header?.competitions?.[0]?.competitors||[]).slice().sort(a=>a.homeAway==='away'?-1:1);
  const name=c=>String(c.team?.id||c.id)===t.teamId?t.name:opp(key,(c.team?.abbreviation||'').toUpperCase()).name;
  const cols=Math.max(0,...cs.map(c=>c.linescores?.length||0));
  const table=cols?'<div class="wide scroll"><table><thead><tr><th><span class="sr-only">Team</span></th>'
    +[...Array(cols)].map((_,i)=>'<th>'+(i+1)+'</th>').join('')+'<th>Final</th></tr></thead><tbody>'
    +cs.map(c=>'<tr><th scope="row">'+esc(name(c))+'</th>'+[...Array(cols)].map((_,i)=>'<td>'+esc(c.linescores?.[i]?.displayValue??c.linescores?.[i]?.value??'')+'</td>').join('')
      +'<td>'+esc(c.score)+'</td></tr>').join('')+'</tbody></table></div>':'';
  const leaders=t.sport==='NBA'?(sum.leaders||[]).map(x=>{
    const a=(x.leaders||[]).find(l=>l.name==='points')?.leaders?.[0];
    return a?'<li><span>'+esc(a.athlete?.displayName)+', '+esc(String(x.team?.id)===t.teamId?t.name:opp(key,x.team?.abbreviation).name)+'</span><span>'+esc(a.displayValue)+' points</span></li>':'';
  }).filter(Boolean):[];
  const scored=plays.length?'<div class="wide"><h3>Scoring</h3><ul class="plays">'+plays.map(p=>'<li><span>'+esc(p.label)+'</span><span>'+esc(p.text)+'</span></li>').join('')+'</ul></div>':'';
  return table+list('Top scorers',leaders)+scored||'<p class="muted">No box score for this game yet.</p>';
}
async function fill(id){
  const [kind,key]=id.split('-');
  try{ details[id]=await (kind==='last'?gamePanel(key):teamPanel(key)); }
  catch(e){ console.warn(e); details[id]='<p class="muted">Couldn’t load this. Close and reopen to try again.</p>'; }
  if(open.has(id)) draw();
}
$('games').addEventListener('click',e=>{
  const b=e.target.closest('.row'); if(!b) return;
  const id=b.dataset.id;
  if(open.has(id)) open.delete(id); else{ open.add(id); fill(id); }
  draw();
});

// ── Called by scores.js ──
function renderAll(sorted,news){
  loadSchedules();
  last={sorted,news};
  draw();
  open.forEach(fill);
  if(REPLAY&&TEAMS[REPLAY]) replay(REPLAY).catch(e=>console.warn('Replay failed',e));
}
// Quiet when things work; speaks up only when the scores can't be trusted.
function setStatus(state,text){
  const bad=state==='error'||/connection/i.test(text);
  $('notice').hidden=!bad;
  if(bad) $('notice').textContent=state==='error'
    ?(lastOkTime?'These scores are from '+lastOkTime+'. Trying again shortly.':'Scores aren’t loading. Trying again shortly.')
    :text.replace(' — r','. R');
  if(state==='ok') $('updated').textContent=text;
}

// Shows a finished game as it stood nine tenths of the way through.
async function replay(key){
  const t=TEAMS[key], played=()=>(games[key]||[]).filter(x=>x.completed).pop();
  await schedule(key);
  // Off-season, the default schedule can be next year's: ask for the last one.
  for(let y=new Date().getFullYear();!played()&&y>new Date().getFullYear()-2;y--)
    readSchedule(key,await espnFetch('https://site.api.espn.com/apis/site/v2/sports/'+t.path+'/teams/'+t.teamId+'/schedule?season='+y+'&seasontype=2'));
  const g=played();
  const line=parseTimeline(await fetchSummary(t.path,g.eventId),t.path,t.teamId);
  const cut=REGULATION[t.sport]*.9, p=Math.floor(cut)+1, into=cut%1;
  line.scores=line.scores.filter(s=>s.at<=cut); line.now=cut;
  const end=line.scores.at(-1)||{us:0,them:0};
  const left=m=>{ const s=Math.round(m*60); return Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); };
  const note={NBA:()=>left((1-into)*12)+' - '+ordinal(p),NFL:()=>left((1-into)*15)+' - '+ordinal(p),NHL:()=>left((1-into)*20)+' - '+ordinal(p),
    MLB:()=>'Top '+ordinal(p),MLS:()=>Math.round(cut*45)+"'"}[t.sport]();
  last.sorted=last.sorted.map(e=>e.key!==key?e:{key,data:{...e.data,featuredStatus:'live',nextGame:null,
    featured:{...g,oppLogo:opp(key,g.oppAbbr).logo,phiScore:end.us,oppScore:end.them,note,timeline:line,
      broadcast:'Replay of '+fmtShort(g.dateMs),phiLeader:null,oppLeader:null}}});
  draw();
}
setInterval(()=>document.querySelectorAll('[data-start]').forEach(el=>{
  const ms=+el.dataset.start;
  if(new Date(ms).toDateString()===new Date().toDateString()) el.textContent=startsIn(ms)||time(ms);
}),15000);
paintSnapshot();
fetchScores();
