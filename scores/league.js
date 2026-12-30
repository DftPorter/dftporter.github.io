// Draws the NFL and NBA pages: live games, then upcoming, then finals.
// The page's <body data-league> picks the league.
const LEAGUE={
  nfl:{path:'football/nfl',philly:'#3d7a6c',start:'to kickoff',
    title:d=>'NFL '+(d.week?.number&&d.season?.type===2?'Week '+d.week.number:'this week')},
  nba:{path:'basketball/nba',philly:'#2e8fd6',start:'to tip-off',
    // The feed gives the next date that has games, which may not be today.
    title:d=>{ const day=d.day?.date?new Date(d.day.date+'T12:00:00'):new Date();
      return 'NBA '+(day.toDateString()===new Date().toDateString()?'today':day.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'})); }},
}[document.body.dataset.league];
const NFL_TEAMS=[['ARI','Cardinals'],['ATL','Falcons'],['BAL','Ravens'],['BUF','Bills'],['CAR','Panthers'],
  ['CHI','Bears'],['CIN','Bengals'],['CLE','Browns'],['DAL','Cowboys'],['DEN','Broncos'],['DET','Lions'],
  ['GB','Packers'],['HOU','Texans'],['IND','Colts'],['JAX','Jaguars'],['KC','Chiefs'],['LAC','Chargers'],
  ['LAR','Rams'],['LV','Raiders'],['MIA','Dolphins'],['MIN','Vikings'],['NE','Patriots'],['NO','Saints'],
  ['NYG','Giants'],['NYJ','Jets'],['PHI','Eagles'],['PIT','Steelers'],['SEA','Seahawks'],['SF','49ers'],
  ['TB','Buccaneers'],['TEN','Titans'],['WSH','Commanders']];

function parseGame(ev){
  const comp=ev.competitions?.[0], st=(comp?.status??ev.status)||{}, sit=comp?.situation;
  const team=side=>{
    const c=comp?.competitors?.find(x=>x.homeAway===side), t=c?.team;
    if(!t) return null;
    const top=(c.leaders||[]).find(x=>x.name==='points')?.leaders?.[0];
    const who=top?.athlete?.shortName?.replace(/^\S+\.\s+/,'');
    const record=((c.records||[]).find(r=>r.type==='total')||c.records?.[0])?.summary||'';
    const ball=sit?.possession!=null&&String(sit.possession)===String(t.id);
    return {abbr:t.abbreviation||'', name:t.shortDisplayName||t.displayName||t.abbreviation, logo:t.logo||null,
      color:t.abbreviation==='PHI'?LEAGUE.philly:pickTeamColor(t), alt:pickTeamColor(t,true), score:parseInt(c.score)||0, record, winner:!!c.winner,
      small:ball?'Has the ball':who&&top.displayValue!=null?who+' '+top.displayValue:record, ball};
  };
  const away=team('away'), home=team('home');
  if(!away||!home) return null;
  return {away,home,ms:new Date(ev.date).getTime(), state:st.type?.state, done:!!st.type?.completed,
    off:/POSTPONED|CANCELED/.test(st.type?.name||''), detail:st.type?.shortDetail||'',
    redZone:!!sit?.isRedZone, tv:comp.broadcasts?.flatMap(b=>b.names||[])[0]||''};
}
const ours=g=>g.away.abbr==='PHI'||g.home.abbr==='PHI';
const isSoon=g=>g.state==='pre'&&!g.off&&g.ms-Date.now()<=3600000;
function countdown(ms){
  const s=Math.max(0,Math.floor((ms-Date.now())/1000));
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
function label(g){
  const a=g.away, h=g.home;
  if(g.off) return a.name+' at '+h.name+', '+g.detail;
  if(g.state==='pre') return a.name+' at '+h.name+', '+time(g.ms)+(g.tv?' on '+g.tv:'');
  return a.name+' '+a.score+', '+h.name+' '+h.score+', '+g.detail
    +(a.ball?', '+a.name+' have the ball':h.ball?', '+h.name+' have the ball':'')+(g.redZone?', red zone':'');
}

function renderLive(g){
  const [mine,other]=g.home.abbr==='PHI'?[g.home,g.away]:[g.away,g.home];
  const [a,b]=pair(mine.color||'#3a3f45',{oppColor:other.color,oppColorAlt:other.alt});
  const [l,r]=mine===g.away?[a,b]:[b,a];
  return '<section class="live'+(ours(g)?'':' mini')+'" aria-label="Live: '+esc(label(g))+'" style="--left:'+l+';--right:'+r+'">'
    +band(g.away,g.home,g.detail||'Live',g.redZone?'Red zone':'')+'</section>';
}
function renderGame(g){
  const pre=g.state==='pre'||g.off;
  const team=t=>'<span class="team'+(g.done&&!t.winner&&(g.away.winner||g.home.winner)?' beat':'')+'">'+logo(t.logo)
    +'<b>'+esc(t.name)+'</b><small>'+esc(t.record)+'</small>'+(pre?'':'<span class="num">'+t.score+'</span>')+'</span>';
  let when='';
  if(g.off) when='<small>'+esc(g.detail)+'</small>';
  else if(isSoon(g)) when='<span class="num" data-start="'+g.ms+'">'+countdown(g.ms)+'</span><small>'+LEAGUE.start+'</small>';
  else if(pre) when='<span class="num">'+esc(time(g.ms))+'</span><small>'+esc(g.tv)+'</small>';
  else if(!/^final$/i.test(g.detail)) when='<small>'+esc(g.detail.replace(/^Final\//i,''))+'</small>';
  return '<li class="match'+(ours(g)?' ours-first':'')+'" aria-label="'+esc(label(g))+'"><span class="teams">'+team(g.away)+team(g.home)+'</span>'
    +(when?'<span class="when">'+when+'</span>':'')+'</li>';
}
function dayName(ms){
  const days=Math.round((new Date(ms).setHours(0,0,0,0)-new Date().setHours(0,0,0,0))/86400000);
  return days===0?'Today':days===1?'Tomorrow':days===-1?'Yesterday'
    :new Date(ms).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'});
}
function render(d){
  const list=(d.events||[]).map(parseGame).filter(Boolean).sort((a,b)=>ours(b)-ours(a)||a.ms-b.ms);
  $('title').textContent=LEAGUE.title(d);
  const live=list.filter(g=>g.state==='in'&&!g.off);
  const big=live.filter(ours).map(renderLive).join(''), small=live.filter(g=>!ours(g)).map(renderLive).join('');
  $('now').innerHTML=big+(small?'<div class="minis">'+small+'</div>':'');
  // Upcoming days run forward; finished days run back from the latest.
  const byDay=(games,word)=>{
    const days=new Map();
    games.forEach(g=>{ const k=new Date(g.ms).setHours(0,0,0,0); days.set(k,[...(days.get(k)||[]),g]); });
    const oneDay=document.body.dataset.league==='nba';   // the title already names the day
    return [...days].sort(([a],[b])=>word?b-a:a-b).map(([k,gs])=>
      '<section><h2>'+(oneDay?word||'Upcoming':word?word+', '+dayName(k).replace(/^(Today|Yesterday)$/,s=>s.toLowerCase()):dayName(k))+'</h2><ul class="matches">'+gs.map(renderGame).join('')+'</ul></section>').join('');
  };
  const rest=list.filter(g=>!live.includes(g));
  let html=byDay(rest.filter(g=>g.state==='pre'))+byDay(rest.filter(g=>g.state!=='pre'),'Final');
  if(document.body.dataset.league==='nfl'&&d.season?.type===2){
    const playing=new Set(list.flatMap(g=>[g.away.abbr,g.home.abbr])), off=NFL_TEAMS.filter(([a])=>!playing.has(a));
    if(off.length&&off.length<32) html+='<p class="byes">On bye: '+off.map(([,n])=>n).join(', ')+'</p>';
  }
  $('games').innerHTML=html||(live.length?'':'<p class="empty">No games scheduled.</p>');
  return live.length>0;
}

// One extra fetch when a countdown runs out, then back to the usual pace: a
// late start would otherwise refetch every second.
let countdownDone=false, timer=null, lastFetch=0, lastOk='';
setInterval(()=>document.querySelectorAll('[data-start]').forEach(el=>{
  el.textContent=countdown(+el.dataset.start);
  if(Date.now()>=+el.dataset.start&&!countdownDone){ countdownDone=true; load(); }
}),1000);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden&&Date.now()-lastFetch>60000) load(); });

async function load(){
  clearTimeout(timer);
  lastFetch=Date.now();
  let wait=15000;
  try{
    const live=render(await espnFetch('https://site.api.espn.com/apis/site/v2/sports/'+LEAGUE.path+'/scoreboard'));
    lastOk=time(Date.now());
    $('updated').textContent='Updated '+lastOk;
    $('notice').hidden=true;
    wait=live?60000:30*60000;
  }catch(e){
    console.error(e);
    $('notice').hidden=false;
    $('notice').textContent=lastOk?'These scores are from '+lastOk+'. Trying again shortly.':'Scores aren’t loading. Trying again shortly.';
  }
  clearTimeout(timer);
  timer=setTimeout(load,wait);
}
load();
