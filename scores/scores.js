const TEAMS = {
  eagles:   { name:'Eagles',   sport:'NFL', color:'#3d7a6c', logo:'https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/phi.png', path:'football/nfl',   teamId:'21',    cadenceDays:7 },
  sixers:   { name:'76ers',    sport:'NBA', color:'#2e8fd6', logo:'https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/phi.png', path:'basketball/nba', teamId:'20',    liftLogo:true, cadenceDays:2 },
  flyers:   { name:'Flyers',   sport:'NHL', color:'#F74902', logo:'https://a.espncdn.com/i/teamlogos/nhl/500/scoreboard/phi.png', path:'hockey/nhl',     teamId:'15',    cadenceDays:2 },
  phillies: { name:'Phillies', sport:'MLB', color:'#E81828', logo:'https://a.espncdn.com/i/teamlogos/mlb/500/scoreboard/phi.png', path:'baseball/mlb',   teamId:'22',    liftLogo:true, cadenceDays:1.3 },
  union:    { name:'Union',    sport:'MLS', color:'#b49759', logo:'https://a.espncdn.com/i/teamlogos/soccer/500/10739.png',       path:'soccer/usa.1',   teamId:'10739', cadenceDays:6 },
};
const TEAM_ORDER = ['eagles','sixers','flyers','phillies','union'];

const TEAM_LOGO_BY_NAME={Sixers:'sixers',Eagles:'eagles',Flyers:'flyers',Phillies:'phillies',Union:'union'};
const NEWS_FEEDS = [
  { team:'Sixers',   color:'#2e8fd6', url:'https://www.libertyballers.com/rss/index.xml'      },
  { team:'Eagles',   color:'#3d7a6c', url:'https://www.bleedinggreennation.com/rss/index.xml' },
  { team:'Flyers',   color:'#F74902', url:'https://www.broadstreethockey.com/rss/index.xml'   },
  { team:'Phillies', color:'#E81828', url:'https://www.thegoodphight.com/rss/index.xml'       },
  { team:'Union',    color:'#b49759', url:'https://phillysoccerpage.net/feed/'                },
];

function fmtShort(ms){ return new Date(ms).toLocaleDateString('en-US',{month:'short',day:'numeric'}); }
function fmtFull(ms){
  const d = new Date(ms);
  return d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})+', '+
         d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
}
function fmtTime(ms){
  return new Date(ms).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})
    .replace(':00','').replace(' AM','a').replace(' PM','p');
}
// Compact next-game line: "9:40p @ ARI" today, "Sun 1p vs WSH" this week,
// "Sep 7 1p vs DAL" beyond, "Oct 22 vs MIL" when the opener is months out.
// ESPN gives team colors as bare hex. Some are near-black or near-white, which
// reads as "no color" against the hero's dark ground — fall back to the alternate
// mark color, then to nothing (hero stays single-color).

function fmtNextShort(ms,isHome,oppAbbr){
  const d=new Date(ms), now=new Date();
  const opp=(isHome?'vs ':'@ ')+oppAbbr;
  const days=Math.round((d-now)/86400000);
  if(d.toDateString()===now.toDateString()) return fmtTime(ms)+' '+opp;
  if(days>14) return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+opp;
  const when=days<6
    ? d.toLocaleDateString('en-US',{weekday:'short'})
    : d.toLocaleDateString('en-US',{month:'short',day:'numeric'});
  return when+' '+fmtTime(ms)+' '+opp;
}
function getRecord(c){ if(!c?.record) return null; if(typeof c.record==='string') return c.record||null; return (c.record.find(r=>r.type==='total')||c.record.find(r=>r.type==='ytd')||c.record[0])?.displayValue||null; }
function parseScore(s){
  if(s==null) return 0;
  if(typeof s==='object') return s.value??(parseInt(s.displayValue)||0);
  return parseInt(s)||0;
}

function parseEvent(ev, teamId, path){
  const comp = ev.competitions?.[0];
  if(!comp) return null;
  const us   = comp.competitors?.find(c=>String(c.team?.id)===String(teamId));
  const them = comp.competitors?.find(c=>String(c.team?.id)!==String(teamId));
  if(!us||!them) return null;
  const status    = comp.status??ev.status;
  const state     = status?.type?.state;
  const completed = !!status?.type?.completed;
  const detail    = status?.type?.shortDetail||'';
  const dateMs    = new Date(ev.date).getTime();
  const now       = Date.now();
  const isHome    = us.homeAway==='home';
  const oppAbbr   = (them.team?.abbreviation||'OPP').toUpperCase();
  const oppId     = String(them.team?.id||'');
  const oppColor  = pickTeamColor(them.team);
  const oppColorAlt = pickTeamColor(them.team,true);
  const phiScore  = (completed||state==='in') ? parseScore(us.score)   : null;
  const oppScore  = (completed||state==='in') ? parseScore(them.score) : null;
  const phiRecord = getRecord(us);
  const oppRecord = getRecord(them);
  const venue     = comp.venue ? comp.venue.fullName+', '+comp.venue.address?.city : null;
  const gameNote  = comp.notes?.[0]?.headline||null;
  const isPlayoff = gameNote ? /playoff|play.?in|postseason|round|series/i.test(gameNote) : false;
  const seriesSummary = comp.series?.summary||ev.series?.summary||null;
  const geoBcasts=(comp.geoBroadcasts||[]).slice().sort((a,b)=>(a.type?.shortName==='TV'?0:1)-(b.type?.shortName==='TV'?0:1));
  const broadcast=(geoBcasts.length?geoBcasts.map(b=>b.media?.shortName).filter(Boolean):comp.broadcasts?.flatMap(b=>b.names||[]).filter(Boolean)||[]).slice(0,3).join(', ')||null;
  const situation = state==='in' ? (comp.situation?.shortDownDistanceText||null) : null;
  const possession = state==='in' ? (comp.situation?.possessionText||null) : null;
  // possessionText is a field-position marker (e.g. "PHI 25"), not who has the
  // ball — that's comp.situation.possession, a team id we match against ours/theirs.
  const possTeamId = state==='in' && comp.situation?.possession!=null ? String(comp.situation.possession) : null;
  const phiHasBall = possTeamId ? possTeamId===String(teamId) : false;
  const oppHasBall = possTeamId ? possTeamId===oppId : false;
  const isRedZone = state==='in' ? !!comp.situation?.isRedZone : false;
  // NBA live games: each competitor carries a leaders[] list; the 'points' entry's
  // first athlete is that team's top scorer so far. Shown under the score.
  const topScorer = c => {
    if(path!=='basketball/nba'||state!=='in') return null;
    const l=(c.leaders||[]).find(x=>x.name==='points')?.leaders?.[0];
    const nm=l?.athlete?.shortName||l?.athlete?.displayName;
    return nm&&l.displayValue!=null ? {name:nm, pts:String(l.displayValue)} : null;
  };
  const phiLeader = topScorer(us);
  const oppLeader = topScorer(them);
  const phiTimeouts = state==='in' ? (isHome ? comp.situation?.homeTimeouts : comp.situation?.awayTimeouts) ?? null : null;
  const oppTimeouts = state==='in' ? (isHome ? comp.situation?.awayTimeouts : comp.situation?.homeTimeouts) ?? null : null;
  // NFL games are once a week, so a 2hr-before window reads as if the countdown
  // barely exists — widen 'upcoming' to game day from 6am local for football/nfl
  // so the Eagles get most of the day's countdown instead.
  const isGameDay = path==='football/nfl' && isGameDayMorning(dateMs);
  const featuredStatus =
    state==='in'                                          ? 'live'     :
    completed                                             ? 'final'    :
    state==='pre' && dateMs<=now                          ? 'starting' :
    state==='pre' && (dateMs<=now+2*60*60*1000||isGameDay) ? 'upcoming' :
    state==='pre'                                         ? 'final'    : 'offseason';
  const note =
    state==='in'                ? detail :
    featuredStatus==='starting' ? 'Starting now…' :
    state==='pre'               ? fmtFull(dateMs) :
                                  detail||'Final';
  return { featuredStatus, isHome, oppAbbr, oppId, oppColor, oppColorAlt, phiScore, oppScore, phiRecord, oppRecord, venue, dateMs, note, completed, gameNote, isPlayoff, seriesSummary, broadcast, situation, possession, phiHasBall, oppHasBall, isRedZone, phiTimeouts, oppTimeouts, phiLeader, oppLeader, eventId:ev.id||null };
}

function nextSeasonNote(path){
  const now=new Date(), yr=now.getFullYear(), m=now.getMonth();
  if(path.startsWith('football/nfl')){
    const sep1=new Date(yr,8,1);
    const thu=new Date(sep1);
    thu.setDate(1+(4-sep1.getDay()+7)%7);
    return 'Next season starts ~'+thu.toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'});
  }
  if(path.startsWith('baseball/mlb')){
    if(m>=10||m===0) return 'Spring Training starts February';
    if(m===1)        return 'Spring Training underway';
    if(m===2)        return 'Regular season starts late March';
    return null;
  }
  if(path.startsWith('basketball/nba')) return 'Next season starts ~October '+(m>=9?yr+1:yr);
  if(path.startsWith('hockey/nhl'))     return 'Next season starts ~October '+(m>=9?yr+1:yr);
  if(path.startsWith('soccer'))         return 'Next season starts ~February '+(m>=1?yr+1:yr);
  return null;
}

// Schedule cache — sessionStorage with 1-hour TTL
const SCHEDULE_TTL = 60 * 60 * 1000;
function getCachedSchedule(key){
  try{
    const raw = sessionStorage.getItem('sched:'+key);
    if(!raw) return null;
    const {ts, data} = JSON.parse(raw);
    if(Date.now() - ts > SCHEDULE_TTL) return null;
    return data;
  } catch(e){ return null; }
}
function setCachedSchedule(key, data){
  try{ sessionStorage.setItem('sched:'+key, JSON.stringify({ts:Date.now(), data})); } catch(e){}
}

const OPP_LOGO_TTL = 30*24*60*60*1000;
const oppLogoCache = {};
(()=>{
  try{
    const ver = localStorage.getItem('oppLogosVer');
    if(ver !== '4') { localStorage.removeItem('oppLogos'); localStorage.setItem('oppLogosVer','4'); }
    const stored = JSON.parse(localStorage.getItem('oppLogos')||'{}');
    const now = Date.now();
    Object.entries(stored).forEach(([id,entry])=>{
      if(now-entry.ts<OPP_LOGO_TTL) oppLogoCache[id]=entry.url;
    });
  } catch(e){}
})();
function saveOppLogos(){
  try{
    const now=Date.now(), out={};
    Object.entries(oppLogoCache).forEach(([id,url])=>{ out[id]={url,ts:now}; });
    localStorage.setItem('oppLogos',JSON.stringify(out));
  } catch(e){}
}
function oppLogoUrl(path, oppId, oppAbbr){
  if(!oppId) return null;
  const sport = path.startsWith('football')  ? 'nfl'
    : path.startsWith('basketball') ? 'nba'
    : path.startsWith('hockey')     ? 'nhl'
    : path.startsWith('baseball')   ? 'mlb'
    : 'soccer';
  const cacheKey = sport + ':' + oppId;
  if(oppLogoCache[cacheKey]!==undefined) return oppLogoCache[cacheKey];
  const isSoccerLogo = sport === 'soccer';
  const slug = (!isSoccerLogo && oppAbbr) ? oppAbbr.toLowerCase() : oppId;
  const subdir = (!isSoccerLogo && oppAbbr) ? 'scoreboard/' : '';
  const url = 'https://a.espncdn.com/i/teamlogos/'+sport+'/500/'+subdir+slug+'.png';
  oppLogoCache[cacheKey]=url;
  saveOppLogos();
  return url;
}

const oppRecordCache = {};
async function fetchOppRecord(path, oppId){
  const sport=path.split('/')[0];
  const cacheKey=sport+':'+oppId;
  if(!oppId||oppRecordCache[cacheKey]!==undefined) return oppRecordCache[cacheKey]||null;
  try{
    const base='https://site.api.espn.com/apis/site/v2/sports/'+path;
    const d=await espnFetch(base+'/teams/'+oppId+'/schedule').catch(()=>null);
    const events=d?.events||d?.team?.events||[];
    const last=[...events].reverse().find(e=>e.competitions?.[0]?.status?.type?.completed);
    const comp=last?.competitions?.[0];
    const them=comp?.competitors?.find(c=>String(c.team?.id)===String(oppId));
    oppRecordCache[cacheKey]=getRecord(them);
  } catch(e){ oppRecordCache[cacheKey]=null; }
  return oppRecordCache[cacheKey]||null;
}

let mlsRecords = {};
let mlsRecordsFetchedAt = 0;
const MLS_RECORDS_TTL = 30 * 60 * 1000;
async function fetchMlsRecords(){
  try{
    const d=await espnFetch('https://site.api.espn.com/apis/v2/sports/soccer/usa.1/standings');
    const entries=d.children?.flatMap(c=>c.standings?.entries||[])||[];
    const updated={};
    entries.forEach(e=>{
      const overall=e.stats?.find(s=>s.name==='overall')?.displayValue;
      if(e.team?.id&&overall) updated[String(e.team.id)]=overall;
    });
    mlsRecords=updated;
    mlsRecordsFetchedAt=Date.now();
  } catch(err){ console.warn('MLS standings fetch failed',err); }
}
fetchMlsRecords();

// ── Scoring timeline ──
// Every score in a game, placed on the game clock, in one shape for all sports.
// Positions count periods: 2.5 is halfway through the third.
const REGULATION={NBA:4,NFL:4,NHL:3,MLB:9,MLS:2};
const ordinal=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th');
const sportOf=path=>Object.values(TEAMS).find(t=>t.path===path).sport;
function clockMinutes(c){ const [m,s]=String(c||'0').split(':'); return s===undefined?(+m||0)/60:(+m||0)+(+s||0)/60; }
function clockPosition(sport,period,clock,half){
  const p=period||1, inside=x=>p-1+Math.max(0,Math.min(1,x));
  if(sport==='MLB') return p-1+(half==='Bottom'?.5:0);
  if(sport==='MLS') return inside((clock/60-(p-1)*45)/45);
  const mins=clockMinutes(clock);
  if(sport==='NHL') return inside(mins/(p<=3?20:5));               // plays count up
  return inside(1-mins/(p<=4?(sport==='NBA'?12:15):(sport==='NBA'?5:10)));
}
function parseTimeline(sum,path,teamId){
  const sport=sportOf(path), comp=sum.header?.competitions?.[0]||{};
  const home=(comp.competitors||[]).find(c=>c.homeAway==='home');
  const isHome=String(home?.team?.id||home?.id)===String(teamId);
  // ESPN lists shootout attempts as scoring plays, but they aren't goals.
  const shootout=p=>sport==='NHL'&&p.period?.displayValue==='SO';
  const raw=sport==='NFL'?sum.scoringPlays||[]
    :(sport==='MLS'?sum.keyEvents:sum.plays||[])?.filter(p=>p.scoringPlay&&!p.shootout&&!shootout(p))||[];
  let us=0, them=0;
  const scores=raw.map(p=>{
    const n=p.period?.number||1, was=[us,them];
    if(p.homeScore!=null&&p.awayScore!=null){ us=isHome?p.homeScore:p.awayScore; them=isHome?p.awayScore:p.homeScore; }
    else if(String(p.team?.id)===String(teamId)) us++; else them++;
    const clock=p.clock?.displayValue||'';
    return { at:clockPosition(sport,n,sport==='MLS'?p.clock?.value||0:clock,p.period?.type),
      us, them, ours:us-was[0], theirs:them-was[1],
      label:sport==='MLB'?(p.period?.type==='Bottom'?'Bot ':'Top ')+ordinal(n):sport==='MLS'?clock
        :(n>REGULATION[sport]?'OT':ordinal(n))+' '+clock,
      // Soccer text opens by restating the score; the page already shows it.
      text:String(p.text||'').replace(/^Goal!\s.*?\d+,\s.*?\s\d+\.\s*/,'').trim() };
  });
  const st=comp.status||{}, inShootout=sport==='NHL'&&/SO|shootout/i.test(st.type?.shortDetail||'');
  const period=inShootout?4:st.period||1;
  const periods=Math.max(REGULATION[sport],period,...scores.map(x=>Math.ceil(x.at)));
  const last=scores.length?scores[scores.length-1].at:0;
  const now=st.type?.completed?periods:['NBA','NFL'].includes(sport)?Math.max(last,clockPosition(sport,period,st.displayClock)):last;
  return {sport,scores,periods,now};
}
const fetchSummary=(path,eventId)=>espnFetch('https://site.api.espn.com/apis/site/v2/sports/'+path+'/summary?event='+eventId);

async function fetchTeamData(key){
  const {path,teamId}=TEAMS[key];
  const base='https://site.api.espn.com/apis/site/v2/sports/'+path;
  const isSoccer=path.startsWith('soccer');
  let liveGame=null;
  let schRes = getCachedSchedule(key);
  if(!schRes){
    if(isSoccer){
      const [sbBoard, teamInfo] = await Promise.all([
        espnFetch(base+'/scoreboard?dates='+(new Date().getFullYear())+'0101-'+(new Date().getFullYear())+'1231&limit=300').catch(()=>null),
        espnFetch(base+'/teams/'+teamId+'/schedule').catch(()=>null),
      ]);
      // Prefer the team-scoped schedule's own events — it isn't subject to the
      // league-wide scoreboard's limit=300 cap, which by late season can cut off
      // before Union's most recent games once every team's fixtures are counted.
      const teamEvents = teamInfo?.events||teamInfo?.team?.events;
      if(teamEvents?.length || sbBoard?.events){
        schRes = {
          season: teamInfo?.season||sbBoard?.leagues?.[0]?.season||{type:2},
          team:   teamInfo?.team||{id:teamId},
          events: teamEvents?.length ? teamEvents
            : sbBoard.events.filter(e=>e.competitions?.[0]?.competitors?.some(c=>String(c.team?.id)===String(teamId))),
        };
      }
    } else {
      schRes = await espnFetch(base+'/teams/'+teamId+'/schedule').catch(()=>null);
    }
    if(schRes) setCachedSchedule(key, schRes);
  }
  const sbRes=await espnFetch(base+'/scoreboard').catch(()=>null);
  // No answer is not the same as no games: without this the team reads as off-season.
  if(!schRes&&!sbRes) throw new Error('ESPN unreachable: '+key);
  const now=Date.now();
  const seasonType=schRes?.season?.type;
  const isOffseason=(typeof seasonType==='object'?seasonType?.type:seasonType)===4;
  const rawEvents=schRes?.events||schRes?.team?.events||[];
  const schedEvents=[...rawEvents].sort((a,b)=>new Date(a.date)-new Date(b.date));

  const recentGames=[];
  let lastCompleted=null, nextGame=null;
  for(const ev of schedEvents){
    const p=parseEvent(ev,teamId,path);
    if(!p) continue;
    if(p.completed){ lastCompleted=p; recentGames.push(p); }
    else if(!nextGame&&!p.completed){ if(p.dateMs>now-30*60*1000) nextGame=p; }
  }

  if(!nextGame){
    // The team-schedule endpoint sometimes stops at the end of the current
    // season type (e.g. preseason), or — as with MLS — just stalls on a stale
    // page of already-completed games, and omits the next one's opener even
    // though it's only days away. Used to backstop this with one dated-range
    // request ("dates=START-END"), but ESPN's scoreboard now 400s on that
    // range syntax for every league we've checked, so walk forward day-by-day
    // instead (a batch of days at a time, to keep this from being 20+ serial
    // round-trips), starting from a day early so a game ESPN still buckets
    // under today's (US) date isn't skipped by a UTC rollover.
    const spanDays = isOffseason ? 35 : 21;
    const BATCH_DAYS = 7;
    for(let start=-1; start<spanDays && !nextGame; start+=BATCH_DAYS){
      const offsets=[...Array(Math.min(BATCH_DAYS, spanDays-start))].map((_,i)=>start+i);
      const boards=await Promise.all(offsets.map(d=>{
        const dateStr=new Date(now+d*24*60*60*1000).toISOString().slice(0,10).replace(/-/g,'');
        return espnFetch(base+'/scoreboard?dates='+dateStr).catch(()=>null);
      }));
      for(const sb of boards){
        if(nextGame || !sb?.events) continue;
        const teamEvents=sb.events.filter(e=>e.competitions?.[0]?.competitors?.some(c=>String(c.team?.id)===String(teamId)));
        for(const ev of teamEvents.sort((a,b)=>new Date(a.date)-new Date(b.date))){
          const p = parseEvent(ev, teamId, path);
          if(p && !p.completed && p.dateMs > now - 30*60*1000){ nextGame = p; break; }
        }
      }
    }
  }
  // Walk dated scoreboards backwards when the schedule endpoint has nothing, and
  // ALSO when what it has is stale. A team schedule can keep returning results
  // that stop well short of the present (MLS in particular), in which case
  // lastCompleted is set but wrong — without this we'd show a weeks-old score and
  // never notice, since the live scoreboard only ever covers today.
  const staleBy = lastCompleted ? now-lastCompleted.dateMs : Infinity;
  if(!isOffseason && staleBy > 36*60*60*1000){
    const backGames=[];
    for(let daysBack=1; daysBack<=7; daysBack++){
      const dt=new Date(now-daysBack*24*60*60*1000);
      const dateStr=dt.toISOString().slice(0,10).replace(/-/g,'');
      const sb=await espnFetch(base+'/scoreboard?dates='+dateStr).catch(()=>null);
      if(!sb?.events) continue;
      for(const ev of sb.events){
        const p=parseEvent(ev,teamId,path);
        if(p&&p.completed&&(!lastCompleted||p.dateMs>lastCompleted.dateMs)) backGames.push(p);
      }
      // Scanning newest-first, so anything found on this pass already beats the
      // schedule's idea of the last game — no need to keep paying for fetches.
      if(backGames.length) break;
    }
    if(backGames.length){
      backGames.sort((a,b)=>a.dateMs-b.dateMs);
      for(const g of backGames){
        if(!recentGames.some(r=>r.dateMs===g.dateMs)) recentGames.push(g);
      }
      recentGames.sort((a,b)=>a.dateMs-b.dateMs);
      lastCompleted=backGames[backGames.length-1];
      try{ sessionStorage.removeItem('sched:'+key); }catch(e){}
    }
  }
  if(sbRes?.events){
    for(const ev of sbRes.events){
      const p=parseEvent(ev,teamId,path);
      if(p){ liveGame=p; if(p.featuredStatus==='live') break; }
    }
  }

  const sbCompleted=liveGame?.completed?liveGame:null;
  if(sbCompleted&&(!lastCompleted||sbCompleted.dateMs>lastCompleted.dateMs)){
    lastCompleted=sbCompleted;
    if(!recentGames.some(g=>g.dateMs===sbCompleted.dateMs)) recentGames.push(sbCompleted);
    try{ sessionStorage.removeItem('sched:'+key); }catch(e){}
    if(nextGame&&Math.abs(nextGame.dateMs-sbCompleted.dateMs)<2*60*60*1000) nextGame=null;
  }

  const activeLive=liveGame?.featuredStatus==='live'?liveGame:null;
  const nextGameDay=path==='football/nfl'&&nextGame&&isGameDayMorning(nextGame.dateMs);
  const nextIsClose=nextGame&&((nextGame.dateMs-now)<=2*60*60*1000||nextGameDay);
  const nextIsNear=nextGame&&(nextGame.dateMs-now)<=7*24*60*60*1000;

  const seasonTypeNum=typeof seasonType==='object'?seasonType?.type:seasonType;
  const isPlayoffSeason=seasonTypeNum===3;
  // "No next game scheduled" is only good evidence of elimination/missing the
  // playoffs once it's had a couple of days to be true. Two failure modes
  // otherwise: (1) a live game right now can be missed by the schedule
  // endpoint's own "upcoming" window (it only recognizes a game as "next"
  // within 30 min of first pitch/puck/etc — once well underway it falls out
  // of that window entirely) while the scoreboard clearly shows it in
  // progress; (2) between a completed playoff game and ESPN posting the next
  // one in the series (which can take a while if the day/time isn't fixed
  // until necessary), there's genuinely no "next game" yet even though the
  // series — and the team's season — is still alive.
  const recentEnoughToWait=!!lastCompleted&&(now-lastCompleted.dateMs<=48*60*60*1000);
  const isEliminated=!isOffseason&&isPlayoffSeason&&!nextGame&&!activeLive&&!!lastCompleted&&!recentEnoughToWait;
  const isRegularSeason=seasonTypeNum===2;
  const missedPlayoffs=!isOffseason&&isRegularSeason&&!nextGame&&!activeLive&&!!lastCompleted&&!recentEnoughToWait;
  const effectiveOffseason=isOffseason||isEliminated||missedPlayoffs;

  const featured=effectiveOffseason?null:
    activeLive?activeLive:
    nextIsClose?nextGame:
    lastCompleted?lastCompleted:
    nextIsNear?nextGame:null;
  const fs=effectiveOffseason?'offseason':
    !featured?'offseason':
    activeLive?'live':
    // parseEvent flags a pre-state game whose start time has passed as 'starting';
    // keep that rather than flattening it to 'upcoming', so the window between
    // scheduled kickoff and ESPN reporting the game live still shows a hero.
    nextIsClose&&nextGame?(nextGame.featuredStatus==='starting'?'starting':'upcoming'):
    lastCompleted?featured.featuredStatus:
    nextIsNear?'upcoming':
    'offseason';

  const showRecords=fs!=='offseason';
  const phiRecordFallback=lastCompleted?.phiRecord||null;
  const oppRecordFallback=(featured&&!featured.oppRecord&&featured.oppId&&fs!=='offseason')
    ?await fetchOppRecord(path,featured.oppId).catch(()=>null):null;
  const soccerPhiRecord=isSoccer?(mlsRecords[String(teamId)]||schRes?.team?.recordSummary||phiRecordFallback||null):null;
  const soccerOppRecord=isSoccer?(mlsRecords[featured?.oppId||'']||null):null;

  let streak=null, form=null;
  const allParsed=[...schedEvents].reverse().map(ev=>parseEvent(ev,teamId,path)).filter(p=>p?.completed);
  if(allParsed.length){
    const outcomes=allParsed.map(p=>p.phiScore>p.oppScore?'W':p.phiScore<p.oppScore?'L':'D');
    let count=1;
    for(let i=1;i<outcomes.length;i++){ if(outcomes[i]===outcomes[0]) count++; else break; }
    streak=outcomes[0]+count;
    form=outcomes.slice(0,5).reverse();   // oldest → most recent
  }

  let timeline=null;
  if(fs==='live'&&featured.eventId){
    timeline=await fetchSummary(path,featured.eventId).then(d=>parseTimeline(d,path,teamId)).catch(()=>null);
  }

  const completedDateMs=lastCompleted?.dateMs||0;
  const lastResult=lastCompleted?{
    opp:lastCompleted.oppAbbr, home:lastCompleted.isHome,
    phiScore:lastCompleted.phiScore, oppScore:lastCompleted.oppScore,
    date:fmtShort(lastCompleted.dateMs), dateMs:lastCompleted.dateMs,
  }:null;

  return {
    featuredStatus:fs,
    completedDateMs,
    teamRecord:showRecords?(soccerPhiRecord||featured?.phiRecord||phiRecordFallback||null):null,
    featured:featured?{
      isHome:    featured.isHome||false,
      oppAbbr:   featured.oppAbbr||'OPP',
      oppId:     featured.oppId||null,
      oppColor:  featured.oppColor||null,
      oppColorAlt: featured.oppColorAlt||null,
      oppLogo:   oppLogoUrl(path, featured.oppId||null, featured.oppAbbr||null),
      phiScore:  featured.phiScore,
      oppScore:  featured.oppScore,
      note:      featured.note,
      venue:     featured.venue||null,
      gameNote:  featured.gameNote||null,
      isPlayoff: featured.isPlayoff||false,
      seriesSummary: featured.seriesSummary||null,
      broadcast: featured.broadcast||null,
      situation: featured.situation||null,
      possession: featured.possession||null,
      phiHasBall: featured.phiHasBall||false,
      oppHasBall: featured.oppHasBall||false,
      isRedZone: featured.isRedZone||false,
      phiTimeouts: featured.phiTimeouts??null,
      oppTimeouts: featured.oppTimeouts??null,
      phiLeader: featured.phiLeader||null,
      oppLeader: featured.oppLeader||null,
      phiRecord: showRecords?(soccerPhiRecord||featured.phiRecord||phiRecordFallback||null):null,
      oppRecord: showRecords?(soccerOppRecord||featured.oppRecord||oppRecordFallback||null):null,
      timeline,
    }:null,
    lastResult,
    nextGame:nextGame&&fs!=='starting'&&fs!=='live'
      ?fmtNextShort(nextGame.dateMs,nextGame.isHome,nextGame.oppAbbr):null,
    nextGameIsPlayoff:!!(nextGame?.isPlayoff),
    nextGameToday:nextGame?new Date(nextGame.dateMs).toDateString()===new Date().toDateString():false,
    featuredDateMs:featured?.dateMs||0,
    nextGameDateMs:nextGame?.dateMs||0,
    streak:effectiveOffseason?null:streak,
    form:effectiveOffseason?null:form,
    standing:effectiveOffseason?null:(schRes?.team?.standingSummary||null),
    offseasonNote:fs==='offseason'?(nextGame&&!nextIsNear?(seasonTypeNum===1?'Preseason':'Season')+' opens '+new Date(nextGame.dateMs).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'}):nextSeasonNote(path)):null,
    isPreseason:!effectiveOffseason&&seasonTypeNum===1,
  };
}

// ── News ──
// Free RSS→JSON proxies, tried in order per feed. rss2json has started throwing
// Cloudflare challenges at times, so feedrapp (Google Feed API format) backs it up.
const RSS_PROXIES=[
  { url:f=>'https://api.rss2json.com/v1/api.json?rss_url='+encodeURIComponent(f)+'&_='+Math.floor(Date.now()/300000),
    items:d=>(d?.items||[]).map(i=>({title:i.title,link:i.link,pubDate:i.pubDate})) },
  { url:f=>'https://feedrapp.info/?num=5&q='+encodeURIComponent(f),
    items:d=>(d?.responseData?.feed?.entries||[]).map(i=>({title:i.title,link:i.link,pubDate:i.publishedDate})) },
];
let newsCache={items:[],byTeam:{},fetchedAt:0};
const NEWS_TTL=5*60*1000;
// rss2json gives "2026-10-21 03:30:05" (UTC, no zone); feedrapp gives full ISO.
function parseRssDate(str){ if(!str) return 0; const s=str.replace(' ','T'); return new Date(/Z|[+-]\d\d:?\d\d$/.test(s)?s:s+'Z').getTime()||0; }
function safeUrl(s){ try{ const u=new URL(s); return (u.protocol==='https:'||u.protocol==='http:') ? s : '#'; }catch(e){ return '#'; } }
function timeAgo(dateStr){
  const diff=Date.now()-parseRssDate(dateStr);
  if(diff<0||diff<60000) return 'just now';
  const mins=Math.floor(diff/60000);
  if(mins<60) return mins+'m ago';
  const hrs=Math.round(mins/60);
  if(hrs<24) return hrs+'h ago';
  return Math.floor(hrs/24)+'d ago';
}
let newsFailed=false;
function fetchWithTimeout(url,ms){
  const ac=new AbortController();
  const t=setTimeout(()=>ac.abort(),ms);
  return fetch(url,{signal:ac.signal}).finally(()=>clearTimeout(t));
}
async function fetchFeedItems(feedUrl){
  for(const p of RSS_PROXIES){
    const d=await fetchWithTimeout(p.url(feedUrl),9000).then(r=>r.ok?r.json():null).catch(()=>null);
    const items=p.items(d);
    if(items.length) return items;
  }
  return [];
}
async function fetchNews(){
  if(Date.now()-newsCache.fetchedAt<NEWS_TTL) return newsCache.items;
  try{
    const results=await Promise.all(NEWS_FEEDS.map(async feed=>{
      const items=await fetchFeedItems(feed.url);
      return items.slice(0,5).map(item=>({title:item.title?.trim(),link:item.link,pubDate:item.pubDate,team:feed.team,color:feed.color}));
    }));
    const allItems=results.flat().filter(i=>i.title&&i.pubDate).sort((a,b)=>parseRssDate(b.pubDate)-parseRssDate(a.pubDate));
    const byTeam={};
    allItems.forEach(item=>{ if(!byTeam[item.team]) byTeam[item.team]=[]; if(byTeam[item.team].length<4) byTeam[item.team].push(item); });
    const merged=allItems.slice(0,9);
    newsFailed=!merged.length;
    newsCache={items:merged,byTeam,fetchedAt:Date.now()};
    return merged;
  } catch(err){ console.warn('News fetch failed',err); newsFailed=true; return newsCache.items; }
}

// ── Snapshot cache (paint last known state instantly on cold open) ──
const SNAPSHOT_TTL=12*60*60*1000;
function saveSnapshot(sorted,newsItems,t){
  // The timeline is live-game state: never restore it from cache, or a cold open
  // can paint old plays under a new score for a beat.
  const clean=sorted.map(e=>e.data?.featured?.timeline
    ?{...e,data:{...e.data,featured:{...e.data.featured,timeline:null}}}
    :e);
  try{ localStorage.setItem('snapshot',JSON.stringify({ts:Date.now(),time:t,sorted:clean,newsItems})); }catch(e){}
}
function paintSnapshot(){
  try{
    const s=JSON.parse(localStorage.getItem('snapshot')||'null');
    if(!s||Date.now()-s.ts>SNAPSHOT_TTL||!s.sorted?.length) return false;
    // A cached snapshot can hold an 'upcoming' countdown hero whose game time has
    // since passed (by the time this repaints) — drop it back to a plain card so
    // we don't flash a stale hero right before the live fetch corrects it.
    const now=Date.now();
    s.sorted=s.sorted.map(e=>{
      if(e.data.featuredStatus==='upcoming'&&e.data.featuredDateMs&&e.data.featuredDateMs<now-30*60*1000){
        return {...e,data:{...e.data,featuredStatus:'final',featured:null}};
      }
      return e;
    });
    renderAll(s.sorted,s.newsItems||[]);
    hasPaint=true;
    setStatus('loading','Updated '+s.time);
    return true;
  }catch(e){ return false; }
}

let hasPaint=false, lastOkTime=null;
function daysUntil(ms){
  if(!ms) return null;
  const d=Math.ceil((ms-Date.now())/86400000);
  return d>0?d:null;
}

// Same calendar day as targetMs, local time, and no earlier than 6am.
function isGameDayMorning(targetMs){
  const now=new Date();
  return new Date(targetMs).toDateString()===now.toDateString() && now.getHours()>=6;
}
// NFL's weekly cadence means a 60-min pre-kickoff window barely registers as a
// countdown; football/nfl gets from 6am on kickoff day instead.
function heroWindowOk(featuredDateMs,path){
  const diff=featuredDateMs-Date.now();
  if(diff<=60*60*1000&&diff>-30*60*1000) return true;
  return path==='football/nfl'&&isGameDayMorning(featuredDateMs);
}
// ── Polling ──
// dashboard.js draws: it supplies renderAll(sorted,news) and setStatus(state,text).
let refreshTimeout=null, refreshAt=0, prevScores={};
function getRefreshInterval(scores){
  const vals=Object.values(scores);
  const now=Date.now();
  if(vals.some(s=>s.featuredStatus==='live'||s.featuredStatus==='starting')) return 30;
  const in15=now+15*60*1000, ago30=now-30*60*1000;
  if(vals.some(s=>s.nextGameDateMs>ago30&&s.nextGameDateMs<=in15)) return 30;
  const in60=now+60*60*1000;
  if(vals.some(s=>s.nextGameDateMs>now&&s.nextGameDateMs<=in60)) return 900;
  return 1800;
}

function refreshIn(secs){
  clearTimeout(refreshTimeout);
  refreshAt=Date.now()+secs*1000;
  refreshTimeout=setTimeout(fetchScores,secs*1000);
}

// ── Startup / recovery retry state ──
let firstLoadDone = false;
let startupRetryTimer = null;
let startupRetryCount = 0;
let lastFetchAt = 0;
const STARTUP_RETRY_DELAYS = [5, 15, 30, 60, 120];

function scheduleStartupRetry() {
  clearTimeout(startupRetryTimer);
  if (startupRetryCount >= STARTUP_RETRY_DELAYS.length) return;
  const secs = STARTUP_RETRY_DELAYS[startupRetryCount++];
  setStatus('loading', 'No connection — retrying in ' + secs + 's…');
  startupRetryTimer = setTimeout(() => fetchScores(), secs * 1000);
}

window.addEventListener('online', () => {
  if (!firstLoadDone) {
    clearTimeout(startupRetryTimer);
    startupRetryCount = 0;
    fetchScores();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { clearTimeout(refreshTimeout); return; }
  if (!firstLoadDone) {
    clearTimeout(startupRetryTimer);
    startupRetryCount = 0;
    fetchScores();
  } else if (Date.now() - lastFetchAt > 60000) fetchScores();
  else refreshIn(Math.max(1, (refreshAt - Date.now()) / 1000));
});

async function fetchScores(){
  if(Date.now()-mlsRecordsFetchedAt>MLS_RECORDS_TTL) fetchMlsRecords();
  lastFetchAt=Date.now();
  try{
    const [results,newsItems]=await Promise.all([
      Promise.allSettled(TEAM_ORDER.map(k=>fetchTeamData(k))),
      fetchNews(),
    ]);
    if(results.every(r=>r.status==='rejected')) throw results[0].reason;
    const scores={};
    TEAM_ORDER.forEach((k,i)=>{
      scores[k]=results[i].status==='fulfilled'
        ?results[i].value
        :{featuredStatus:'offseason',featured:null,lastResult:null,nextGame:null,completedDateMs:0,offseasonNote:'Scores aren’t loading',featuredDateMs:0,nextGameDateMs:0};
    });
    const hasRealData=newsItems.length>0||TEAM_ORDER.some(k=>scores[k].lastResult||scores[k].featured||scores[k].nextGame);
    if(!hasRealData){
      firstLoadDone=false;
      scheduleStartupRetry();
      return;
    }
    // 'upcoming' covers two different things: a near-term countdown to the next
    // game for a team that's already played this season (ranks with live/starting,
    // it's about to become a hero), and a season-opener countdown for a team with
    // no completed game yet (ranks with offseason, ordered by days-out below).
    const rank=(s,key)=>
      s.featuredStatus==='live'||s.featuredStatus==='starting' ? 0 :
      s.featuredStatus==='upcoming'                             ? (s.lastResult&&heroWindowOk(s.featuredDateMs,TEAMS[key].path)?1:2) :
      s.featuredStatus==='final'                                ? 2 : 3;
    // 'upcoming' teams beyond the hero window fall back to rank 2, tied
    // with finals — sorted below by completedDateMs/nextGameDateMs together.
    const sorted=TEAM_ORDER.map(k=>({key:k,data:scores[k]})).sort((a,b)=>{
      const ra=rank(a.data,a.key), rb=rank(b.data,b.key);
      if(ra!==rb) return ra-rb;
      if(ra===3) return (daysUntil(a.data.nextGameDateMs)??9999)-(daysUntil(b.data.nextGameDateMs)??9999);
      return (b.data.completedDateMs||0)-(a.data.completedDateMs||0);
    });
    renderAll(sorted,newsItems);
    hasPaint=true;

    // Motion on score change — pulse the live game whose score moved.
    TEAM_ORDER.forEach(k=>{
      const curr=scores[k]?.featured, prev=prevScores[k]?.featured;
      if(curr&&prev&&(curr.phiScore!==prev.phiScore||curr.oppScore!==prev.oppScore)){
        const el=document.getElementById('live-'+k);
        if(el){ el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
      }
    });
    prevScores=scores;
    const t=new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
    lastOkTime=t;
    setStatus('ok','Updated '+t);
    saveSnapshot(sorted,newsItems,t);
    firstLoadDone=true;
    clearTimeout(startupRetryTimer);
    refreshIn(getRefreshInterval(scores));
  } catch(err){
    console.error(err);
    if(!firstLoadDone){
      scheduleStartupRetry();
    } else {
      setStatus('error',lastOkTime?'Stale · '+lastOkTime:'Update failed');
      refreshIn(60);
    }
  }
}

if('serviceWorker' in navigator && location.protocol!=='file:')
  window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));

// Ask the active service worker what version it is, rather than keeping a second
// copy of the constant here or guessing from cache names (old caches linger
// during activation, so the list is not a reliable answer). Stays blank when no
// worker controls the page — file://, the previews, or a first load before
// install — which the CSS treats as "show nothing".
(function showVersion(){
  const el=document.getElementById('app-version');
  if(!el||!('serviceWorker' in navigator)) return;
  const ask=()=>{
    const sw=navigator.serviceWorker.controller;
    if(!sw) return;
    const ch=new MessageChannel();
    ch.port1.onmessage=ev=>{
      const v=ev.data?.version;
      if(v) el.textContent=v.replace('the-score-','');
    };
    sw.postMessage('version',[ch.port2]);
  };
  ask();
  // First visit installs the worker after this runs; it also changes on update.
  navigator.serviceWorker.addEventListener('controllerchange',ask);
})();
