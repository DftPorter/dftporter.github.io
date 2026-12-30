// Helpers used by every page. Loads first.
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=ms=>new Date(ms).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).replace(':00','');
async function espnFetch(url){
  const ctrl=new AbortController();
  const t=setTimeout(()=>ctrl.abort(),8000);
  try{
    const r=await fetch(url,{signal:ctrl.signal});
    if(!r.ok) throw new Error('ESPN '+r.status);
    return r.json();
  } finally{ clearTimeout(t); }
}

function pickTeamColor(team,useAlt){
  const lum=hex=>{
    const n=parseInt(hex,16);
    return (0.2126*((n>>16)&255)+0.7152*((n>>8)&255)+0.0722*(n&255))/255;
  };
  const ok=c=>{
    if(!c) return null;
    const h=String(c).replace('#','').trim();
    if(!/^[0-9a-f]{6}$/i.test(h)) return null;
    const l=lum(h);
    return (l>0.06&&l<0.9) ? '#'+h : null;
  };
  return useAlt ? ok(team?.alternateColor) : (ok(team?.color)||ok(team?.alternateColor)||null);
}

// ESPN's dark set is drawn for dark grounds; fall back to the standard mark.
function logo(url,alwaysDark){
  if(!url) return '';
  const dark=url.replace('/500/','/500-dark/');
  return '<picture><source srcset="'+esc(dark)+'"'+(alwaysDark?'':' media="(prefers-color-scheme: dark)"')+'>'
    +'<img src="'+esc(url)+'" alt="" onerror="this.previousElementSibling?.remove()"></picture>';
}

// ── Team color ──
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const hex=a=>'#'+a.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
function luminance(h){
  const [r,g,b]=rgb(h).map(v=>{ v/=255; return v<=.04045?v/12.92:((v+.055)/1.055)**2.4; });
  return .2126*r+.7152*g+.0722*b;
}
// Darken until white text clears 4.5:1.
function ground(h){ while(1.05/(luminance(h)+.05)<4.6) h=hex(rgb(h).map(v=>v*.94)); return h; }
// Same hue, moved toward the page's text color until it shows up on the page.
function ink(h,dark){
  const page=luminance(dark?'#101214':'#ffffff');
  const seen=x=>{ const l=luminance(x); return (Math.max(l,page)+.05)/(Math.min(l,page)+.05)>=3; };
  for(let i=0;i<40&&!seen(h);i++) h=hex(rgb(h).map(v=>dark?v+(255-v)*.06:v*.94));
  return h;
}
const apart=(a,b)=>Math.hypot(...rgb(a).map((v,i)=>v-rgb(b)[i]));
// Two similar colors would hide the split: try the opponent's second color, then darken.
function pair(ours,f){
  const a=ground(ours), picks=[f.oppColor,f.oppColorAlt].filter(Boolean).map(ground);
  const b=picks.find(c=>apart(a,c)>90);
  return [a,b||hex(rgb(picks[0]||'#3a3f45').map(v=>v*.45))];
}

// The live band: two teams on a diagonal split, clock over the seam.
// Colors come from --left and --right on the parent. Each side is
// {name, abbr, score, logo, small}.
function band(l,r,note,extra){
  const side=(t,o)=>'<div class="side"><b>'+(t.abbr?'<span class="full">'+esc(t.name)+'</span><span class="abbr">'+esc(t.abbr)+'</span>':esc(t.name))+'</b>'
    +'<span class="num'+(t.score<o.score?' behind':'')+'">'+t.score+'</span><small'+(t.ball?' class="ball"':'')+'>'+esc(t.small||'')+'</small></div>';
  const mark=(t,cls)=>'<div class="mark '+cls+'">'+logo(t.logo,true)+'</div>';
  const m=/^(\S+)\s+-\s+(.+)$/.exec(note);   // "4:12 - 4th"
  return '<div class="band">'+mark(l,'l')+mark(r,'r')+'<div class="score">'+side(l,r)
    +'<div class="plate">'+(m?'<span>'+esc(m[2])+'</span><b class="num">'+esc(m[1])+'</b>':'<b class="num words">'+esc(note)+'</b>')
      +(extra?'<span>'+esc(extra)+'</span>':'')+'</div>'
    +side(r,l)+'</div></div>';
}
