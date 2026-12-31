(function(){
'use strict';

/* =========================================================
   1. 상태 · 충돌 로직 (상수, 유틸, localStorage, 뷰 상태, 겹침 계산)
   ========================================================= */
const KEY='routine-cal-v1';
const DAYS=['월','화','수','목','금','토','일'];
const PCOL=['var(--p0)','var(--p1)','var(--p2)','var(--p3)','var(--p4)','var(--p5)'];
const uid=()=>Math.random().toString(36).slice(2,9);
const pad=n=>String(n).padStart(2,'0');
const toMin=t=>{const [h,m]=t.split(':').map(Number);return h*60+m};
const fromMin=m=>pad(Math.floor(m/60))+':'+pad(m%60);
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const wd=d=>(d.getDay()+6)%7; // 0=Mon
const overlap=(a1,a2,b1,b2)=>a1<b2&&b1<a2;
// 라벨 정규화(trim + 연속 공백 1개) 와 결정적 해시 (FNV-1a). 라벨별 색과 형제 블록 판정에 씀
const labelKey=s=>(s||'').trim().replace(/\s+/g,' ');
const hashStr=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0};

/* ---------- host bridge (다이나믹 아일랜드의 편집기 창) ---------- */
// 앱의 WebView2 안에서 열리면 window.chrome.webview 가 있다. 그때는 토큰·테마를 앱에서 받고 GIS 로그인은 아예 쓰지 않는다. 브라우저에서는 HOST=null 이고 전과 같다.
// 규약: 웹→앱 {id,name,payload}, 앱→웹 {id,ok,result|error} 또는 알림 {event,payload}.
// 부르는 것: getTheme, getWindow, closeWindow, getToken({rejected?}) → {accessToken}, login, saved, getOpenDate. 받는 알림: themeChanged, shown
const HOST=(()=>{
  const wv=window.chrome&&window.chrome.webview;if(!wv)return null;
  const wait=new Map(),subs={};let n=1;
  wv.addEventListener('message',e=>{const m=e.data;if(!m||typeof m!=='object')return;
    if(m.event){if(subs[m.event])subs[m.event](m.payload);return}
    const w=wait.get(m.id);if(!w)return;wait.delete(m.id);m.ok?w.res(m.result):w.rej(new Error(m.error||'알 수 없는 오류'))});
  return {call:(name,payload)=>new Promise((res,rej)=>{const id=n++;wait.set(id,{res,rej});wv.postMessage({id,name,payload:payload===undefined?null:payload})}),on:(name,fn)=>{subs[name]=fn}};
})();
let hostTheme=null; // 앱이 준 {vars, onDark, fontFamily}

let S=load();
function load(){
  try{const raw=localStorage.getItem(KEY);if(raw){const s=JSON.parse(raw);if(s&&s.pages&&s.events)return s;}}catch(e){}
  return {pages:[],events:[],settings:{defaultStart:'10:00',defaultDur:60}};
}
function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}}
// 테마: settings.theme = 'system' | 'light' | 'dark' (없으면 system). <html data-theme> 로 CSS 에 전달하고, 첫 렌더 전에 적용
// 앱 안에서는 이 설정 대신 아일랜드의 색을 쓴다: 토큰(--surface …)을 그대로 넣고, 편집기 토큰으로 옮기는 일은 styles.css 의 :root[data-host] 가 한다
function applyHostTheme(){
  const el=document.documentElement;el.setAttribute('data-host',el.getAttribute('data-host')||'1');el.setAttribute('data-theme',hostTheme&&!hostTheme.onDark?'light':'dark');
  if(!hostTheme)return;
  for(const k in hostTheme.vars||{})el.style.setProperty(k,hostTheme.vars[k]);
  const mt=hostTheme.material||{};el.style.setProperty('--noise',String((mt.noise||0)/100));el.style.setProperty('--edge',String((mt.edgeHighlight||0)/100));el.setAttribute('data-shadow',mt.shadowStyle==='bottom'?'bottom':'full');
  if(mt.noise){el.style.setProperty('--noise-tile',`url(${noiseTile()})`);el.style.setProperty('--noise-size',128/(devicePixelRatio||1)+'px')}
  const ac=hexToHsl(String((hostTheme.vars||{})['--accent']||''));el.style.setProperty('--accent-ink',ac&&ac[2]>.62?'#14181d':'#FFFFFF'); // 밝은 강조색 위의 글자
  if(hostTheme.fontFamily)el.style.setProperty('--font',`"${String(hostTheme.fontFamily).replace(/["\\]/g,'')}","Segoe UI Variable Text","Malgun Gothic",system-ui,sans-serif`);
}
let noiseUrl='';
function noiseTile(){ // 아일랜드의 노이즈(Material.cpp 의 DrawSurfaceNoise)와 같은 씨앗, 같은 무늬
  if(noiseUrl)return noiseUrl;const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d'),im=g.createImageData(128,128);
  for(let i=0,s=0x9E3779B9;i<im.data.length;i+=4){s=(s^s<<13)>>>0;s=(s^s>>>17)>>>0;s=(s^s<<5)>>>0;im.data[i]=im.data[i+1]=im.data[i+2]=s&1?255:0;im.data[i+3]=s>>>8&255}
  g.putImageData(im,0,0);return noiseUrl=c.toDataURL();
}
function applyTheme(){if(HOST){applyHostTheme();return}const t=S.settings.theme;if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t);else document.documentElement.removeAttribute('data-theme')}
applyTheme();
// 설정 기본값. 저장값에 없는 키는 기본값으로 읽는다(cfg). weekStart: 'mon'|'sun' (표시 순서만 바뀌고 데이터의 day 는 항상 0=월…6=일),
// dayStart/dayEnd: 주간 뷰·편집 그리드가 보여줄 시간 범위(시). 범위 밖 루틴은 잘려 보일 뿐 데이터는 그대로
const SETTINGS_DEFAULTS={defaultStart:'10:00',defaultDur:60,theme:'system',weekStart:'mon',dayStart:6,dayEnd:24,googleKeepLogin:true,routineAlpha:22,eventColor:0,hourHeight:'fit',notifyOn:false,notifyEventMin:10,notifyRoutineMin:5};
// notifyOn: 브라우저 알림 켬(권한이 granted 일 때만 실제 동작). notifyEventMin/notifyRoutineMin: 약속/루틴 시작 몇 분 전에 알릴지(0~1440)
// hourHeight: 'fit'(그리드 영역 높이 ÷ 표시 시간 수, 최소 32px) 또는 고정 px(24~80). 세 그리드(편집·주간·일간) 공통. CSS 변수 --px 로 적용
// routineAlpha: 일간·주간 루틴 블록과 편집 그리드 '다른 페이지 루틴'의 투명도(%). eventColor: 약속 색 팔레트(--e0..--e5) 인덱스
const cfg=k=>S.settings[k]===undefined?SETTINGS_DEFAULTS[k]:S.settings[k];
const dayOrder=()=>cfg('weekStart')==='sun'?[6,0,1,2,3,4,5]:[0,1,2,3,4,5,6]; // 요일 표시 순서
const dayPos=d=>dayOrder().indexOf(d);

const today=ymd(new Date());
const VIEW_KEY='routine-cal-view'; // 마지막 캘린더 뷰(day|week|month). UI 상태라 백업 데이터 키와 분리
const lastCalView=()=>{try{const v=localStorage.getItem(VIEW_KEY);return ['day','week','month'].includes(v)?v:'month'}catch(e){return 'month'}};
let view={type:lastCalView(),ym:today.slice(0,7),pageId:null,weekStart:weekStartOf(new Date()),day:today};
function setCalView(t){view.type=t;try{localStorage.setItem(VIEW_KEY,t)}catch(e){}render()}
// 접힌 띠 펼침 상태: 그 주/그 날/그 페이지(key)에서만 유지되고 다른 곳으로 가면 다시 접힌다
const expandFor=key=>{if(view.expand&&view.expand.key!==key)view.expand=null;return view.expand||{key,top:false,bottom:false}}; // 다른 주/날/페이지로 가면 접힌 상태로 초기화
function toggleExpand(key,side){const ex=expandFor(key);view.expand={key,top:ex.top,bottom:ex.bottom};view.expand[side]=!ex[side];render()}
// 설정의 주 시작 요일(월/일)에 맞춘, d 가 속한 주의 첫날
function weekStartOf(d){const x=new Date(d);const back=cfg('weekStart')==='sun'?x.getDay():wd(x);x.setDate(x.getDate()-back);x.setHours(0,0,0,0);return x}

/* ---------- backup (JSON 내보내기/가져오기) ---------- */
// 파일 형식: {version:1, exportedAt, pages, events, settings}. 가져올 때 version 과 각 레코드를 엄격히 검사하고,
// 알려진 필드만 복사한 새 객체를 돌려준다 (잘못된 파일은 기존 데이터를 건드리지 않음).
const BACKUP_VERSION=1;
const isId=s=>typeof s==='string'&&s.length>0&&s.length<=64;
const isTime=s=>{if(typeof s!=='string'||!/^\d{2}:\d{2}$/.test(s))return false;const [hh,mm]=s.split(':').map(Number);return mm<60&&hh*60+mm<=1440};
const isDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&ymd(parse(s))===s;
function validateBackup(obj){
  const fail=m=>({error:m});
  if(!obj||typeof obj!=='object'||Array.isArray(obj))return fail('최상위가 객체가 아니에요');
  if(obj.version!==BACKUP_VERSION)return fail(`지원하지 않는 버전이에요 (version: ${obj.version===undefined?'없음':JSON.stringify(obj.version)}, 필요: ${BACKUP_VERSION})`);
  if(!Array.isArray(obj.pages)||!Array.isArray(obj.events)||!obj.settings||typeof obj.settings!=='object')return fail('pages·events·settings 가 모두 있어야 해요');
  const uniq=(set,id,what)=>{if(set.has(id))throw new Error(`${what} id 중복: ${id}`);set.add(id)};
  try{
    const pids=new Set();
    const pages=obj.pages.map((p,i)=>{
      if(!p||typeof p!=='object'||!isId(p.id))throw new Error(`pages[${i}]: id 가 없어요`);
      uniq(pids,p.id,'페이지');
      if(!Array.isArray(p.items))throw new Error(`pages[${i}]: items 가 배열이 아니에요`);
      const iids=new Set();
      const items=p.items.map((it,j)=>{
        if(!it||typeof it!=='object'||!isId(it.id))throw new Error(`pages[${i}].items[${j}]: id 가 없어요`);
        uniq(iids,it.id,'루틴');
        if(!Number.isInteger(it.day)||it.day<0||it.day>6)throw new Error(`pages[${i}].items[${j}]: day 는 0~6 이어야 해요`);
        const start=it.start==null?'':it.start,end=it.end==null?'':it.end;
        if((start!==''&&!isTime(start))||(end!==''&&!isTime(end)))throw new Error(`pages[${i}].items[${j}]: 시간 형식은 HH:MM 이에요`);
        return {id:it.id,day:it.day,start,end,label:typeof it.label==='string'?it.label:''};
      });
      return {id:p.id,name:typeof p.name==='string'?p.name:'',color:Number.isInteger(p.color)?((p.color%PCOL.length)+PCOL.length)%PCOL.length:0,active:p.active===true,colorByLabel:p.colorByLabel===true,items};
    });
    const eids=new Set();
    const events=obj.events.map((ev,i)=>{
      if(!ev||typeof ev!=='object'||!isId(ev.id))throw new Error(`events[${i}]: id 가 없어요`);
      uniq(eids,ev.id,'약속');
      if(!isDate(ev.startDate)||!isDate(ev.endDate)||!isTime(ev.startTime)||!isTime(ev.endTime))throw new Error(`events[${i}]: 날짜(YYYY-MM-DD)·시간(HH:MM) 형식을 확인하세요`);
      const out={id:ev.id,title:typeof ev.title==='string'?ev.title:'',startDate:ev.startDate,endDate:ev.endDate,startTime:ev.startTime,endTime:ev.endTime};
      if(typeof ev.note==='string')out.note=ev.note; // 메모는 선택: 없는(예전) 파일은 그대로, 문자열이 아니면 버림
      return out;
    });
    const st=obj.settings;
    if(!isTime(st.defaultStart)||!(Number.isFinite(st.defaultDur)&&st.defaultDur>=5))throw new Error('settings: defaultStart(HH:MM)·defaultDur(5 이상) 를 확인하세요');
    const settings={defaultStart:st.defaultStart,defaultDur:st.defaultDur};
    if(['system','light','dark'].includes(st.theme))settings.theme=st.theme;
    if(st.weekStart!==undefined){if(!['mon','sun'].includes(st.weekStart))throw new Error('settings: weekStart 는 mon 또는 sun 이에요');settings.weekStart=st.weekStart}
    if(st.googleKeepLogin!==undefined){if(typeof st.googleKeepLogin!=='boolean')throw new Error('settings: googleKeepLogin 은 true/false 여야 해요');settings.googleKeepLogin=st.googleKeepLogin}
    if(st.routineAlpha!==undefined){if(!Number.isInteger(st.routineAlpha)||st.routineAlpha<5||st.routineAlpha>100)throw new Error('settings: routineAlpha 는 5~100 정수여야 해요');settings.routineAlpha=st.routineAlpha}
    if(st.eventColor!==undefined){if(!Number.isInteger(st.eventColor)||st.eventColor<0||st.eventColor>5)throw new Error('settings: eventColor 는 0~5 정수여야 해요');settings.eventColor=st.eventColor}
    if(st.hourHeight!==undefined){if(!(st.hourHeight==='fit'||(Number.isInteger(st.hourHeight)&&st.hourHeight>=24&&st.hourHeight<=80)))throw new Error("settings: hourHeight 는 'fit' 또는 24~80 정수여야 해요");settings.hourHeight=st.hourHeight}
    if(st.notifyOn!==undefined){if(typeof st.notifyOn!=='boolean')throw new Error('settings: notifyOn 은 true/false 여야 해요');settings.notifyOn=st.notifyOn}
    for(const k of ['notifyEventMin','notifyRoutineMin'])if(st[k]!==undefined){if(!Number.isInteger(st[k])||st[k]<0||st[k]>1440)throw new Error(`settings: ${k} 는 0~1440 정수여야 해요`);settings[k]=st[k]}
    if(st.dayStart!==undefined||st.dayEnd!==undefined){
      const a=st.dayStart===undefined?SETTINGS_DEFAULTS.dayStart:st.dayStart,b=st.dayEnd===undefined?SETTINGS_DEFAULTS.dayEnd:st.dayEnd;
      if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b>24||a>=b)throw new Error('settings: dayStart/dayEnd 는 0~24 정수이고 dayStart < dayEnd 여야 해요');
      if(st.dayStart!==undefined)settings.dayStart=a;if(st.dayEnd!==undefined)settings.dayEnd=b;
    }
    return {data:{pages,events,settings,exportedAt:typeof obj.exportedAt==='string'?obj.exportedAt:null}};
  }catch(e){return fail(e.message)}
}
// 합치기: id 기준 중복 제거. 같은 id 의 페이지는 기존 것을 두고 새 루틴만 추가, 약속도 새 id 만 추가. 설정은 유지
function mergeBackup(data){
  const byId=arr=>new Map(arr.map(x=>[x.id,x]));
  let addP=0,addI=0,addE=0,dup=0;
  const pmap=byId(S.pages);
  for(const p of data.pages){
    const cur=pmap.get(p.id);
    if(!cur){S.pages.push(p);addP++;addI+=p.items.length;continue}
    dup++;const imap=byId(cur.items);
    for(const it of p.items){if(imap.has(it.id)){dup++;continue}cur.items.push(it);addI++}
  }
  const emap=byId(S.events);
  for(const ev of data.events){if(emap.has(ev.id)){dup++;continue}S.events.push(ev);addE++}
  return {addP,addI,addE,dup};
}

/* ---------- google calendar (약속 저장소) ---------- */
// 서버 없이 브라우저에서 Google Identity Services(토큰 클라이언트) + Calendar API v3 를 직접 호출한다.
// 토큰은 G.token(메모리)에만 두고 절대 localStorage 에 쓰지 않는다 → 새로고침하면 다시 연결해야 한다.
// 스코프: calendar.events(필수. events.list/insert/patch/delete — 어느 캘린더든 ACL 이 허용하면 됨) + calendar.calendarlist.readonly(선택. 읽을 캘린더 목록
// users/me/calendarList 용. events 스코프로는 403 "insufficient authentication scopes"). 목록 권한이 없으면 primary 만 읽고 구글 탭에 "다시 연결 (권한 허용)".
// calendars.get 등 그 밖의 API 는 부르지 않는다
const GOOGLE_SCOPE='https://www.googleapis.com/auth/calendar.events';
const GOOGLE_SCOPE_LIST='https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const GOOGLE_SCOPE_FULL='https://www.googleapis.com/auth/calendar'; // 전체 권한은 둘 다 포함
const GOOGLE_SCOPE_READ='https://www.googleapis.com/auth/calendar.readonly'; // 읽기 전체 권한은 목록을 포함
const GOOGLE_SCOPES=GOOGLE_SCOPE+' '+GOOGLE_SCOPE_LIST; // 요청 스코프
// 루틴 페이지를 세부 캘린더로 올릴 때만 필요한 권한(앱이 만든 캘린더만 만들고 고친다). 처음 "올리기" 를 누를 때만 더 요청한다 → 안 쓰는 사람의 동의 화면과 조용한 재연결은 그대로
const GOOGLE_SCOPE_PAGES='https://www.googleapis.com/auth/calendar.app.created';
const CAL_API='https://www.googleapis.com/calendar/v3/';
const calEventsUrl=calId=>CAL_API+'calendars/'+encodeURIComponent(calId||'primary')+'/events';
const EV_BASE=calEventsUrl('primary'); // 약속 추가·로컬 옮기기는 항상 primary
const gEventUrl=(id,calId)=>calEventsUrl(calId)+'/'+encodeURIComponent(id); // 수정·삭제는 이벤트가 속한 캘린더로
// status: off | connecting | on | expired. needConsent: 토큰에 calendar.events 가 없었거나 API 가 scope 부족 403 을 줘서 미연결로 둔 상태 → 다음 수동 연결은 prompt:'consent' 로 동의 화면을 다시 띄운다
// canList: 토큰에 목록 스코프가 있는지. calendars: calendarList 항목 [{id,name,color,role,primary}] (없으면 null → primary 만 읽음). calCache: 캘린더 id → {ym, events} 캘린더별 캐시
const G={status:'off',token:null,expiresAt:0,email:'',events:[],anchor:null,loading:null,syncedAt:null,error:'',note:'',needConsent:false,canList:false,calendars:null,calNote:'',calCache:{},canPages:false,pageCals:{},titles:null,titlesLoading:false};
// canPages: 토큰에 GOOGLE_SCOPE_PAGES 가 있는지. pageCals: 루틴 페이지 id → 그 페이지로 만든 세부 캘린더 {id,name}. titles: 태그 추천이 배우는 예전 일정 [{title,colorId}] (메모리에만)
const GLINK_KEY='routine-cal-google-linked'; // "연결한 적 있음" 플래그만 저장 (토큰은 절대 저장하지 않음). 로드 시 조용한 재연결 시도의 근거
const GHINT_KEY='routine-cal-google-hint';   // 마지막으로 연결한 계정 이메일(토큰 아님). 재연결 때 GIS hint 로 넘겨 계정 선택 화면을 건너뛴다
const isLinked=()=>{try{return localStorage.getItem(GLINK_KEY)==='1'}catch(e){return false}};
const getHint=()=>{try{return localStorage.getItem(GHINT_KEY)||''}catch(e){return ''}};
const GCALS_KEY='routine-cal-google-cals';  // 읽을 캘린더 id 목록(JSON 배열). 계정에 묶인 값이라 백업 데이터 키와 분리. primary 는 항상 읽으므로 넣지 않아도 된다. 해제 시 삭제
const GCOLORS_KEY='routine-cal-google-calendar-colors'; // 캘린더별 색 {캘린더 id: 약속 팔레트 인덱스 0~5 | null}. null·없음 = 구글 기본색(calendarList backgroundColor). 체크를 해제해도 남고, 연결 해제 때만 삭제
const GPAGES_KEY='routine-cal-google-pages'; // 루틴 페이지 id → 마지막으로 올린 내용의 서명. "올린 뒤 바뀐 것이 있어요" 표시용일 뿐이고, 어느 캘린더인지는 캘린더 설명의 표식으로 찾는다. 해제 시 삭제
const setLinked=(on,email)=>{try{if(on){localStorage.setItem(GLINK_KEY,'1');if(email)localStorage.setItem(GHINT_KEY,email)}else{localStorage.removeItem(GLINK_KEY);localStorage.removeItem(GHINT_KEY);localStorage.removeItem(GCALS_KEY);localStorage.removeItem(GCOLORS_KEY);localStorage.removeItem(GPAGES_KEY)}}catch(e){}};
const getCalSel=()=>{try{const v=JSON.parse(localStorage.getItem(GCALS_KEY)||'null');return Array.isArray(v)?v.filter(x=>typeof x==='string'):null}catch(e){return null}};
const setCalSel=ids=>{try{localStorage.setItem(GCALS_KEY,JSON.stringify(ids))}catch(e){}};
const getCalColors=()=>{try{const v=JSON.parse(localStorage.getItem(GCOLORS_KEY)||'null');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch(e){return {}}};
const setCalColor=(id,idx)=>{const m=getCalColors();if(idx===null)delete m[id];else m[id]=idx;try{localStorage.setItem(GCOLORS_KEY,JSON.stringify(m))}catch(e){}};
const glog=(...a)=>{try{console.info('[gcal]',...a)}catch(e){}}; // 연결 흐름 추적용 콘솔 로그 (호출 여부·순서·응답 error 값)
const googleClientId=()=>window.GOOGLE_CLIENT_ID||''; // config.js 의 var GOOGLE_CLIENT_ID
let onGoogleChange=null; // 설정 모달 구글 탭이 열려 있으면 패널 다시 그리기
const notifyGoogle=()=>{render();if(onGoogleChange)onGoogleChange()};
let gisPromise=null;
function loadGis(){ // GIS 스크립트는 연결을 시도할 때만 로드 (미연결 상태에선 외부 요청 없음)
  if(window.google&&google.accounts&&google.accounts.oauth2)return Promise.resolve();
  if(!gisPromise)gisPromise=new Promise((res,rej)=>{const el=document.createElement('script');el.src='https://accounts.google.com/gsi/client';el.async=true;el.defer=true;el.onload=()=>res();el.onerror=()=>{gisPromise=null;rej(new Error('Google 스크립트를 불러오지 못했어요'))};document.head.appendChild(el)});
  return gisPromise;
}
async function googleConnect(opts){
  if(HOST)return hostConnect(opts);
  // silent: 페이지 로드 시 자동 재연결. prompt:'none' 으로 어떤 UI(계정 선택·동의 팝업)도 띄우지 않고, 실패하면 미연결(expired) + "다시 연결" 버튼만 보여준다.
  // 수동 연결은 prompt:'' (이미 동의한 계정이면 UI 없이, 아니면 동의 화면). 둘 다 마지막 계정 이메일을 hint 로 넘겨 계정 선택 화면을 건너뛴다
  // 스코프 부족으로 미연결이 된 뒤(needConsent)의 수동 연결과 opts.consent(구글 탭 "다시 연결 (권한 허용)": 목록 스코프 추가 동의)는 prompt:'consent' 로 동의 화면을 반드시 다시 띄운다
  const silent=!!(opts&&opts.silent);const consent=!!(opts&&opts.consent)||G.needConsent;
  if(!googleClientId()){if(!silent)toast('config.js 에 GOOGLE_CLIENT_ID 가 없어요');return}
  if(G.status==='connecting'){glog('connect ignored: already connecting');return}
  const prev=G.status;
  const hint=getHint();
  glog(silent?'auto-reconnect: start':'connect: start',{prevStatus:prev,keepLogin:cfg('googleKeepLogin'),linked:isLinked(),hint:hint||null,needConsent:G.needConsent,gisLoaded:!!(window.google&&google.accounts&&google.accounts.oauth2)});
  G.status='connecting';G.error='';if(onGoogleChange)onGoogleChange();
  try{
    await loadGis();
    const req=Object.assign({prompt:silent?'none':consent?'consent':''},hint?{hint}:{});
    glog('GIS ready → requestAccessToken',req);
    const tok=await new Promise((res,rej)=>{
      const tc=google.accounts.oauth2.initTokenClient({client_id:googleClientId(),scope:GOOGLE_SCOPES+(opts&&opts.pages?' '+GOOGLE_SCOPE_PAGES:''),
        callback:r=>{
          glog('token callback',r&&r.error?{error:r.error,error_description:r.error_description||null,error_subtype:r.error_subtype||null}:{ok:true,scope:r&&r.scope,expires_in:r&&r.expires_in});
          r&&r.access_token?res(r):rej(new Error(r&&r.error?String(r.error):'연결이 취소됐어요'));
        },
        error_callback:e=>{
          glog('token error_callback',{type:e&&e.type,message:e&&e.message});
          rej(new Error(e&&e.type==='popup_closed'?'연결 창이 닫혔어요':e&&e.type==='popup_failed_to_open'?'브라우저가 팝업을 막았어요':(e&&e.message)||(e&&e.type)||'연결에 실패했어요'));
        }});
      tc.requestAccessToken(req);
    });
    // 토큰 응답의 scope 검사: 동의 화면에서 체크를 풀었거나 예전(readonly) 동의만 있으면 calendar.events 가 없다 → 토큰을 버리고 미연결 + 재동의 안내
    if(!hasEventsScope(tok.scope)){
      glog(silent?'auto-reconnect: scope insufficient':'connect: scope insufficient',{scope:tok.scope||null});
      throw Object.assign(new Error('"Google 캘린더 일정 보기·수정" 권한이 허용되지 않았어요'),{scopeInsufficient:true});
    }
    G.token=tok.access_token;G.expiresAt=Date.now()+(Number(tok.expires_in)||3600)*1000;G.status='on';G.note='';G.needConsent=false;
    G.canList=hasListScope(tok.scope);G.canPages=hasPagesScope(tok.scope);G.calCache={};G.titles=null;
    G.email=await fetchGoogleEmail();G.anchor=null;G.events=[];setLinked(true,G.email);
    await loadCalendarList(); // 실패해도 연결은 유지(primary 만 읽음)
    glog(silent?'auto-reconnect: ok':'connect: ok',{email:G.email,canList:G.canList,calendars:G.calendars?G.calendars.length:null});
    toast(silent?`Google 다시 연결됨: ${G.email}`:`Google 연결됨: ${G.email}`);
  }catch(e){
    const msg=e&&e.message?e.message:String(e);
    glog(silent?'auto-reconnect: failed':'connect: failed',msg);
    if(e&&e.scopeInsufficient)googleNeedConsent(); // gapiCall 의 scope 부족 403 은 이미 googleNeedConsent 를 거쳤다
    if(G.needConsent){
      // 권한이 부족해 미연결로 둔다. 안내(G.note)는 googleNeedConsent 가 썼고, 탭의 "다시 연결 (권한 허용)" 이 prompt:'consent' 로 이어진다
      G.token=null;G.status='expired';G.error=(silent||(e&&(e.scopeInsufficient||e.status===403)))?'':msg;if(!silent)toast('Google 연결 실패: '+msg); // 권한 부족 자체는 note 로 충분, 그 외(창 닫힘 등)만 error 로도 표시
    }else if(silent&&!G.token){
      // 자동 팝업으로 넘어가지 않는다. 미연결로 두고 탭에서 "다시 연결" 만 제공
      G.status='expired';G.error='';
      G.note=`이전에 연결한 기록이 있어 조용히 다시 연결하려 했지만 실패했어요 (${msg}). 다시 연결을 누르세요. Chrome 이 서드파티 쿠키나 팝업을 막고 있으면 아래 안내대로 허용한 뒤 새로고침하면 자동으로 이어져요.`;
    }else{
      G.status=G.token?'on':(prev==='expired'?'expired':'off');G.error=msg;toast('Google 연결 실패: '+msg);
    }
  }
  notifyGoogle();
}
// 앱 안: 로그인 화면 없이 앱의 access token 을 받아 쓴다. 토큰의 갱신도 앱이 한다(refresh token 은 받지 않는다). 받은 토큰은 5분만 믿고 다시 물어본다
const HOST_TOKEN_MS=5*60*1000;
const HOST_ERR={'no-client':'아일랜드에 구글 설정 파일(google.json)이 없어요.','no-login':'아일랜드가 아직 구글에 연결되지 않았어요. "구글 연결" 을 누르면 브라우저에서 한 번만 승인하면 돼요.','revoked':'구글 연결이 풀렸어요. "구글 연결" 을 눌러 다시 승인하세요.','network':'구글에 닿지 못했어요. 인터넷 연결을 확인하세요.'};
const hostErr=e=>HOST_ERR[e&&e.message]||(e&&e.message)||String(e);
async function hostToken(rejected){const r=await HOST.call('getToken',rejected?{rejected}:{});G.token=r.accessToken;G.expiresAt=Date.now()+HOST_TOKEN_MS}
async function hostConnect(opts){
  if(G.status==='connecting')return;
  const silent=!!(opts&&opts.silent);
  G.status='connecting';G.error='';if(onGoogleChange)onGoogleChange();
  try{
    await hostToken();
    G.status='on';G.note='';G.needConsent=false;G.canList=true;G.canPages=true;G.calCache={};G.titles=null;
    G.email=await fetchGoogleEmail();G.anchor=null;G.events=[];
    await loadCalendarList();
  }catch(e){
    G.token=null;G.status='expired';
    if(!G.needConsent)G.note=hostErr(e);
    if(!silent)toast(G.note);
  }
  notifyGoogle();
}
let hostSavedT=null;
function hostSaved(){if(!HOST)return;clearTimeout(hostSavedT);hostSavedT=setTimeout(()=>HOST.call('saved').catch(()=>{}),250)} // 연달아 쓰면(루틴 올리기) 마지막에 한 번만
function googleAutoReconnect(){ // 페이지 로드 시: '로그인 유지' 가 켜져 있고 연결 플래그가 있으면 prompt:'none' 으로 조용히 재연결 시도 (UI 없음)
  const why=!googleClientId()?'no client id':!cfg('googleKeepLogin')?'keep-login off':!isLinked()?'not linked before':null;
  if(why){glog('auto-reconnect: skipped',why);return} // 로그인 유지를 끄면 새로고침 시 미연결
  googleConnect({silent:true});
}
function googleDisconnect(){
  const t=G.token;
  if(t&&window.google&&google.accounts&&google.accounts.oauth2)try{google.accounts.oauth2.revoke(t,()=>{})}catch(e){}
  G.token=null;G.status='off';G.email='';G.events=[];G.anchor=null;G.loading=null;G.syncedAt=null;G.error='';G.note='';G.needConsent=false;
  G.canList=false;G.canPages=false;G.calendars=null;G.pageCals={};G.titles=null;G.calNote='';G.calCache={};setLinked(false);
  toast('Google 연결을 해제했어요. 로컬 데이터는 그대로예요.');notifyGoogle();
}
function hostLost(e){googleExpire();G.note=hostErr(e);notifyGoogle()}
function googleExpire(){G.token=null;G.status='expired';G.events=[];G.anchor=null;G.loading=null;G.calCache={};G.note='토큰이 만료됐어요. 다시 연결하면 이어서 볼 수 있어요.';notifyGoogle()}
// 토큰 응답의 scope(공백 구분 목록)에 calendar.events(또는 이를 포함하는 calendar 전체 권한)가 있는지. scope 가 아예 없는 응답은 판단 불가 → 통과시키고 API 403 으로 잡는다
const scopeList=scope=>String(scope||'').split(/\s+/).filter(Boolean);
const hasEventsScope=scope=>{const l=scopeList(scope);return !l.length||l.includes(GOOGLE_SCOPE)||l.includes(GOOGLE_SCOPE_FULL)};
// 목록 스코프(calendarlist.readonly, 또는 이를 포함하는 calendar / calendar.readonly). scope 없는 응답은 일단 시도하고 403 이면 없음으로 본다
const hasListScope=scope=>{const l=scopeList(scope);return !l.length||l.includes(GOOGLE_SCOPE_LIST)||l.includes(GOOGLE_SCOPE_FULL)||l.includes(GOOGLE_SCOPE_READ)};
const hasPagesScope=scope=>{const l=scopeList(scope);return !l.length||l.includes(GOOGLE_SCOPE_PAGES)||l.includes(GOOGLE_SCOPE_FULL)};
// 403 응답이 "토큰 scope 부족" 인지 (Calendar API: message "Request had insufficient authentication scopes.", errors[].reason insufficientPermissions,
// details[].reason ACCESS_TOKEN_SCOPE_INSUFFICIENT). 캘린더 ACL·할당량 같은 다른 403 과 구분한다
function isScopeError(j,msg){
  const e=j&&j.error;if(!e)return /insufficient authentication scopes/i.test(msg);
  return /insufficient authentication scopes/i.test(e.message||msg)||(e.errors||[]).some(x=>x&&x.reason==='insufficientPermissions')||(e.details||[]).some(d=>d&&d.reason==='ACCESS_TOKEN_SCOPE_INSUFFICIENT');
}
// 권한 부족: 토큰을 버리고 미연결(expired)로 둔다. 연결 플래그는 유지해 탭에 "다시 연결 (권한 허용)" 을 보여주고, 그 연결은 prompt:'consent' 로 동의 화면을 다시 띄운다
function googleNeedConsent(){
  G.token=null;G.status='expired';G.events=[];G.anchor=null;G.loading=null;G.syncedAt=null;G.needConsent=true;G.error='';G.calendars=null;G.calCache={};
  G.note='Google 캘린더 일정 권한이 허용되지 않아 연결하지 않았어요. "다시 연결 (권한 허용)" 을 누르고 동의 화면에서 "Google 캘린더의 일정 보기·수정" 을 체크하세요.';
}
// 계정 이메일: primary 캘린더의 제목(summary)은 계정 이메일이다. calendars.get 은 calendar.events 스코프로 403 이므로
// 같은 스코프로 허용되는 events.list 응답에 실려 오는 캘린더 summary 를 쓴다(fields 로 summary 만, 이벤트는 1개만 요청)
async function fetchGoogleEmail(){
  const j=await gapiFetch(EV_BASE+'?maxResults=1&fields=summary');
  const s=(j&&j.summary)||'';return /@/.test(s)?s:'';
}
// Calendar API 호출. 401 → 만료 처리(재연결 유도), 403 중 scope 부족 → googleNeedConsent(미연결 + 재동의 안내), 그 외 실패 → "상태코드 메시지" 에러
// opts.optionalScope: 선택 스코프(캘린더 목록)용 호출 — scope 부족 403 이어도 연결은 끊지 않고 에러만 던진다
async function gapiCall(method,url,body,opts){
  if(!G.token)throw new Error('연결되지 않았어요');
  if(HOST&&Date.now()>G.expiresAt){try{await hostToken()}catch(e){if(e.message!=='network')hostLost(e);throw new Error(hostErr(e))}}
  if(Date.now()>G.expiresAt){googleExpire();throw new Error('토큰이 만료됐어요. 다시 연결하세요')}
  const r=await fetch(url,{method,headers:{Authorization:'Bearer '+G.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  if(r.status===401&&HOST&&!(opts&&opts.retried)){ // 거절된 토큰을 앱에 알려 새로 받고 한 번만 다시
    try{await hostToken(G.token)}catch(e){if(e.message!=='network')hostLost(e);throw new Error(hostErr(e))}
    return gapiCall(method,url,body,{...opts,retried:true});
  }
  if(r.status===401){googleExpire();throw Object.assign(new Error('401 토큰이 만료됐어요. 다시 연결하세요'),{status:401})}
  if(r.ok&&method!=='GET')hostSaved();
  if(r.status===204)return null;
  let j=null;try{j=await r.json()}catch(e){}
  if(!r.ok){
    const msg=(j&&j.error&&j.error.message)||r.statusText||'오류';
    if(r.status===403&&isScopeError(j,msg)&&!(opts&&opts.optionalScope)){glog('403 scope insufficient',{method,url});googleNeedConsent();notifyGoogle()}
    throw Object.assign(new Error(`${r.status} ${msg}`),{status:r.status});
  }
  return j;
}
const gapiFetch=url=>gapiCall('GET',url);
// 읽을 캘린더 목록 (users/me/calendarList). 목록 스코프가 없거나 실패하면 G.calendars=null → primary 별칭 하나만 읽는다. 연결은 유지
async function loadCalendarList(){
  G.calendars=null;G.pageCals={};G.calNote='';
  if(!G.canList){G.calNote='캘린더 목록 권한이 없어 기본 캘린더만 읽어요. 다시 연결해서 "캘린더 목록 보기" 를 허용하면 공유받은 캘린더도 고를 수 있어요.';return}
  try{
    const j=await gapiCall('GET',CAL_API+'users/me/calendarList?maxResults=250&fields=items(id,summary,summaryOverride,description,backgroundColor,accessRole,primary)',null,{optionalScope:true});
    // 이 앱이 루틴 페이지로 만든 캘린더는 읽을 캘린더에서 뺀다: 같은 루틴이 이미 페이지로 그려지므로 두 번 보인다
    const items=(j&&j.items||[]);G.pageCals={};
    for(const c of items){const pid=pageIdOf(c.description);if(pid&&c.accessRole==='owner'&&!G.pageCals[pid])G.pageCals[pid]={id:c.id,name:c.summary||''}}
    const mine=new Set(Object.values(G.pageCals).map(c=>c.id));
    const list=items.filter(c=>!mine.has(c.id)).map(c=>({id:c.id,name:c.summaryOverride||c.summary||c.id,color:c.backgroundColor||'',role:c.accessRole||'reader',primary:!!c.primary}));
    list.sort((a,b)=>(b.primary?1:0)-(a.primary?1:0)||a.name.localeCompare(b.name));
    if(!list.some(c=>c.primary))list.unshift({id:'primary',name:'기본',color:'',role:'owner',primary:true});
    G.calendars=list;
  }catch(e){
    if(e&&e.status===403)G.canList=false;
    G.calNote='캘린더 목록을 불러오지 못했어요: '+(e&&e.message?e.message:String(e))+(e&&e.status===403?' — 다시 연결해서 "캘린더 목록 보기" 를 허용하세요.':'')+' 기본 캘린더만 읽어요.';
  }
}
const PRIMARY_ONLY={id:'primary',name:'',color:'',role:'owner',primary:true};
const primaryId=()=>{const p=G.calendars&&G.calendars.find(c=>c.primary);return p?p.id:'primary'};
const isReadOnlyCal=c=>/^(reader|freeBusyReader)$/.test((c&&c.role)||''); // 읽기 권한뿐인 공유 캘린더: 수정·삭제·드래그 불가
// 읽을 캘린더: 목록이 있으면 primary(항상) + 체크한(목록에 있는) 캘린더, 목록이 없으면 primary 별칭 하나
function readCalendars(){
  if(!G.calendars)return [PRIMARY_ONLY];
  const sel=new Set(getCalSel()||[]);
  return G.calendars.filter(c=>c.primary||sel.has(c.id));
}
// 캐시 무효화: 쓰기 뒤 그 캘린더만(id 없으면 전부) 다시 읽게 한다
function invalidateGoogle(calId){if(calId)delete G.calCache[calId];else G.calCache={};G.anchor=null}
// 드래그 PATCH 응답으로 캐시와 화면 목록의 그 이벤트 조각을 갈아끼운다 (재조회 없음)
function replaceGoogleEvent(ev,pieces){const c=G.calCache[ev.cal?ev.cal.id:primaryId()];if(c)c.events=c.events.filter(x=>x.gid!==ev.gid).concat(pieces);G.events=G.events.filter(x=>x.gid!==ev.gid).concat(pieces)}
function assembleGoogleEvents(ym){G.events=[].concat(...readCalendars().map(c=>{const k=G.calCache[c.id];return k&&k.ym===ym?k.events:[]}));G.anchor=ym}
// 표시 중인 달(ym) ±1개월 범위를 읽을 캘린더마다 병렬로 가져온다. 캐시는 캘린더별(G.calCache)이라 체크 해제·재체크는 재조회 없이 조립만 하고,
// 달이 바뀌거나 새로 체크한 캘린더만 조회한다. 끝나면 다시 그린다
function ensureGoogleEvents(ym){
  if(G.status!=='on')return;
  const missing=readCalendars().filter(c=>!(G.calCache[c.id]&&G.calCache[c.id].ym===ym));
  if(!missing.length){if(G.anchor!==ym)assembleGoogleEvents(ym);return}
  const key=ym+'|'+missing.map(c=>c.id).join(',');
  if(G.loading===key)return;
  G.loading=key;
  const [y,m]=ym.split('-').map(Number);
  const from=new Date(y,m-2,1),to=new Date(y,m+1,1); // [전달 1일, 다다음달 1일)
  Promise.all(missing.map(c=>fetchGoogleEvents(c,from,to).then(evs=>{G.calCache[c.id]={ym,events:evs}})))
    .then(()=>{if(G.loading!==key)return;G.loading=null;assembleGoogleEvents(ym);G.syncedAt=new Date();notifyGoogle()})
    .catch(e=>{if(G.loading===key)G.loading=null;G.error=e&&e.message?e.message:String(e);if(G.status==='on')toast('구글 캘린더 조회 실패: '+G.error);else if(G.status==='expired')toast(G.error);if(onGoogleChange)onGoogleChange()});
}
async function fetchGoogleEvents(cal,from,to){
  const out=[];let pageToken='';
  do{
    const u=new URL(calEventsUrl(cal.id));
    u.searchParams.set('timeMin',from.toISOString());u.searchParams.set('timeMax',to.toISOString());
    u.searchParams.set('singleEvents','true');u.searchParams.set('orderBy','startTime');u.searchParams.set('maxResults','2500');
    if(pageToken)u.searchParams.set('pageToken',pageToken);
    const j=await gapiFetch(u.toString());
    for(const it of j.items||[])out.push(...toLocalEvents(it,cal));
    pageToken=j.nextPageToken||'';
  }while(pageToken);
  return out;
}
// 구글 이벤트 → 화면용 조각들 ({id,title,startDate,endDate,startTime,endTime} + google:true, gid, raw, allDay, recurring).
// 종일은 한 조각(범위), end.date 는 exclusive 라 하루 뺀다. 여러 날에 걸친 시간 이벤트는 날짜별 조각(첫날 start~24:00, 중간 00:00~24:00, 마지막 00:00~end)
// 으로 나눠 표시하고, 편집은 raw 의 실제 시작·끝으로 한다. cancelled 는 버린다
function toLocalEvents(it,cal){ // cal: 이 이벤트가 속한 캘린더 항목({id,name,role,primary}, 수정·삭제 URL 과 툴팁에 씀)
  if(!it||it.status==='cancelled')return [];
  const base={gid:it.id,title:it.summary||'(제목 없음)',note:it.description||'',google:true,raw:it,recurring:!!it.recurringEventId,link:it.htmlLink||'',cal:cal||null};
  if(it.start&&it.start.date){
    const e=parse((it.end&&it.end.date)||it.start.date);e.setDate(e.getDate()-1);
    const endDate=ymd(e)<it.start.date?it.start.date:ymd(e);
    return [{...base,id:'g:'+it.id,allDay:true,startDate:it.start.date,endDate,startTime:'00:00',endTime:'24:00'}];
  }
  if(!(it.start&&it.start.dateTime))return [];
  const s=new Date(it.start.dateTime),e=new Date((it.end&&it.end.dateTime)||it.start.dateTime);
  const sd=ymd(s),ed=ymd(e),sm=s.getHours()*60+s.getMinutes(),em=e.getHours()*60+e.getMinutes();
  if(ed===sd)return [{...base,id:'g:'+it.id,allDay:false,startDate:sd,endDate:sd,startTime:fromMin(sm),endTime:fromMin(Math.max(em,sm+1))}];
  const out=[];const d=new Date(s.getFullYear(),s.getMonth(),s.getDate());
  for(let i=0;i<62;i++){const k=ymd(d);if(k>ed)break;const st=k===sd?sm:0,en=k===ed?em:1440;
    if(en>st)out.push({...base,id:'g:'+it.id+':'+k,allDay:false,startDate:k,endDate:k,startTime:fromMin(st),endTime:fromMin(en),seg:k===sd?'head':k===ed?'tail':'mid'});d.setDate(d.getDate()+1)}
  return out;
}
// 편집 폼 초기값: 구글 이벤트의 실제 시작·끝. <input type=time> 은 24:00 을 못 보여주므로 종일은 00:00~23:59 로, 자정에 끝나면 다음날 00:00 으로 표기(저장 시 같은 시각)
function draftFromGoogle(it){
  if(it.start&&it.start.date){const e=parse((it.end&&it.end.date)||it.start.date);e.setDate(e.getDate()-1);
    return {title:it.summary||'',note:it.description||'',startDate:it.start.date,endDate:ymd(e)<it.start.date?it.start.date:ymd(e),startTime:'00:00',endTime:'23:59',allDay:true}}
  const s=new Date(it.start.dateTime),e=new Date((it.end&&it.end.dateTime)||it.start.dateTime);
  return {title:it.summary||'',note:it.description||'',startDate:ymd(s),endDate:ymd(e),startTime:fromMin(s.getHours()*60+s.getMinutes()),endTime:fromMin(e.getHours()*60+e.getMinutes()),allDay:false};
}
// 폼 값 → Calendar API 본문. 종일(00:00~23:59 그대로 둔 종일 이벤트)은 date, 아니면 dateTime(시작일+시작시간 ~ 종료일+끝시간, 연속 구간)
function toGoogleBody(d){
  if(d.allDay&&d.startTime==='00:00'&&d.endTime==='23:59'){const e=parse(d.endDate);e.setDate(e.getDate()+1);return {summary:d.title,description:d.note||'',start:{date:d.startDate},end:{date:ymd(e)}}}
  const tz=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const iso=(date,time)=>{const x=parse(date);x.setMinutes(toMin(time));return x.toISOString()}; // '24:00' 은 다음날 00:00
  return {summary:d.title,description:d.note||'',start:{dateTime:iso(d.startDate,d.startTime),timeZone:tz},end:{dateTime:iso(d.endDate,d.endTime),timeZone:tz}}; // description = 폼의 메모(여러 줄 그대로)
}
// 로컬(임시) 약속을 구글로 옮긴다. 로컬의 "여러 날 같은 시간" 의미를 지키려고 날짜마다 이벤트 하나씩 만든다. 성공한 것만 로컬에서 지운다
async function migrateLocalEvents(){
  if(G.status!=='on'){toast('먼저 Google 에 연결하세요');return}
  let moved=0,failed=null;
  for(const ev of [...S.events]){
    try{
      let d=parse(ev.startDate),e=parse(ev.endDate);if(e<d)e=new Date(d);
      for(;d<=e;d.setDate(d.getDate()+1)){const k=ymd(d);await gapiCall('POST',EV_BASE,toGoogleBody({title:ev.title,note:ev.note,startDate:k,endDate:k,startTime:ev.startTime,endTime:ev.endTime}))}
      S.events=S.events.filter(x=>x.id!==ev.id);save();moved++;
    }catch(e){failed=e&&e.message?e.message:String(e);break}
  }
  invalidateGoogle(primaryId());
  toast(failed?`로컬 약속 ${moved}개를 옮긴 뒤 실패했어요: ${failed}`:`로컬 약속 ${moved}개를 구글 캘린더로 옮겼어요`);
  notifyGoogle();
}

/* ---------- 루틴 페이지 → 구글 세부 캘린더 ---------- */
// 페이지 하나 = 세부 캘린더 하나, 루틴 하나 = 매주 반복 일정 하나. 어느 캘린더가 어느 페이지의 것인지는 캘린더 설명의 표식(PAGE_MARK+페이지 id)으로 찾는다
// → 다른 기기에서 백업을 가져와 다시 올려도 같은 캘린더를 덮어쓴다. 일정에는 extendedProperties.private 의 rcItem(루틴 id)·rcSig(내용 서명)를 적어 바뀐 것만 고친다.
// 표식이 없는 일정(그 캘린더에 손으로 넣은 것)은 건드리지 않는다
const PAGE_MARK='routine-calendar-page:';
const PAGE_MARK_RE=/routine-calendar-page:([\w%.!~*'()-]+)/; // id 는 encodeURIComponent 로 적는다
const pageIdOf=desc=>{const m=PAGE_MARK_RE.exec(desc||'');if(!m)return '';try{return decodeURIComponent(m[1])}catch(e){return ''}};
const localTz=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
const itemReady=it=>!!(it.start&&it.end);
const itemSig=(p,it)=>String(hashStr([it.day,it.start,it.end,labelKey(it.label)||p.name,localTz()].join('|')));
const pageSig=p=>String(hashStr(p.name+'#'+p.color+'#'+p.items.filter(itemReady).map(it=>it.id+':'+itemSig(p,it)).sort().join(',')));
const getPageSigs=()=>{try{const v=JSON.parse(localStorage.getItem(GPAGES_KEY)||'null');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch(e){return {}}};
const setPageSig=(id,sig)=>{const m=getPageSigs();if(sig===null)delete m[id];else m[id]=sig;try{localStorage.setItem(GPAGES_KEY,JSON.stringify(m))}catch(e){}};
// 루틴 → 매주 반복 일정. since(이미 올린 일정의 시작 날짜)가 같은 요일이면 그날부터 이어 지난 기록을 남기고, 아니면 이번 주부터
function routineBody(p,it,since){
  let d=since&&isDate(since)?parse(since):null;
  if(!d||wd(d)!==it.day){d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-wd(d)+it.day)}
  const at=(day,time)=>{const x=new Date(day);x.setMinutes(toMin(time));return {dateTime:ymd(x)+'T'+pad(x.getHours())+':'+pad(x.getMinutes())+':00',timeZone:localTz()}};
  const e=new Date(d);if(toMin(it.end)<=toMin(it.start))e.setDate(e.getDate()+1); // 다음 날까지 이어지는 루틴
  return {summary:labelKey(it.label)||p.name||'루틴',start:at(d,it.start),end:at(e,it.end),recurrence:['RRULE:FREQ=WEEKLY'],reminders:{useDefault:false},extendedProperties:{private:{rcItem:it.id,rcSig:itemSig(p,it)}}};
}
const PAGE_OPT={optionalScope:true}; // 이 권한이 없어도 연결 자체는 끊지 않는다
// 구글 쪽 표시 전환. 아일랜드와 폰은 selected 인 캘린더만 보여준다. 막 만든 캘린더는 목록에 늦게 나타날 수 있어 404 면 잠깐 뒤 다시
async function patchPageCal(calId,body){
  for(let i=0;;i++){
    try{return await gapiCall('PATCH',CAL_API+'users/me/calendarList/'+encodeURIComponent(calId)+'?colorRgbFormat=true',body,PAGE_OPT)}
    catch(e){if(e.status!==404||i>=3)throw e;await new Promise(r=>setTimeout(r,700))}
  }
}
let pageBusy=null; // 올리는 중인 페이지 id
async function uploadPage(p){
  if(pageBusy)return;
  if(G.status!=='on'){toast('먼저 구글에 연결하세요 (설정 > 구글)');return}
  if(!G.canPages){await googleConnect({consent:true,pages:true});if(G.status!=='on'||!G.canPages){toast('세부 캘린더를 만드는 권한이 허용되지 않아 올리지 않았어요');return}}
  pageBusy=p.id;render();
  let add=0,mod=0,del=0,err=null;const sig=pageSig(p); // 올리는 동안 고친 것은 "바뀐 것" 으로 남는다
  const items=p.items.filter(itemReady).map(it=>({...it})),name=p.name||'루틴';
  try{
    await loadCalendarList(); // 이미 만든 캘린더를 찾는다. 목록을 못 받으면 새로 만들지 않는다(같은 캘린더가 둘 생긴다)
    if(!G.calendars)throw new Error(G.calNote);
    let c=G.pageCals[p.id];
    if(!c){const made=await gapiCall('POST',CAL_API+'calendars',{summary:name,description:'루틴 캘린더가 관리하는 캘린더예요. 아래 줄은 지우지 마세요.\n'+PAGE_MARK+encodeURIComponent(p.id),timeZone:localTz()},PAGE_OPT);c=G.pageCals[p.id]={id:made.id,name}}
    else if(c.name!==name){await gapiCall('PATCH',CAL_API+'calendars/'+encodeURIComponent(c.id),{summary:name},PAGE_OPT);c.name=name}
    const have=new Map(),extra=[];let pt='';
    do{const j=await gapiCall('GET',calEventsUrl(c.id)+'?maxResults=2500&fields=nextPageToken,items(id,status,start,recurringEventId,extendedProperties)'+(pt?'&pageToken='+encodeURIComponent(pt):''),null,PAGE_OPT);
      for(const ev of j.items||[]){const k=ev.extendedProperties&&ev.extendedProperties.private;if(!k||!k.rcItem||ev.recurringEventId||ev.status==='cancelled')continue;have.has(k.rcItem)?extra.push(ev):have.set(k.rcItem,ev)}
      pt=j.nextPageToken||''}while(pt);
    for(const it of items){
      const old=have.get(it.id);have.delete(it.id);
      if(!old){await gapiCall('POST',calEventsUrl(c.id),routineBody(p,it),PAGE_OPT);add++}
      else if(old.extendedProperties.private.rcSig!==itemSig(p,it)){await gapiCall('PUT',gEventUrl(old.id,c.id),routineBody(p,it,((old.start&&old.start.dateTime)||'').slice(0,10)),PAGE_OPT);mod++}
    }
    for(const ev of [...have.values(),...extra]){await gapiCall('DELETE',gEventUrl(ev.id,c.id),null,PAGE_OPT);del++}
    const hex=getComputedStyle(document.documentElement).getPropertyValue('--p'+p.color%PCOL.length).trim();
    await patchPageCal(c.id,{selected:p.active,...(/^#[0-9a-f]{6}$/i.test(hex)?{backgroundColor:hex,foregroundColor:'#ffffff'}:{})});
    setPageSig(p.id,sig);
  }catch(e){err=e&&e.message?e.message:String(e)}
  pageBusy=null;render();
  const n=`추가 ${add} · 수정 ${mod} · 삭제 ${del}`;
  toast(err?`「${name}」 올리기를 끝내지 못했어요 (${n}): ${err} — 다시 누르면 이어서 해요`:`「${name}」 을 구글 캘린더에 올렸어요 (${n})`+(p.active?'':' — 꺼진 페이지라 숨겨 뒀어요'));
}
// 페이지를 켜고 끄면 구글 쪽도 같이 보이고 숨긴다. 올린 적 없는 페이지면 할 일이 없다
async function showPageCal(id,on){
  const c=G.pageCals[id];if(G.status!=='on'||!c||!G.canPages)return;
  try{await patchPageCal(c.id,{selected:on})}catch(e){toast('구글 캘린더의 표시를 바꾸지 못했어요: '+(e&&e.message?e.message:String(e)))}
}

/* ---------- 약속 제목 서식 · 태그 추천 ---------- */
// 서식: "[태그] 제목 (가일정)". 태그는 맨 앞에 하나, 개인 일정은 태그 없음. 추천은 예전 일정의 제목에서만 배운다(코드에 정해 둔 태그 없음, 어디에도 저장하지 않음)
const TENTATIVE='(가일정)';
function parseTitle(t){
  let s=String(t||'').trim(),tag='',tent=false;
  const e=/\s*\(가일정\)$/.exec(s);if(e){tent=true;s=s.slice(0,e.index)}
  const m=/^\[([^\[\]]{1,20})\]\s*/.exec(s);if(m&&m[1].trim()){tag=m[1].trim();s=s.slice(m[0].length)}
  return {tag,core:s.trim(),tent};
}
const composeTitle=t=>[t.tag?`[${t.tag}]`:'',t.core.trim(),t.tent?TENTATIVE:''].filter(Boolean).join(' ');
const TITLE_MONTHS=12;
// 지난 1년의 기본 캘린더 제목을 연결마다 한 번. 못 받으면 화면에 있는 일정만으로 추천한다
async function ensureTitles(){
  if(G.status!=='on'||G.titles||G.titlesLoading)return;
  G.titlesLoading=true;
  try{
    const from=new Date();from.setMonth(from.getMonth()-TITLE_MONTHS);const out=[];let pt='',n=0;
    do{const j=await gapiFetch(EV_BASE+'?singleEvents=false&maxResults=2500&timeMin='+encodeURIComponent(from.toISOString())+'&fields='+encodeURIComponent('nextPageToken,items(id,status,summary,colorId)')+(pt?'&pageToken='+encodeURIComponent(pt):''));
      for(const it of j.items||[])if(it.status!=='cancelled'&&it.summary)out.push({id:it.id,title:it.summary,colorId:it.colorId||''});
      pt=j.nextPageToken||''}while(pt&&++n<4);
    G.titles=out;
  }catch(e){glog('title history failed',e&&e.message)}
  G.titlesLoading=false;
}
function tagDocs(){ // [{tag,core,colorId}] — 예전 제목 + 화면에 있는 기본 캘린더 일정 + 로컬 약속. 반복 일정은 한 번만 센다
  const m=new Map();
  for(const t of G.titles||[])m.set(t.id,t);
  for(const ev of G.events)if(!ev.cal||ev.cal.primary)m.set(ev.raw.recurringEventId||ev.gid,{title:ev.raw.summary||'',colorId:ev.raw.colorId||''});
  for(const ev of S.events)m.set('l:'+ev.id,{title:ev.title,colorId:''});
  return [...m.values()].map(t=>({...parseTitle(t.title),colorId:t.colorId})).filter(d=>d.core||d.tag);
}
function tagList(docs){const n=new Map();for(const d of docs)if(d.tag)n.set(d.tag,(n.get(d.tag)||0)+1);return [...n].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(x=>x[0])} // 많이 쓴 순
const titleWords=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(' ').filter(Boolean);
const wordGrams=ws=>{const g=new Set();for(const w of ws){if(w.length<2)g.add(w);for(let i=0;i+1<w.length;i++)g.add(w.slice(i,i+2))}return g};
// 두 글자 조각이 겹치는 정도(Dice)로 가장 비슷한 예전 제목 7개가 투표한다. '' = 태그 없음(개인 일정)이 어울림, null = 모르겠음
function suggestTag(core,docs){
  const ws=titleWords(core);if(ws.join('').length<2)return null;
  const q=wordGrams(ws),near=[],vote=new Map();
  for(const d of docs){const g=wordGrams(titleWords(d.core));if(!g.size)continue;let c=0;for(const x of q)if(g.has(x))c++;const s=2*c/(q.size+g.size);if(s>=.3)near.push([s,d.tag])}
  near.sort((a,b)=>b[0]-a[0]);
  for(const [s,t] of near.slice(0,7))vote.set(t,(vote.get(t)||0)+s*s);
  for(const t of tagList(docs)){const k=titleWords(t).join('');if(k.length>1&&ws.join('').includes(k))vote.set(t,(vote.get(t)||0)+.6)} // 제목에 태그 이름이 들어 있음
  let best=null,top=0,sum=0;for(const [t,v] of vote){sum+=v;if(v>top){top=v;best=t}}
  return best!==null&&top>=.12&&top>sum/2?best:null;
}
// 구글의 일정 색 11가지 (Calendar API colors.get 의 event 목록). 일정에 colorId 가 있으면 캘린더 색보다 먼저 쓴다
const GEVCOL={1:'#a4bdfc',2:'#7ae7bf',3:'#dbadff',4:'#ff887c',5:'#fbd75b',6:'#ffb878',7:'#46d6db',8:'#e1e1e1',9:'#5484ed',10:'#51b749',11:'#dc2127'};
const TAGCOL_KEY='routine-cal-tag-colors'; // 태그 → colorId. 설정 > 약속 에서 고른 것만. 없으면 예전 일정에서 절반 넘게 쓴 색을 따른다
const getTagColors=()=>{try{const v=JSON.parse(localStorage.getItem(TAGCOL_KEY)||'null');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch(e){return {}}};
const setTagColor=(tag,id)=>{const m=getTagColors();if(id)m[tag]=id;else delete m[tag];try{localStorage.setItem(TAGCOL_KEY,JSON.stringify(m))}catch(e){}};
function tagColorId(tag,docs){
  if(!tag)return '';const own=getTagColors()[tag];if(GEVCOL[own])return own;
  const mine=docs.filter(d=>d.tag===tag),n={};for(const d of mine)if(GEVCOL[d.colorId])n[d.colorId]=(n[d.colorId]||0)+1;
  const top=Object.keys(n).sort((a,b)=>n[b]-n[a])[0];return top&&n[top]>mine.length/2?top:'';
}
// 약속 폼의 제목 칸: [태그] 입력칸 (가일정) + 태그 단추들. 글자를 넣는 동안 입력칸의 값은 건드리지 않는다(한글 조합이 깨진다). 태그와 가일정은 입력칸 밖에 보이고 저장할 때 붙는다
function titleField(title,isNew){
  const st=parseTitle(title),first={...st};let manual=!isNew||!!st.tag; // 직접 고르면 그 뒤로는 추천이 바꾸지 않는다
  const pre=h('span',{class:'tpre'}),suf=h('span',{class:'tsuf'},[TENTATIVE]);
  const row=h('div',{class:'tagrow full',role:'group','aria-label':'태그'});
  const inp=h('input',{type:'text',value:st.core,placeholder:'무슨 약속?',autofocus:'',oninput:()=>{st.core=inp.value;auto()},onchange:settle});
  function auto(){if(manual)return;const t=suggestTag(st.core,tagDocs())||'';if(t!==st.tag){st.tag=t;draw()}}
  function settle(){const p=parseTitle(inp.value);if(p.tag){st.tag=p.tag;manual=true}if(p.tent)st.tent=true;st.core=p.core;if(inp.value!==p.core)inp.value=p.core;draw()} // 서식째로 써넣은 제목도 받는다
  const pick=t=>{manual=true;st.tag=t;draw();inp.focus()};
  function draw(){
    pre.textContent=st.tag?`[${st.tag}]`:'';suf.hidden=!st.tent;
    let tags=tagList(tagDocs()).slice(0,6);if(st.tag&&!tags.includes(st.tag))tags=[st.tag,...tags.slice(0,5)];
    row.innerHTML='';
    row.appendChild(h('button',{type:'button',class:st.tag?'':'sel','aria-pressed':String(!st.tag),onclick:()=>pick('')},['태그 없음']));
    tags.forEach(t=>row.appendChild(h('button',{type:'button',class:t===st.tag?'sel':'','aria-pressed':String(t===st.tag),title:t===st.tag&&!manual?'예전 일정을 보고 고른 태그예요. 누르면 빠져요':'',onclick:()=>pick(t===st.tag?'':t)},[t])));
    row.appendChild(h('button',{type:'button',class:'add',title:'새 태그',onclick:e=>{
      const b=e.currentTarget,ni=h('input',{type:'text',maxlength:'20',placeholder:'새 태그','aria-label':'새 태그'});let done=false;
      const ok=()=>{if(done)return;done=true;const t=ni.value.replace(/[\[\]]/g,'').trim();t?pick(t):draw()};
      ni.addEventListener('keydown',k=>{if(k.isComposing)return;if(k.key==='Enter'){k.preventDefault();ok()}else if(k.key==='Escape'){k.preventDefault();k.stopPropagation();done=true;draw();inp.focus()}});
      ni.addEventListener('blur',ok);b.replaceWith(ni);ni.focus();
    }},['+ 태그']));
    row.appendChild(h('button',{type:'button',class:'tent'+(st.tent?' sel':''),'aria-pressed':String(st.tent),onclick:()=>{st.tent=!st.tent;draw()}},['가일정']));
  }
  draw();
  return {els:[h('label',{class:'full'},['제목',h('span',{class:'tin'},[pre,inp,suf])]),row],
    value(){settle();return st.tag===first.tag&&st.core===first.core&&st.tent===first.tent?title:composeTitle(st)}, // 안 고친 제목은 글자 그대로 둔다
    tag:()=>st.tag,firstTag:first.tag,refresh(){auto();if(!row.querySelector('input'))draw()}};
}

/* ---------- conflict logic ---------- */
function activeItems(exceptPageId){
  const out=[];
  for(const p of S.pages){ if(!p.active||p.id===exceptPageId)continue; for(const it of p.items){ if(it.start&&it.end)out.push({...it,page:p}); } }
  return out;
}
// 루틴 아이템의 요일별 조각(분). end < start 면 자정을 넘겨 다음 요일 00:00~end 까지 이어진다 (일요일 → 월요일). end == start 는 무시
function itemSegs(it){
  if(!it.start||!it.end)return [];
  const s=toMin(it.start),e=toMin(it.end);
  if(e>s)return [{day:it.day,s,e,part:'single'}];
  if(e===s)return [];
  return [{day:it.day,s,e:1440,part:'head'},{day:(it.day+1)%7,s:0,e,part:'tail'}];
}
// 약속의 날짜별 조각(분). 종료일이 시작일 다음 날이고 끝 시간이 시작보다 이르면 자정을 넘긴 하나의 일정(두 조각).
// 그 외 여러 날 범위는 날짜마다 같은 시간(기존 로컬 모델). 종일은 날짜마다 0~1440
function eventSegs(ev){
  const out=[];let d=parse(ev.startDate),end=parse(ev.endDate);if(end<d)end=new Date(d); // 같은 객체를 가리키면 아래 루프가 끝나지 않는다
  const s=toMin(ev.startTime),e=toMin(ev.endTime);
  const next=new Date(d);next.setDate(next.getDate()+1);
  if(!ev.allDay&&ymd(end)===ymd(next)&&e<s){out.push({date:ymd(d),s,e:1440,part:'head'});out.push({date:ymd(end),s:0,e,part:'tail'});return out}
  for(;d<=end;d.setDate(d.getDate()+1))out.push({date:ymd(d),s,e,part:'single'});
  return out;
}
const activeSegs=exceptPageId=>{const out=[];for(const it of activeItems(exceptPageId))for(const sg of itemSegs(it))out.push({...sg,item:it});return out};
function eventConflicts(ev){ // 약속의 각 조각을 그 날짜 요일의 활성 루틴 조각과 비교 (자정 넘김: 23~24 는 그 요일, 00~01 은 다음 요일)
  const res=[];const segs=activeSegs();
  for(const es of eventSegs(ev)){const w=wd(parse(es.date));
    for(const sg of segs){if(sg.day!==w)continue;if(overlap(es.s,es.e,sg.s,sg.e))res.push({date:es.date,item:sg.item})}}
  return res;
}
function pageConflicts(page){
  const res=[];const others=activeSegs(page.id);
  for(const a of page.items)for(const sa of itemSegs(a))for(const sb of others){if(sa.day!==sb.day)continue;if(overlap(sa.s,sa.e,sb.s,sb.e))res.push({a,b:sb.item})}
  return res;
}

/* ---------- 알림 (Notification API): 앱이 열려 있을 때만. 1분 interval 과 render() 끝에서 notifyTick() 이 오늘·내일의 약속(로컬 + 연결된 구글 시간 이벤트)과
   활성 페이지 루틴을 훑어 "시작 N분 전 ≤ 지금 < 시작" 인 항목을 알린다. 같은 항목(key ev:<id>:<날짜> / rt:<루틴 id>:<날짜>)은 한 번만 — NOTIFIED_KEY 에
   오늘·내일 키만 보관(새로고침해도 중복 없음). 알림을 누르면 창 포커스 + 그 날짜 일간 뷰. 서비스 워커·소리·백그라운드·폰 알림 없음 ---------- */
const NOTIFIED_KEY='routine-cal-notified'; // {날짜: [key…]}. 백업 데이터 키와 분리
let clockNow=()=>new Date(); // 알림 검사의 현재 시각 (하네스가 가짜 시계로 바꿔 끼운다)
const notifySupported=()=>typeof Notification==='function';
const notifyPermission=()=>notifySupported()?Notification.permission:'unsupported'; // default | granted | denied | unsupported
const notifyActive=()=>!!cfg('notifyOn')&&notifyPermission()==='granted';
const saveNotified=v=>{try{localStorage.setItem(NOTIFIED_KEY,JSON.stringify(v))}catch(e){}};
function loadNotified(today){ // 읽으면서 오늘보다 이전 날짜의 키는 버린다(날짜가 넘어가면 자동 정리)
  let v={};try{const j=JSON.parse(localStorage.getItem(NOTIFIED_KEY)||'{}');if(j&&typeof j==='object'&&!Array.isArray(j))v=j}catch(e){}
  let changed=false;for(const d in v)if(d<today){delete v[d];changed=true}
  if(changed)saveNotified(v);return v;
}
// 알릴 후보 [{key,date,start(분),kind,title,sub,note}]: 오늘과 내일(자정 직전에 내일 새벽 항목을 알리기 위해). 종일·조각(tail/mid)은 제외
function notifyCandidates(now){
  const out=[];const t=new Date(now);t.setDate(t.getDate()+1);const dates=[ymd(now),ymd(t)];
  const evs=S.events.concat(G.status==='on'?G.events:[]);
  for(const ev of evs){if(ev.allDay||ev.seg==='tail'||ev.seg==='mid')continue;
    for(const sg of eventSegs(ev.src||ev)){if(sg.part==='tail'||!dates.includes(sg.date))continue;
      out.push({key:'ev:'+(ev.gid||ev.id)+':'+sg.date,date:sg.date,start:sg.s,kind:'ev',title:ev.title||'(제목 없음)',sub:fromMin(sg.s)+'–'+fromMin(sg.e)+(ev.cal&&!ev.cal.primary&&ev.cal.name?' · '+ev.cal.name:''),note:ev.note||''})}}
  for(const it of activeItems())for(const sg of itemSegs(it)){if(sg.part==='tail')continue;
    for(const d of dates){if(wd(parse(d))!==sg.day)continue;
      out.push({key:'rt:'+it.id+':'+d,date:d,start:sg.s,kind:'rt',title:it.label||it.page.name,sub:it.page.name+' · '+it.start+'–'+it.end,note:''})}}
  return out;
}
function notifyTick(){
  if(!notifyActive())return;
  const now=clockNow(),today=ymd(now),nowMin=now.getHours()*60+now.getMinutes();
  const done=loadNotified(today);
  for(const c of notifyCandidates(now)){
    const lead=cfg(c.kind==='ev'?'notifyEventMin':'notifyRoutineMin');
    const startAbs=(c.date===today?0:1440)+c.start; // 내일 항목은 +1440
    if(!(startAbs-lead<=nowMin&&nowMin<startAbs))continue;
    if((done[c.date]||[]).includes(c.key))continue;
    (done[c.date]=done[c.date]||[]).push(c.key);saveNotified(done);
    showNotification(c,startAbs-nowMin);
  }
}
function showNotification(c,minsLeft){
  const title=(c.kind==='ev'?'약속':'루틴')+` ${minsLeft}분 뒤: `+c.title;
  const first=String(c.note||'').split(/\r?\n/).map(l=>l.trim()).find(l=>l);
  try{
    const n=new Notification(title,{body:c.sub+(first?'\n'+first:''),tag:c.key});
    n.onclick=()=>{try{window.focus()}catch(e){}view.type='day';view.day=c.date;render();try{n.close()}catch(e){}}; // 창 앞으로 + 그 날짜 일간 뷰
  }catch(e){glog('notification failed',e&&e.message)}
}
// 알림 켜기: 권한이 없으면 요청한다. 허용되면 설정을 켜고 바로 한 번 검사, 거부·취소면 설정은 꺼 둔다(탭이 안내)
async function notifyEnable(){
  if(!notifySupported()){toast('이 브라우저는 알림을 지원하지 않아요');return false}
  let p=Notification.permission;
  if(p==='default'){try{p=await Notification.requestPermission()}catch(e){p=Notification.permission}}
  if(p==='granted'){S.settings.notifyOn=true;save();notifyTick();return true}
  S.settings.notifyOn=false;save();return false;
}

/* =========================================================
   2. 렌더링 (사이드바, 월간, 주간, 페이지 편집기, 드래그 그리드)
   ========================================================= */
const app=document.getElementById('app');
/* ---------- 모션: Web Animations API + 스프링을 linear() 이징으로 샘플링. prefers-reduced-motion 이면 전부 즉시 전환 ---------- */
const REDUCED=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const LINEAR_OK=(()=>{try{return CSS.supports('animation-timing-function','linear(0, 1)')}catch(e){return false}})();
function springEasing(bounce){ // 감쇠 진동(ζ=1-bounce, ω=2π: 정규화 시간 1 에서 안착)을 0~1 구간에서 32점 샘플링. bounce 가 클수록 오버슈트
  if(!LINEAR_OK)return 'cubic-bezier(.2,.9,.3,1.05)';
  const zeta=1-Math.min(.9,Math.max(0,bounce||0)),w=2*Math.PI,N=32,pts=[];
  for(let i=0;i<=N;i++){const t=i/N;let v;
    if(zeta<1){const wd=w*Math.sqrt(1-zeta*zeta);v=1-Math.exp(-zeta*w*t)*(Math.cos(wd*t)+(zeta*w/wd)*Math.sin(wd*t))}
    else v=1-Math.exp(-w*t)*(1+w*t);
    pts.push(i===N?'1':v.toFixed(4))}
  return `linear(${pts.join(',')})`;
}
// anim(el,{x:[8,0],y,scale,scaleX,opacity},{duration(ms)=220,bounce=.2,fill}) → Promise. transform/opacity 만 써서 합성기에서 돌고 시킹 가능
function anim(el,kf,opts){
  if(!el)return Promise.resolve();
  const o=Object.assign({duration:220,bounce:.2,fill:'none'},opts||{});
  const tf=i=>{const p=[];const g=k=>Array.isArray(kf[k])?kf[k][i]:kf[k];
    if(kf.x!==undefined)p.push(`translateX(${g('x')}px)`);if(kf.y!==undefined)p.push(`translateY(${g('y')}px)`);
    if(kf.scale!==undefined)p.push(`scale(${g('scale')})`);if(kf.scaleX!==undefined)p.push(`scaleX(${g('scaleX')})`);
    return p.length?p.join(' '):'none'};
  const frame=i=>{const f={transform:tf(i)};if(kf.opacity!==undefined)f.opacity=Array.isArray(kf.opacity)?kf.opacity[i]:kf.opacity;return f};
  if(REDUCED()||typeof el.animate!=='function'){ // 즉시 최종 상태
    if(o.fill==='forwards'){const f=frame(1);el.style.transform=f.transform;if(f.opacity!==undefined)el.style.opacity=String(f.opacity)}
    return Promise.resolve();
  }
  try{const a=el.animate([frame(0),frame(1)],{duration:o.duration,easing:o.easing||springEasing(o.bounce),fill:o.fill});
    return Promise.race([a.finished.catch(()=>{}),new Promise(r=>setTimeout(r,o.duration+40))])} // 애니메이션 클록이 멈춘 환경(백그라운드 탭 등)에서도 후속 작업(제거 등)은 반드시 진행
  catch(e){return Promise.resolve()}
}
let lastViewKey=null,pendingSettle=null,pendingKnob=null;const segPrev={};
const viewKey=()=>view.type==='page'?'page:'+view.pageId:view.type;
// 뷰 전환(일/주/월, 페이지 전환): 나가는 화면을 위에 겹쳐 페이드아웃, 들어오는 화면은 크로스페이드 + 8px 슬라이드. 같은 뷰 안의 ‹ › 이동은 즉시
function transitionMain(oldMain,main){
  if(REDUCED())return;
  [...main.children].forEach(c=>anim(c,{opacity:[0,1],x:[8,0]},{duration:220,bounce:.15}));
  if(oldMain){oldMain.classList.add('leaving');main.appendChild(oldMain);anim(oldMain,{opacity:[1,0],x:[0,-8]},{duration:160,easing:'ease-out',fill:'forwards'}).then(()=>oldMain.remove())}
}
function settleBlock(){ // 드래그를 놓은 블록: 새로 그려진 자리에서 1.02 → 1 스프링으로 안착
  if(!pendingSettle)return;const id=pendingSettle;pendingSettle=null;
  const b=document.querySelector(`.egrid .blk[data-id="${id}"], .wgrid .blk.evb[data-id="${id}"]`);if(!b)return;
  b.classList.add('settling');anim(b,{scale:[1.02,1]},{duration:250,bounce:.4}).then(()=>b.classList.remove('settling'));
}
function animateKnob(){ // 토글: 새로 그려진 knob 를 이전 위치에서 미끄러지듯
  if(!pendingKnob)return;const k=pendingKnob;pendingKnob=null;
  const sw=document.querySelector(`.sw[data-sw="${k.id}"]`);if(!sw)return;const knob=sw.querySelector('.knob');if(!knob)return;
  const on=sw.parentElement.classList.contains('on');const from=k.from?14:0,to=on?14:0;if(from!==to)anim(knob,{x:[from,to]},{duration:200,bounce:.25});
}
// 세그먼트의 선택 배경(.pill)을 선택 버튼 위치로 놓고, 직전 위치가 기록돼 있으면 거기서 미끄러지듯 이동
function layoutSegs(root){
  (root||document).querySelectorAll('.seg').forEach(seg=>{
    const pill=seg.querySelector(':scope > .pill'),sel=seg.querySelector('button.sel');if(!pill||!sel)return;
    const left=sel.offsetLeft,width=sel.offsetWidth;pill.style.left=left+'px';pill.style.width=width+'px';
    const name=seg.getAttribute('aria-label');const prev=segPrev[name];
    if(prev&&width&&(prev.left!==left||prev.width!==width)){delete segPrev[name];anim(pill,{x:[prev.left-left,0],scaleX:[prev.width/width,1]},{duration:220,bounce:.2})}
  });
}
function render(){
  refreshPalette();
  expandFor(view.type==='week'?'week:'+ymd(weekStartOf(view.weekStart||new Date())):view.type==='day'?'day:'+view.day:view.type==='page'?'page:'+view.pageId:'month'); // 다른 뷰/주/날/페이지로 가면 띠 펼침 초기화
  const key=viewKey();const oldMain=app.querySelector('.main');
  app.innerHTML='';
  app.appendChild(renderSide());
  const main=renderMain();app.appendChild(main);
  fitGrids(); // 시간당 높이(--px) 적용: DOM 이 붙은 뒤 실제 높이를 재서 계산
  layoutSegs();animateKnob();settleBlock();
  if(lastViewKey!==null&&lastViewKey!==key)transitionMain(oldMain,main);
  lastViewKey=key;
  notifyTick(); // 상태가 바뀔 때마다(저장 직후 포함) 곧 시작하는 약속·루틴을 알린다
}
function h(tag,attrs,children){
  const el=document.createElement(tag);
  if(attrs)for(const k in attrs){ if(k==='class')el.className=attrs[k]; else if(k==='style')el.style.cssText=attrs[k]; else if(k.startsWith('on'))el.addEventListener(k.slice(2),attrs[k]); else if(k==='html')el.innerHTML=attrs[k]; else el.setAttribute(k,attrs[k]); }
  (children||[]).forEach(c=>{ if(c==null)return; el.appendChild(typeof c==='string'?document.createTextNode(c):c) });
  return el;
}

/* label colors: colorByLabel 페이지의 블록 색 */
const hexToHsl=hex=>{const m=/^#?([0-9a-f]{6})$/i.exec(hex||'');if(!m)return null;const n=parseInt(m[1],16);const r=(n>>16&255)/255,g=(n>>8&255)/255,b=(n&255)/255;
  const max=Math.max(r,g,b),min=Math.min(r,g,b),l=(max+min)/2;let h=0,s=0;
  if(max!==min){const d=max-min;s=l>.5?d/(2-max-min):d/(max+min);if(max===r)h=(g-b)/d+(g<b?6:0);else if(max===g)h=(b-r)/d+2;else h=(r-g)/d+4;h*=60}
  return [h,s,l]};
// [채도 Δ, 명도 Δ] 6단계 순환 (색상 h 는 유지). 명도는 기본색에서 8%씩 벌린 사다리(-16,-8,+8,+16,+24,+32)로 단계가 눈에 띄게 다르고,
// 기본색이 밝은 팔레트(다크 테마, l>.5)에서는 방향을 뒤집어 어두워지는 쪽으로 간다 (클램프로 단계가 뭉치지 않게)
const LABEL_VARIANTS=[[.08,-.16],[-.08,-.08],[.08,.08],[-.08,.16],[.10,.24],[-.12,.32]];
let PBASE=[]; // 현재 테마의 --p0..--p5 실제 색(HSL). render() 마다 갱신하므로 테마가 바뀌면 변형색도 따라감
const ECOL=['var(--e0)','var(--e1)','var(--e2)','var(--e3)','var(--e4)','var(--e5)']; // 약속 색 팔레트 (루틴 팔레트와 겹치지 않게 고른 6색)
let EBASE=[];
let CCOLS={}; // 캘린더별 색 선택(GCOLORS_KEY). render() 마다 다시 읽는다
function refreshPalette(){
  const cs=getComputedStyle(document.documentElement);
  PBASE=PCOL.map((_,i)=>hexToHsl(cs.getPropertyValue('--p'+i).trim()));
  EBASE=ECOL.map((_,i)=>hexToHsl(cs.getPropertyValue('--e'+i).trim()));
  CCOLS=getCalColors();
  document.documentElement.style.setProperty('--routine-alpha',String(cfg('routineAlpha')/100)); // 일간·주간 루틴 블록 + 편집 그리드 other 블록 투명도
}
// 캘린더 색 선택: 팔레트 인덱스(0~5)면 그 값, 없거나 null 이면 null(= 구글 기본색)
function calColorIdx(c){const v=c?CCOLS[c.id]:undefined;return Number.isInteger(v)&&v>=0&&v<ECOL.length?v:null}
// 약속 색 {css, hsl}: 구글 이벤트는 그 캘린더의 색(팔레트 지정 → --eN, 아니면 calendarList 의 backgroundColor), 캘린더 색이 없거나(목록 없음) 로컬 약속이면 설정의 약속 색
function eventColorOf(ev){
  const own=ev&&ev.google&&ev.raw&&GEVCOL[ev.raw.colorId];if(own)return {css:own,hsl:hexToHsl(own)}; // 일정에 정한 색(태그 색)
  const c=ev&&ev.google&&ev.cal;
  if(c){const i=calColorIdx(c);if(i!==null)return {css:ECOL[i],hsl:EBASE[i]};if(c.color)return {css:c.color,hsl:hexToHsl(c.color)}}
  const ci=cfg('eventColor')%ECOL.length;return {css:ECOL[ci],hsl:EBASE[ci]};
}
const calColorCss=c=>eventColorOf({google:true,cal:c}).css; // 범례·설정 스와치용 캘린더 색
const primaryCal=()=>(G.calendars&&G.calendars.find(c=>c.primary))||null;
// 약속 블록·칩 인라인 스타일: ev 의 색(eventColorOf)으로 채우고, 밝은 색이면 글자를 어둡게. ev 없으면 설정의 약속 색
// 블록·칩 툴팁: 제목(+겹침 표시) 뒤에 메모의 첫 줄(비어 있지 않은 첫 줄). 조각은 원본(src)의 메모
// 구글 일정은 제목 뒤에 캘린더 이름(기본 캘린더는 생략)
function eventTip(ev,extra){const raw=ev.note||(ev.src&&ev.src.note)||'';const first=raw.split(/\r?\n/).map(l=>l.trim()).find(l=>l);const cal=ev.cal&&!ev.cal.primary&&ev.cal.name?' · '+ev.cal.name:'';return ev.title+(extra||'')+cal+(first?'\n'+first:'')}
function eventStyle(mode,ev){const {css,hsl}=eventColorOf(ev);
  if(mode==='chip')return '--ec:'+css; // 월간 칩: 색만 넘기고 옅은 배경·진한 글자는 CSS 가 섞음 (iOS 월간 칩)
  return 'background:'+css+(hsl&&hsl[2]>.62?';color:#14181d':';color:#fff')}
// 블록 인라인 스타일(배경, 필요하면 글자색). colorByLabel 이 켜진 페이지는 라벨 해시로 고른 변형색, 이름 없으면 페이지 기본색
function blockStyle(p,label,withInk){
  const ci=p.color%PCOL.length,base=PCOL[ci],k=labelKey(label);
  if(!p.colorByLabel||!k||!PBASE[ci])return 'background:'+base;
  const [hh,s,l]=PBASE[ci];const [ds,dl]=LABEL_VARIANTS[hashStr(k)%LABEL_VARIANTS.length];const dir=l>.5?-1:1;
  const s2=Math.min(1,Math.max(.12,s+ds)),l2=Math.min(.82,Math.max(.18,l+dir*dl));
  return `background:hsl(${hh.toFixed(1)} ${(s2*100).toFixed(1)}% ${(l2*100).toFixed(1)}%)`+(withInk!==false&&l2>.62?';color:#14181d':'');
}

// 시간당 높이(--px) 적용. 'fit' 이면 그리드 영역(래퍼 시작 ~ .body 아래)에 표시 시간 수가 스크롤 없이 들어가도록 계산(최소 32px, 그 밑이면 세로 스크롤),
// 고정이면 설정 px. 세로 좌표가 전부 calc(var(--px) * …) 라서 값만 바꾸면 블록·눈금이 따라온다. 창 크기가 바뀌면 다시 계산
function hourPx(grid){
  const hh=cfg('hourHeight');const hours=Number(grid.dataset.hours)||18;
  if(hh!=='fit')return Math.min(80,Math.max(24,Number(hh)||44));
  const body=grid.closest('.body'),wrap=grid.parentElement;
  if(!body)return 44;
  const bodyR=body.getBoundingClientRect(),wrapR=wrap.getBoundingClientRect();
  const relTop=wrapR.top-bodyR.top+body.scrollTop; // 래퍼의 body 안 위치
  const avail=body.clientHeight-relTop-parseFloat(getComputedStyle(body).paddingBottom||'0')-parseFloat(getComputedStyle(wrap).marginBottom||'0');
  const tcol=grid.querySelector('.tcol');const headerH=tcol?tcol.getBoundingClientRect().top-grid.getBoundingClientRect().top:0;
  return Math.max(32,Math.floor((avail-headerH-2)/hours));
}
function fitGrids(){document.querySelectorAll('.wgrid,.egrid').forEach(grid=>grid.style.setProperty('--px',hourPx(grid)+'px'))}
let fitT=null;window.addEventListener('resize',()=>{clearTimeout(fitT);fitT=setTimeout(()=>{fitGrids();layoutSegs()},50)}); // 창 크기 변경 시 다시 계산 (짧게 디바운스)

// iOS 세그먼트 컨트롤 (상단바 뷰 전환과 설정 모달에서 공용)
function segControl(name,options,value,onPick){
  const el=h('div',{class:'seg',role:'group','aria-label':name},[h('span',{class:'pill','aria-hidden':'true'})]); // .pill 이 선택 배경, 클릭 직전 위치를 기록해 미끄러지게
  options.forEach(([k,label])=>el.appendChild(h('button',{class:value===k?'sel':'','aria-pressed':value===k?'true':'false',onclick:()=>{const sel=el.querySelector('button.sel');if(sel)segPrev[name]={left:sel.offsetLeft,width:sel.offsetWidth};onPick(k)}},[label])));
  return el;
}
const calSeg=()=>segControl('보기',[['day','일간'],['week','주간'],['month','월간']],view.type,setCalView);
// 캘린더 상단바(macOS 식): 왼쪽 큰 제목 · 가운데 일간/주간/월간 · 오른쪽 ‹ 오늘 › 한 묶음(+ 약속은 그 왼쪽). grid(1fr auto 1fr)라 제목 길이와 무관하게 세그먼트는 정중앙, ‹ › 는 오른쪽 끝에 고정
function calBar(title,nav,addBtn){
  return h('div',{class:'bar cal'},[
    h('div',{class:'bl'},[h('h2',null,title)]),
    calSeg(),
    h('div',{class:'br'},[addBtn,h('div',{class:'navpair'},[h('button',{onclick:nav.prev},['‹']),h('button',{class:'today',onclick:nav.today},['오늘']),h('button',{onclick:nav.next},['›'])])])
  ]);
}

const isCalView=()=>['day','week','month'].includes(view.type);

function renderSide(){
  const side=h('div',{class:'side'});
  const snav=h('div',{class:'snav'}); // 스크롤되는 부분. 아래 .foot(설정)은 항상 보임
  snav.appendChild(h('h1',null,['루틴 캘린더']));
  const nav=h('ul',{class:'nav'});
  nav.appendChild(h('li',{class:isCalView()?'sel':'',onclick:()=>setCalView(lastCalView())},[h('span',{class:'nm'},['캘린더'])]));
  snav.appendChild(nav);
  snav.appendChild(h('div',{class:'sec'},['루틴 페이지']));
  const pl=h('ul',{class:'nav'});
  if(!S.pages.length) pl.appendChild(h('li',{style:'color:var(--muted);cursor:default'},['아직 페이지가 없어요']));
  S.pages.forEach((p,i)=>{
    const li=h('li',{class:(p.active?'on ':'')+(view.type==='page'&&view.pageId===p.id?'sel':''),onclick:()=>{view.type='page';view.pageId=p.id;render()}},[
      h('span',{class:'dot',style:'background:'+PCOL[p.color%PCOL.length]}),
      h('span',{class:'nm'},[p.name||'(이름 없음)']),
      h('span',{class:'sw','data-sw':p.id,title:p.active?'활성 — 클릭하면 끔':'비활성 — 클릭하면 켬',onclick:(e)=>{e.stopPropagation();pendingKnob={id:p.id,from:p.active};togglePage(p)}},[h('i',{class:'knob'})])
    ]);
    pl.appendChild(li);
  });
  snav.appendChild(pl);
  snav.appendChild(h('button',{class:'add',onclick:addPage},['+ 새 루틴 페이지']));
  side.appendChild(snav);
  side.appendChild(h('div',{class:'foot'},[h('button',{title:'설정',onclick:()=>openSettings()},['⚙ 설정'])]));
  return side;
}
function setTheme(k){S.settings.theme=k;save();applyTheme();render()}
function togglePage(p){
  if(!p.active){
    const cf=pageConflicts(p);
    p.active=true;save();
    if(cf.length){
      const seen=new Set();const lines=[];
      for(const {a,b} of cf){const k=a.id+b.id;if(seen.has(k))continue;seen.add(k);
        lines.push(`${DAYS[a.day]} ${a.start}–${a.end} ${a.label||''} ↔ ${b.page.name}의 ${b.start}–${b.end} ${b.label||''}`)}
      toast(`「${p.name}」을 켰어요. 다른 활성 페이지와 겹치는 시간이 ${lines.length}개 있어요 — 둘 다 그대로 둡니다.`,lines);
    }
  } else { p.active=false;save(); }
  showPageCal(p.id,p.active);
  render();
}
function addPage(){
  const p={id:uid(),name:'새 페이지',color:S.pages.length%PCOL.length,active:false,colorByLabel:false,items:[]};
  S.pages.push(p);save();view.type='page';view.pageId=p.id;render();
}

function renderMain(){
  const main=h('div',{class:'main'});
  if(view.type==='month')renderMonth(main);
  else if(view.type==='week')renderWeek(main);
  else if(view.type==='day')renderDay(main);
  else renderPage(main);
  return main;
}

/* month */
function renderMonth(main){
  const [y,m]=view.ym.split('-').map(Number);
  ensureGoogleEvents(view.ym);
  const bar=calBar([h('span',{class:'yr'},[`${y}년`]),' ',h('b',null,[`${m}월`])],
    {prev:()=>{shiftMonth(-1)},next:()=>{shiftMonth(1)},today:()=>{view.ym=today.slice(0,7);render()}},
    h('button',{class:'primary',onclick:e=>openEvent(null,today,null,{el:e.currentTarget,x:e.clientX,y:e.clientY})},['+ 약속']));
  main.appendChild(bar);
  const body=h('div',{class:'body'});
  const grid=h('div',{class:'mgrid'});
  dayOrder().forEach(d=>grid.appendChild(h('div',{class:'hd'+(d>=5?' we':'')},[DAYS[d]])));
  const first=new Date(y,m-1,1);const off=dayPos(wd(first));
  const start=new Date(y,m-1,1-off);
  const evByDate=indexEvents();
  for(let i=0;i<42;i++){
    const d=new Date(start);d.setDate(start.getDate()+i);
    const key=ymd(d);const out=d.getMonth()!==m-1;
    if(i===35&&out)break;
    const cell=h('div',{class:'day'+(out?' out':'')+(key===today?' today':'')+(wd(d)===6?' sun':''),onclick:e=>openEvent(null,key,null,{x:e.clientX,y:e.clientY})},[h('span',{class:'n'},[String(d.getDate())])]);
    (evByDate[key]||[]).forEach(ev=>{
      const cf=!ev.allDay&&eventConflicts(ev).some(c=>c.date===key);
      // 구글 이벤트는 점선 테두리(.g), 종일 이벤트는 날짜 상단 한 줄(.allday, 정렬로 맨 위)
      const tmp=!ev.google&&G.status!=='on'; // 미연결 상태의 로컬 약속 = 임시 배지 (구글/로컬 구분 표기는 그 외에 없음)
      cell.appendChild(h('div',{class:'ev'+(ev.allDay?' allday':'')+(tmp?' tmp':''),style:eventStyle('chip',ev),'data-src':ev.google?'g':'l',title:eventTip(ev),onclick:(e)=>{e.stopPropagation();openEvent(ev.src||ev,null,null,{el:e.currentTarget,x:e.clientX,y:e.clientY})}},[
        cf?h('span',{class:'cf',title:'활성 루틴과 겹침'}):null,
        tmp?h('span',{class:'tag'},['임시']):null,
        ev.allDay?null:h('span',{class:'t'},[ev.startTime]),h('span',{class:'ti'},[ev.title||'(제목 없음)'])
      ]));
    });
    grid.appendChild(cell);
  }
  body.appendChild(grid);
  main.appendChild(body);
}
function shiftMonth(n){const [y,m]=view.ym.split('-').map(Number);const d=new Date(y,m-1+n,1);view.ym=d.getFullYear()+'-'+pad(d.getMonth()+1);render()}
function indexEvents(){ // 로컬 약속 + (연결돼 있으면) 구글 이벤트 조각을 날짜별로. 종일 먼저, 그다음 시작 시간순
  const idx={};const push=(k,ev)=>(idx[k]=idx[k]||[]).push(ev);
  for(const ev of S.events){
    const segs=eventSegs(ev);
    if(segs.length===2&&segs[0].part==='head'){ // 자정 넘김: 두 조각, 둘 다 src 로 원본을 가리켜 같은 편집 모달을 연다
      push(segs[0].date,{...ev,startDate:segs[0].date,endDate:segs[0].date,endTime:'24:00',seg:'head',src:ev});
      push(segs[1].date,{...ev,startDate:segs[1].date,endDate:segs[1].date,startTime:'00:00',seg:'tail',src:ev});
    }else for(const sg of segs)push(sg.date,ev);
  }
  if(G.status==='on')for(const ev of G.events){let d=parse(ev.startDate),e=parse(ev.endDate);if(e<d)e=new Date(d);for(;d<=e;d.setDate(d.getDate()+1))push(ymd(d),ev)}
  for(const k in idx)idx[k].sort((a,b)=>(b.allDay?1:0)-(a.allDay?1:0)||a.startTime.localeCompare(b.startTime));
  return idx;
}

/* week */
function renderWeek(main){
  view.weekStart=weekStartOf(view.weekStart||new Date());const ws=view.weekStart;const we=new Date(ws);we.setDate(ws.getDate()+6);
  ensureGoogleEvents(ymd(ws).slice(0,7));
  const m1=ws.getMonth()+1,m2=we.getMonth()+1; // 제목은 그 주가 속한 달. 두 달에 걸치면 "9월–10월" (연도는 주 시작일 기준)
  const bar=calBar([h('span',{class:'yr'},[`${ws.getFullYear()}년`]),' ',h('b',null,[m1===m2?`${m1}월`:`${m1}월–${m2}월`])],
    {prev:()=>{view.weekStart.setDate(view.weekStart.getDate()-7);render()},next:()=>{view.weekStart.setDate(view.weekStart.getDate()+7);render()},today:()=>{view.weekStart=weekStartOf(new Date());render()}},null);
  main.appendChild(bar);
  const dates=[];for(let i=0;i<7;i++){const d=new Date(ws);d.setDate(ws.getDate()+i);dates.push(d)}
  main.appendChild(timeGridBody(dates,'week:'+ymd(ws)));
}

/* day: 주간과 같은 시간축에 컬럼 하나 (드래그 편집 없음) */
function renderDay(main){
  const d=parse(view.day);
  ensureGoogleEvents(view.day.slice(0,7));
  const bar=calBar([h('b',null,[`${d.getMonth()+1}월 ${d.getDate()}일`]),' ',h('span',{class:'yr'},[`${DAYS[wd(d)]}요일`])],
    {prev:()=>shiftDay(-1),next:()=>shiftDay(1),today:()=>{view.day=today;render()}},
    h('button',{class:'primary',onclick:e=>openEvent(null,view.day,null,{el:e.currentTarget,x:e.clientX,y:e.clientY})},['+ 약속']));
  main.appendChild(bar);
  main.appendChild(timeGridBody([d],'day:'+view.day));
}
function shiftDay(n){const d=parse(view.day);d.setDate(d.getDate()+n);view.day=ymd(d);render()}

// 시간축 그리드 본문 (주간 7열 / 일간 1열 공용): 범례 + 종일 줄 + 접힌 띠 + 활성 루틴 조각(흐림, 배경) + 약속 조각(채움) + 빈 시간 드래그로 약속 생성
function timeGridBody(dates,key){
  const body=h('div',{class:'body'});
  const act=S.pages.filter(p=>p.active);
  if(!act.length)body.appendChild(h('div',{class:'notice'},['활성화된 루틴 페이지가 없어요. 왼쪽 목록에서 스위치를 켜면 루틴이 함께 보여요.'])); // 그리드는 항상 표시
  const lg=h('div',{class:'legend'});
  act.forEach(p=>lg.appendChild(h('span',null,[h('i',{style:'background:'+PCOL[p.color%PCOL.length]}),p.name])));
  // 연결 중이고 캘린더 목록이 있으면 읽는 캘린더(primary + 체크한 것)를 이름+색으로. 로컬 약속 칩은 미연결이거나 로컬 약속이 남아 있을 때만
  if(G.status==='on'&&G.calendars)readCalendars().forEach(c=>lg.appendChild(h('span',{class:'cal','data-cal':c.id},[h('i',{style:'background:'+calColorCss(c)}),c.name])));
  if(G.status!=='on'||!G.calendars||S.events.length)lg.appendChild(h('span',{class:'loc'},[h('i',{style:eventStyle()}),'약속']));
  body.appendChild(lg);
  // 설정 범위 밖 시간은 위아래 띠로 접는다. 펼치면(그 주/그 날에서만) 그쪽 범위가 그리드에 포함된다
  const base0=cfg('dayStart'),base1=cfg('dayEnd');const ex=expandFor(key);
  const H0=ex.top?0:base0,H1=ex.bottom?24:base1,SLOT=30;const hours=H1-H0;const nslots=hours*60/SLOT;
  const cy=hr=>`calc(var(--px) * ${hr})`;const height=cy(hours); // 세로 좌표는 시간당 높이 --px 기준 (fitGrids 가 정함)
  const n=dates.length;
  const wrap=h('div',{class:'wwrap'});
  const grid=h('div',{class:'wgrid'+(n===1?' dgrid':''),style:`grid-template-columns:48px repeat(${n},minmax(0,1fr))`,'data-hours':hours});
  const PXv=()=>parseFloat(getComputedStyle(grid).getPropertyValue('--px'))||44; // 드래그 픽셀 계산용 현재 시간당 px
  grid.appendChild(h('div',{class:'whd'},['']));
  dates.forEach(d=>grid.appendChild(h('div',{class:'whd'+(ymd(d)===today?' today':'')},[h('span',{class:'wd'},[DAYS[wd(d)]]),' ',h('span',{class:'n'},[String(d.getDate())])])));
  const evIdx=indexEvents();
  // 종일 이벤트 줄: 하나라도 있으면 헤더 아래에 한 줄 추가
  const adWeek=dates.map(d=>(evIdx[ymd(d)]||[]).filter(ev=>ev.allDay));
  if(adWeek.some(a=>a.length)){
    grid.appendChild(h('div',{class:'wad lab'},['종일']));
    adWeek.forEach(list=>grid.appendChild(h('div',{class:'wad'},list.map(ev=>h('div',{class:'ev allday',style:eventStyle(null,ev),'data-src':ev.google?'g':'l',title:eventTip(ev),onclick:e=>openEvent(ev.src||ev,null,null,{el:e.currentTarget,x:e.clientX,y:e.clientY})},[h('span',{class:'ti'},[ev.title])])))));
  }
  // 접힌 띠: [lo,hi) 시간대에 걸친 루틴·약속 개수를 세서 표시. 아무것도 없으면 아주 얇게
  const countHidden=(lo,hi)=>{const rt=new Set(),ev=new Set();
    dates.forEach(d=>{const dow=wd(d);
      act.forEach(p=>p.items.forEach(it=>itemSegs(it).forEach(sg=>{if(sg.day===dow&&overlap(sg.s,sg.e,lo,hi))rt.add(it.id)})));
      (evIdx[ymd(d)]||[]).forEach(e=>{if(e.allDay)return;if(overlap(toMin(e.startTime),toMin(e.endTime),lo,hi))ev.add(e.id)})});
    return {rt:rt.size,ev:ev.size}};
  const band=(side,lo,hi)=>{const open=ex[side];const c=countHidden(lo*60,hi*60);const empty=!c.rt&&!c.ev;
    const label=open?`${pad(lo)}–${pad(hi)} 펼침 · 클릭하면 접어요`:(empty?'':`${pad(lo)}–${pad(hi)} · 루틴 ${c.rt} · 약속 ${c.ev}`);
    return h('div',{class:'band '+side+(open?' open':'')+(empty&&!open?' empty':''),role:'button',title:open?'접기':`${pad(lo)}–${pad(hi)} 펼치기`,onclick:()=>toggleExpand(key,side)},[label])};
  if(base0>0)grid.appendChild(band('top',0,base0));
  const tc=h('div',{class:'tcol first',style:'height:'+height});
  for(let hr=H0;hr<H1;hr++)tc.appendChild(h('div',{class:'hrlab',style:'top:'+cy(hr-H0)},[pad(hr)+':00'])); // 시간 축 열에는 가로선 없이 라벨만
  grid.appendChild(tc);
  const cols=[]; // 날짜 열 엘리먼트 (약속 블록을 다른 날로 끌 때 참조)
  const dayAt=x=>{for(let j=0;j<n;j++){if(x<cols[j].getBoundingClientRect().right)return j}return n-1};
  dates.forEach((d,i)=>{
    const col=h('div',{class:'tcol',style:'height:'+height});cols[i]=col;
    for(let hr=H0;hr<=H1;hr++)col.appendChild(h('div',{class:'hrline',style:'top:'+cy(hr-H0)}));
    const blocks=[];
    const dow=wd(d);
    act.forEach(p=>p.items.forEach(it=>itemSegs(it).forEach(sg=>{ // 자정 넘김 루틴은 그 요일 하단 + 다음 요일 상단 두 조각
      if(sg.day!==dow)return;
      const s=Math.max(sg.s,H0*60),e=Math.min(sg.e,H1*60);if(e<=s)return;
      blocks.push({s,e,it,p,part:sg.part});
    })));
    const lay=layoutOverlaps(blocks);
    blocks.forEach(({s,e,it,p,part},k)=>{
      const {col:c,n}=lay[k];
      // 겹치는 묶음은 폭을 n등분해 나란히. 겹치지 않으면(n=1) 기본 left/right 그대로. 3개 이상 겹치면 라벨 생략, title 툴팁만
      const split=n>1?`;right:auto;left:calc(3px + (100% - 6px) * ${c} / ${n});width:calc((100% - 6px) / ${n} - ${c<n-1?2:0}px)`:'';
      col.appendChild(h('div',{class:'blk rt'+(part==='head'?' seg-head':part==='tail'?' seg-tail':''),style:`top:${cy((s-H0*60)/60)};height:calc(var(--px) * ${(e-s)/60} - 2px);${blockStyle(p,it.label)}${split}`,title:`${p.name} · ${it.start}–${it.end}${toMin(it.end)<toMin(it.start)?' (다음 날)':''} ${it.label||''}`},[n>=3?null:h('div',{class:'l'},[it.label||p.name])]));
    });
    (evIdx[ymd(d)]||[]).forEach(ev=>{
      if(ev.allDay)return; // 종일은 위 줄에
      const s=Math.max(toMin(ev.startTime),H0*60),e=Math.min(toMin(ev.endTime),H1*60);if(e<=s)return;
      const cf=eventConflicts(ev).some(c=>c.date===ymd(d));
      const tmp=!ev.google&&G.status!=='on';
      const segCls=ev.seg==='head'?' seg-head':ev.seg==='tail'?' seg-tail':ev.seg==='mid'?' seg-mid':'';
      // 약속 블록 조작 (편집 그리드 루틴 블록과 같은 규칙): 본체 드래그=이동(주간은 다른 날 열로도), 상·하단 6px(.rs)=시작/끝 조절, 30분 스냅, 최소 30분.
      // 5px 미만 움직임은 클릭 → 편집 팝오버 (pointerup 에서 연다, onclick 없음). pointerdown 은 열(드래그 생성)로 전파하지 않는다.
      // 종일(위 줄)과 조각(seg: 자정 넘김·여러 날 구글 이벤트)은 클릭만. 드래그 중엔 eventConflicts 로 겹침을 계산해 .cf 테두리를 미리 보여준다
      const movable=!ev.seg&&!(ev.cal&&isReadOnlyCal(ev.cal)); // 조각과 읽기 전용 캘린더 일정은 클릭만
      const lbl=h('div',{class:'l'},[(tmp?'임시 · ':'')+(ev.title||'(제목 없음)')]);
      const blk=h('div',{class:'blk evb'+(cf?' cf':'')+segCls+((e-s)>=60?' tall':'')+(movable?' mv':''),'data-src':ev.google?'g':'l','data-id':ev.id,style:`top:${cy((s-H0*60)/60)};height:calc(var(--px) * ${(e-s)/60} - 2px);${eventStyle(null,ev)}`,title:eventTip(ev,cf?' · 활성 루틴과 겹침':'')},
        [lbl,(e-s)>=60?h('div',{class:'tm'},[ev.startTime+'–'+ev.endTime]):null,movable?h('div',{class:'rs t'}):null,movable?h('div',{class:'rs b'}):null]);
      let dg=null;
      const open=pe=>openEvent(ev.src||ev,null,null,{el:blk,x:pe.clientX,y:pe.clientY});
      const paintBlk=()=>{
        const ps=Math.max(dg.s,H0*60),pe=Math.min(dg.e,H1*60);const PX=PXv();
        blk.style.top=((ps-H0*60)/60*PX)+'px';blk.style.height=Math.max(0,(pe-ps)/60*PX-2)+'px';
        blk.style.transform=(dg.day===dg.day0?'':`translateX(${cols[dg.day].offsetLeft-cols[dg.day0].offsetLeft}px) `)+(dg.moved?'scale(1.02)':''); // 잡는 순간 1.02배 (+ .dragging 그림자)
        lbl.textContent=fromMin(dg.s)+'–'+fromMin(dg.e);
        const dk=ymd(dates[dg.day]);
        blk.classList.toggle('cf',eventConflicts({startDate:dk,endDate:dk,startTime:fromMin(dg.s),endTime:fromMin(dg.e)}).length>0);
      };
      blk.addEventListener('pointerdown',pe=>{
        pe.stopPropagation();
        if(pe.button!==0&&pe.pointerType==='mouse')return;
        if(!movable){dg={click:true};return}
        const t=pe.target.classList;const mode=t.contains('rs')?(t.contains('t')?'top':'bottom'):'move';
        const s0=toMin(ev.startTime),e0=toMin(ev.endTime);
        dg={mode,x0:pe.clientX,y0:pe.clientY,s0,e0,day0:i,s:s0,e:e0,day:i,moved:false};
        try{blk.setPointerCapture(pe.pointerId)}catch(x){}
      });
      blk.addEventListener('pointermove',pe=>{
        if(!dg||dg.click)return;
        const dx=pe.clientX-dg.x0,dy=pe.clientY-dg.y0;
        if(!dg.moved){if(Math.hypot(dx,dy)<5)return;dg.moved=true;blk.classList.add('dragging')}
        const dm=Math.round(dy/(PXv()*SLOT/60))*SLOT;const END=Math.min(H1*60,1439); // time 입력은 24:00 을 못 보여주므로 23:59 까지
        if(dg.mode==='move'){ // 이동은 길이를 유지한다: 끝이 END 를 넘지 않는 마지막 30분 칸까지만
          const dur=dg.e0-dg.s0;const maxS=Math.max(H0*60,Math.floor((END-dur)/SLOT)*SLOT);
          dg.s=Math.min(Math.max(dg.s0+dm,H0*60),maxS);dg.e=Math.min(dg.s+dur,END);dg.day=n>1?dayAt(pe.clientX):i}
        else if(dg.mode==='top')dg.s=Math.min(Math.max(dg.s0+dm,H0*60),Math.max(H0*60,Math.min(dg.e0-SLOT,H1*60-SLOT)));
        else dg.e=Math.min(Math.max(dg.e0+dm,dg.s0+SLOT),END);
        paintBlk();
      });
      blk.addEventListener('pointerup',pe=>{
        if(!dg)return;const cur=dg;dg=null;
        if(cur.click||!cur.moved){open(pe);return}
        blk.classList.remove('dragging');
        if(cur.s===cur.s0&&cur.e===cur.e0&&cur.day===cur.day0){render();return} // 제자리에 놓음 → 다시 그려 원위치
        commitEventDrag(ev,{dayDelta:cur.day-cur.day0,startTime:fromMin(cur.s),endTime:fromMin(cur.e)});
      });
      blk.addEventListener('pointercancel',()=>{if(!dg)return;dg=null;render()});
      col.appendChild(blk);
    });
    // 빈 시간(또는 배경인 루틴 블록 위) 드래그 → 약속 생성. 편집 그리드와 같은 30분 스냅·고스트. 5px 미만 움직임은 클릭 = 기본 길이
    let drag=null,ghost=null;
    const slotAt=ev=>{const r=col.getBoundingClientRect();return Math.min(nslots-1,Math.max(0,Math.floor((ev.clientY-r.top)/(PXv()*SLOT/60))))};
    const paint=()=>{const SPX=PXv()*SLOT/60;const a=Math.min(drag.s,drag.e),b=Math.max(drag.s,drag.e)+1;ghost.style.top=(a*SPX)+'px';ghost.style.height=((b-a)*SPX-2)+'px';ghost.textContent='';ghost.appendChild(h('div',{class:'l'},[fromMin(H0*60+a*SLOT)+'–'+fromMin(H0*60+b*SLOT)]))};
    col.addEventListener('pointerdown',ev=>{
      if(ev.button!==0&&ev.pointerType==='mouse')return;
      drag={s:slotAt(ev),e:slotAt(ev),x0:ev.clientX,y0:ev.clientY,moved:false};col.setPointerCapture(ev.pointerId);
      ghost=h('div',{class:'blk evb ghost',style:eventStyle(null,G.status==='on'?{google:true,cal:primaryCal()}:null)});col.appendChild(ghost);paint();
    });
    col.addEventListener('pointermove',ev=>{if(!drag)return;if(!drag.moved&&Math.hypot(ev.clientX-drag.x0,ev.clientY-drag.y0)>=5)drag.moved=true;drag.e=slotAt(ev);paint()});
    const finish=(pe)=>{
      if(!drag)return;const dg=drag;drag=null;ghost&&ghost.remove();ghost=null;
      const a=Math.min(dg.s,dg.e),b=Math.max(dg.s,dg.e)+1;
      const st=H0*60+a*SLOT;
      const en=Math.min(dg.moved?H0*60+b*SLOT:st+cfg('defaultDur'),1439); // time 입력은 24:00 을 못 보여주므로 23:59 까지
      openEvent(null,ymd(d),{startTime:fromMin(st),endTime:fromMin(Math.max(en,st+1))},pe&&typeof pe.clientX==='number'?{x:pe.clientX,y:pe.clientY}:null); // 팝오버는 드래그를 놓은 지점 옆에
    };
    col.addEventListener('pointerup',finish);col.addEventListener('pointercancel',()=>{drag=null;ghost&&ghost.remove();ghost=null});
    grid.appendChild(col);
  });
  // 현재 시각: 오늘 컬럼에 빨간 선, 시간 축에 시각 pill (1분마다 위치 갱신)
  const nowIdx=dates.findIndex(d=>ymd(d)===today);
  if(nowIdx>=0){grid.dataset.h0=H0;const nm=new Date(),m=nm.getHours()*60+nm.getMinutes();
    if(m>=H0*60&&m<H1*60){const t=cy((m-H0*60)/60);
      tc.appendChild(h('div',{class:'nowpill',style:'top:'+t},[pad(nm.getHours())+':'+pad(nm.getMinutes())]));
      grid.querySelectorAll('.tcol:not(.first)')[nowIdx].appendChild(h('div',{class:'nowline',style:'top:'+t}))}}
  if(base1<24)grid.appendChild(band('bottom',base1,24));
  wrap.appendChild(grid);body.appendChild(wrap);
  return body;
}

// 주간·일간 약속 블록을 드래그로 옮기거나 늘린 결과를 저장한다. 로컬 약속은 날짜 범위를 dayDelta 만큼 옮기고 시간을 바꿔 save().
// 구글 이벤트는 start/end 만 PATCH 하고 응답(갱신된 이벤트)으로 G.events 의 그 gid 조각을 갈아끼운다(재조회 없음; 응답이 이상하면 재조회).
// 실패하면 상태를 바꾸지 않고 render() 로 원위치 + 토스트. 반복 일정은 인스턴스 id 라 이 일정만 옮겨진다
async function commitEventDrag(ev,ch){
  const shift=(dateStr,k)=>{const x=parse(dateStr);x.setDate(x.getDate()+k);return ymd(x)};
  if(ev.google){
    const raw=ev.raw;const d0=draftFromGoogle(raw);
    const body=toGoogleBody({title:d0.title,note:d0.note,startDate:shift(d0.startDate,ch.dayDelta),endDate:shift(d0.endDate,ch.dayDelta),startTime:ch.startTime,endTime:ch.endTime,allDay:false});
    try{
      const res=await gapiCall('PATCH',gEventUrl(raw.id,ev.cal&&ev.cal.id),{start:body.start,end:body.end});
      if(res&&res.id)replaceGoogleEvent(ev,toLocalEvents(res,ev.cal));else invalidateGoogle(ev.cal&&ev.cal.id);
      pendingSettle=ev.id;render();
    }catch(e){render();toast('구글 캘린더 오류: '+(e&&e.message?e.message:String(e)))}
    return;
  }
  const src=ev.src||ev;
  src.startDate=shift(src.startDate,ch.dayDelta);src.endDate=shift(src.endDate,ch.dayDelta);src.startTime=ch.startTime;src.endTime=ch.endTime;
  pendingSettle=src.id;save();render();
}
// 같은 요일에서 겹치는 블록을 나란히 놓기 위한 열 배치 (구글 캘린더 방식).
// 시작 시간순(같으면 긴 것 먼저)으로 훑으며 서로 이어져 겹치는 묶음(클러스터)을 만들고,
// 묶음 안에서는 비어 있는 첫 열에 넣는다. 결과 n = 묶음의 열 수 → 폭을 n등분.
function layoutOverlaps(blocks){ // blocks: [{s,e}] (분) → 같은 순서로 [{col,n}]
  const order=blocks.map((_,i)=>i).sort((a,b)=>blocks[a].s-blocks[b].s||blocks[b].e-blocks[a].e);
  const out=new Array(blocks.length);
  let cluster=[],colEnds=[],clusterEnd=-1;
  const flush=()=>{cluster.forEach(i=>out[i].n=colEnds.length);cluster=[];colEnds=[];clusterEnd=-1};
  for(const i of order){
    const b=blocks[i];
    if(cluster.length&&b.s>=clusterEnd)flush();
    let c=colEnds.findIndex(end=>end<=b.s);
    if(c<0){c=colEnds.length;colEnds.push(b.e)}else colEnds[c]=b.e;
    out[i]={col:c,n:1};cluster.push(i);clusterEnd=Math.max(clusterEnd,b.e);
  }
  flush();
  return out;
}

/* page editor */
function renderPage(main){
  const p=S.pages.find(x=>x.id===view.pageId);
  if(!p){view.type='month';renderMonth(main);return}
  const bar=h('div',{class:'bar'},[
    h('h2',null,['루틴 페이지']),
    h('span',{class:'sp'}),
    h('button',{class:p.active?'':'primary',onclick:()=>togglePage(p)},[p.active?'비활성화':'활성화']),
    h('button',{class:'quiet danger',onclick:()=>{if(confirm(`「${p.name}」 페이지를 삭제할까요?`)){S.pages=S.pages.filter(x=>x!==p);save();if(G.pageCals[p.id]){showPageCal(p.id,false);setPageSig(p.id,null);toast('구글의 세부 캘린더는 숨겨 두기만 했어요. 완전히 지우려면 구글 캘린더의 설정에서 삭제하세요.')}view.type='month';render()}}},['삭제'])
  ]);
  main.appendChild(bar);
  const body=h('div',{class:'body'});const ed=h('div',{class:'pedit'});
  const sw=h('div',{class:'swatches'});
  PCOL.forEach((c,i)=>sw.appendChild(h('button',{class:i===p.color?'sel':'',style:'background:'+c,title:'색',onclick:()=>{p.color=i;save();render()}})));
  ed.appendChild(h('div',{class:'row'},[
    h('input',{type:'text',value:p.name,placeholder:'페이지 이름 (예: 학교 시간표, 운동)',oninput:(e)=>{p.name=e.target.value;save()},onchange:()=>render()}),
    sw
  ]));
  // 같은 이름끼리 같은 색 (page.colorByLabel)
  ed.appendChild(h('div',{class:'row',style:'margin-top:6px'},[
    h('button',{class:'tg'+(p.colorByLabel?' on':''),role:'switch','aria-checked':p.colorByLabel?'true':'false',onclick:()=>{pendingKnob={id:'tg',from:p.colorByLabel};p.colorByLabel=!p.colorByLabel;save();render()}},[h('span',{class:'sw','data-sw':'tg'},[h('i',{class:'knob'})]),'같은 이름끼리 같은 색']),
    h('span',{class:'hint',style:'margin:0'},['켜면 라벨마다 페이지 색의 밝기·채도를 바꿔 배정해요. 이름 없는 블록은 기본색.'])
  ]));
  if(G.status==='on'){ // 구글의 세부 캘린더로 올리기
    const linked=!!G.pageCals[p.id],same=linked&&getPageSigs()[p.id]===pageSig(p);
    ed.appendChild(h('div',{class:'row gup',style:'margin-top:6px'},[
      h('button',{class:same?'':'primary',...(pageBusy?{disabled:''}:{}),onclick:()=>uploadPage(p)},[pageBusy===p.id?'올리는 중…':linked?'구글 캘린더에 다시 올리기':'구글 캘린더에 올리기']),
      h('span',{class:'hint',style:'margin:0'},[!linked?'이 페이지 이름의 세부 캘린더를 만들고, 루틴을 매주 반복 일정으로 넣어요.':same?'올린 내용과 같아요. 페이지를 켜고 끄면 구글에서도 보이고 숨겨져요.':'올린 뒤 바뀐 것이 있을 수 있어요. 누르면 바뀐 것만 고쳐요.'])
    ]));
  }
  ed.appendChild(h('p',{class:'sub',style:'margin-top:8px'},['빈 칸을 드래그하면 루틴이 생겨요 (30분 단위). 블록을 끌면 이동, 위·아래 가장자리를 끌면 시간 조절. 클릭하면 이름 수정·삭제·요일 복제. 흐린 블록은 다른 활성 페이지의 루틴.']));
  ed.appendChild(renderEditGrid(p));
  ed.appendChild(h('p',{class:'sub'},['목록에서 시간을 정확히 고칠 수 있어요. 끝 시간을 시작보다 이르게 두면 다음 날까지 이어지는 루틴이 돼요.']));
  const tbl=h('table');
  tbl.appendChild(h('tr',null,[h('th',null,['요일']),h('th',null,['시작']),h('th',null,['끝']),h('th',null,['이름']),h('th',null,[''])]));
  const sorted=[...p.items].sort((a,b)=>dayPos(a.day)-dayPos(b.day)||(a.start||'').localeCompare(b.start||''));
  sorted.forEach(it=>{
    const tr=h('tr');
    const sel=h('select',{onchange:(e)=>{it.day=Number(e.target.value);save()}});
    dayOrder().forEach(i=>sel.appendChild(h('option',{value:i,...(i===it.day?{selected:''}:{})},[DAYS[i]])));
    tr.appendChild(h('td',{class:'w1'},[sel]));
    tr.appendChild(h('td',{class:'w2'},[h('input',{type:'time',value:it.start,onchange:(e)=>{it.start=e.target.value;save()}})]));
    tr.appendChild(h('td',{class:'w2'},[h('input',{type:'time',value:it.end,onchange:(e)=>{it.end=e.target.value;save()}})]));
    tr.appendChild(h('td',null,[h('input',{type:'text',value:it.label||'',placeholder:'예: 알고리즘 수업',oninput:(e)=>{it.label=e.target.value;save()}})]));
    tr.appendChild(h('td',{class:'w3'},[h('button',{class:'quiet',title:'삭제',onclick:()=>{p.items=p.items.filter(x=>x!==it);save();render()}},['✕'])]));
    tbl.appendChild(tr);
  });
  ed.appendChild(tbl);
  if(!p.items.length)ed.appendChild(h('p',{class:'hint'},['아직 루틴이 없어요. 아래에서 추가하세요.']));
  ed.appendChild(h('div',{class:'row',style:'margin-top:10px'},[
    h('button',{onclick:()=>{const last=sorted[sorted.length-1];p.items.push({id:uid(),day:last?last.day:0,start:last?last.end:'09:00',end:last?fromMin(Math.min(toMin(last.end)+60,1439)):'10:00',label:''});save();render()}},['+ 루틴 추가']),
    h('button',{onclick:()=>{const src=sorted.filter(x=>x.day===0);if(!src.length){toast('복사할 월요일 루틴이 없어요');return}for(let d=1;d<5;d++)src.forEach(x=>p.items.push({...x,id:uid(),day:d}));save();render()}},['월요일을 평일에 복사']),
  ]));
  ed.appendChild(h('p',{class:'hint'},['표시 순서는 요일·시작 시간 순으로 자동 정렬돼요. 이 페이지가 켜져 있을 때만 약속과의 겹침을 검사합니다.']));
  body.appendChild(ed);main.appendChild(body);
}

/* edit grid: drag to paint routines */
let pendingEdit=null; // {itemId,isNew} — opened after render
function renderEditGrid(p){
  // 설정 범위 밖 시간은 위아래 띠로 접는다 (이 페이지에서만 펼침)
  const key='page:'+p.id;const base0=cfg('dayStart'),base1=cfg('dayEnd');const ex=expandFor(key);
  const H0=ex.top?0:base0,H1=ex.bottom?24:base1,SLOT=30;const hours=H1-H0;const nslots=hours*60/SLOT;
  const cy=hr=>`calc(var(--px) * ${hr})`;const height=cy(hours); // 세로 좌표는 시간당 높이 --px 기준 (fitGrids 가 정함)
  const order=dayOrder();
  const wrap=h('div',{class:'egwrap'});const grid=h('div',{class:'egrid','data-hours':hours});
  const PXv=()=>parseFloat(getComputedStyle(grid).getPropertyValue('--px'))||40; // 드래그·리사이즈 픽셀 계산용 현재 시간당 px
  grid.appendChild(h('div',{class:'whd'},['']));
  order.forEach(d=>grid.appendChild(h('div',{class:'whd'},[h('span',{class:'wd'},[DAYS[d]])])));
  const countHidden=(lo,hi)=>{const rt=new Set();p.items.forEach(it=>itemSegs(it).forEach(sg=>{if(overlap(sg.s,sg.e,lo,hi))rt.add(it.id)}));return rt.size};
  const band=(side,lo,hi)=>{const open=ex[side];const n=countHidden(lo*60,hi*60);
    const label=open?`${pad(lo)}–${pad(hi)} 펼침 · 클릭하면 접어요`:(n?`${pad(lo)}–${pad(hi)} · 루틴 ${n}`:'');
    return h('div',{class:'band '+side+(open?' open':'')+(!n&&!open?' empty':''),role:'button',title:open?'접기':`${pad(lo)}–${pad(hi)} 펼치기`,onclick:()=>toggleExpand(key,side)},[label])};
  if(base0>0)grid.appendChild(band('top',0,base0));
  const tc=h('div',{class:'tcol first',style:'height:'+height});
  for(let hr=H0;hr<H1;hr++)tc.appendChild(h('div',{class:'hrlab',style:'top:'+cy(hr-H0)},[pad(hr)+':00'])); // 시간 축 열에는 가로선 없이 라벨만
  grid.appendChild(tc);
  const col=PCOL[p.color%PCOL.length];
  const others=activeItems(p.id);
  // 같은 페이지 안에서 서로 겹치는 아이템 (경고 테두리 + 툴팁). 조각 단위로 비교하므로 자정 넘김도 다음 요일에서 검사된다
  const ovl=new Set();
  const its=p.items.filter(it=>it.start&&it.end);
  for(let a=0;a<its.length;a++)for(let b=a+1;b<its.length;b++){const x=its[a],y=its[b];
    if(itemSegs(x).some(sa=>itemSegs(y).some(sb=>sa.day===sb.day&&overlap(sa.s,sa.e,sb.s,sb.e)))){ovl.add(x.id);ovl.add(y.id)}}
  const cols=[]; // 요일 컬럼 엘리먼트 (블록을 다른 요일로 옮길 때 참조)
  const dayAt=x=>{for(const d of order){if(x<cols[d].getBoundingClientRect().right)return d}return order[6]};
  const clip=(sg)=>{const s=Math.max(sg.s,H0*60),e=Math.min(sg.e,H1*60);return e<=s?null:{s,e}};
  const wrapNote=it=>toMin(it.end)<toMin(it.start)?' (다음 날)':'';
  for(const day of order){
    const c=h('div',{class:'tcol',style:'height:'+height,'data-day':day});cols[day]=c;
    for(let hr=H0;hr<=H1;hr++){c.appendChild(h('div',{class:'hrline',style:'top:'+cy(hr-H0)}));if(hr<H1)c.appendChild(h('div',{class:'hrline half',style:'top:'+cy(hr-H0+.5)}))}
    others.forEach(it=>itemSegs(it).forEach(sg=>{
      if(sg.day!==day)return;const r=clip(sg);if(!r)return;
      c.appendChild(h('div',{class:'blk other'+(sg.part==='head'?' seg-head':sg.part==='tail'?' seg-tail':''),style:`top:${cy((r.s-H0*60)/60)};height:calc(var(--px) * ${(r.e-r.s)/60} - 2px);${blockStyle(it.page,it.label,false)}`},[h('div',{class:'l'},[it.page.name])]));
    }));
    p.items.forEach(it=>itemSegs(it).forEach(sg=>{
      if(sg.day!==day)return;const r=clip(sg);if(!r)return;
      const isOvl=ovl.has(it.id);
      if(sg.part==='tail'){ // 자정을 넘긴 꼬리 조각: 다음 요일 상단. 클릭하면 같은 이름 편집기, 드래그는 본체에서
        c.appendChild(h('div',{class:'blk tail seg-tail'+(isOvl?' ovl':''),'data-tail':it.id,style:`top:${cy((r.s-H0*60)/60)};height:calc(var(--px) * ${(r.e-r.s)/60} - 2px);${blockStyle(p,it.label)}`,title:(isOvl?'같은 페이지 루틴과 겹침 · ':'')+`${it.start}–${it.end} (다음 날) ${it.label||''}`,onpointerdown:e=>e.stopPropagation(),onclick:e=>{e.stopPropagation();openLabelEditor(p,it,false,grid)}},[h('div',{class:'l'},[it.label||'(이름 없음)'])]));
        return;
      }
      const s=r.s,e=r.e;
      const lbl=h('div',{class:'l'},[it.label||'(이름 없음)']);
      const blk=h('div',{class:'blk'+(isOvl?' ovl':'')+(sg.part==='head'?' seg-head':''),'data-id':it.id,style:`top:${cy((s-H0*60)/60)};height:calc(var(--px) * ${(e-s)/60} - 2px);${blockStyle(p,it.label)}`,title:(isOvl?'같은 페이지 루틴과 겹침 · ':'')+`${it.start}–${it.end}${wrapNote(it)} ${it.label||''}`},[lbl,h('div',{class:'rs t'}),h('div',{class:'rs b'})]);
      // 블록 조작: 본체 드래그=이동(다른 요일로도), 상단/하단 6px(.rs)=시작/끝 시간 조절. 30분 스냅, 최소 30분.
      // 하단을 24:00 넘겨 당기면 end < start 로 저장돼 다음 날까지 이어진다. 5px 미만 움직임으로 놓으면 클릭 → 이름 편집기.
      let d=null;
      const endStr=m=>fromMin(m>1440?m-1440:m);
      const paintBlk=()=>{
        const s=Math.max(d.s,H0*60),e=Math.min(d.e,H1*60);
        const PX=PXv();blk.style.top=((s-H0*60)/60*PX)+'px';blk.style.height=Math.max(0,(e-s)/60*PX-2)+'px';
        blk.style.transform=(d.day===d.day0?'':`translateX(${cols[d.day].offsetLeft-cols[d.day0].offsetLeft}px) `)+(d.moved?'scale(1.02)':''); // 잡는 순간 1.02배 (+ .dragging 그림자)
        lbl.textContent=fromMin(d.s)+'–'+endStr(d.e);
      };
      blk.addEventListener('pointerdown',ev=>{
        ev.stopPropagation();
        if(ev.button!==0&&ev.pointerType==='mouse')return;
        settleLabelEditor(it);
        const t=ev.target.classList;const mode=t.contains('rs')?(t.contains('t')?'top':'bottom'):'move';
        const s0=toMin(it.start);let e0=toMin(it.end);if(e0<s0)e0+=1440; // 자정 넘김은 끝을 다음 날 기준 분으로
        d={mode,x0:ev.clientX,y0:ev.clientY,s0,e0,day0:day,s:s0,e:e0,day,moved:false};
        blk.setPointerCapture(ev.pointerId);
      });
      blk.addEventListener('pointermove',ev=>{
        if(!d)return;
        const dx=ev.clientX-d.x0,dy=ev.clientY-d.y0;
        if(!d.moved){if(Math.hypot(dx,dy)<5)return;d.moved=true;blk.classList.add('dragging')}
        const dm=Math.round(dy/(PXv()*SLOT/60))*SLOT;
        if(d.mode==='move'){
          const dur=d.e0-d.s0;const wrapped=d.e0>1440;
          const maxS=wrapped?H1*60-SLOT:Math.max(H0*60,H1*60-dur); // 넘김 블록은 시작만 보이는 범위 안에 두고 길이를 유지
          d.s=Math.min(Math.max(d.s0+dm,H0*60),maxS);d.e=d.s+dur;d.day=dayAt(ev.clientX);
        }else if(d.mode==='top'){
          d.s=Math.min(Math.max(d.s0+dm,H0*60),Math.max(H0*60,Math.min(d.e0-SLOT,H1*60-SLOT)));
        }else{
          d.e=Math.min(Math.max(d.e0+dm,d.s0+SLOT),d.s0+1440-SLOT); // 24:00 을 넘겨 당기면 다음 날로
        }
        paintBlk();
      });
      blk.addEventListener('pointerup',()=>{
        if(!d)return;const cur=d;d=null;
        if(!cur.moved){openLabelEditor(p,it,false,grid);return}
        it.start=fromMin(cur.s);it.end=endStr(cur.e);it.day=cur.day;pendingSettle=it.id;save();render();
      });
      blk.addEventListener('pointercancel',()=>{if(!d)return;d=null;render()});
      c.appendChild(blk);
    }));
    // drag to create
    let drag=null,ghost=null;
    const slotAt=(ev)=>{const r=c.getBoundingClientRect();const y=ev.clientY-r.top;return Math.min(nslots-1,Math.max(0,Math.floor(y/(PXv()*SLOT/60))))};
    c.addEventListener('pointerdown',ev=>{
      if(ev.button!==0&&ev.pointerType==='mouse')return;
      closeLabelEditor();
      drag={s:slotAt(ev),e:slotAt(ev)};c.setPointerCapture(ev.pointerId);
      ghost=h('div',{class:'blk ghost',style:'background:'+col});c.appendChild(ghost);paint();
    });
    c.addEventListener('pointermove',ev=>{if(!drag)return;drag.e=slotAt(ev);paint()});
    const finish=(ev)=>{
      if(!drag)return;const a=Math.min(drag.s,drag.e),b=Math.max(drag.s,drag.e)+1;drag=null;ghost&&ghost.remove();ghost=null;
      const start=fromMin(H0*60+a*SLOT),end=fromMin(H0*60+b*SLOT);
      const it={id:uid(),day,start,end,label:''};p.items.push(it);save();
      pendingEdit={itemId:it.id,isNew:true};render();
    };
    c.addEventListener('pointerup',finish);c.addEventListener('pointercancel',()=>{drag=null;ghost&&ghost.remove();ghost=null});
    function paint(){const SPX=PXv()*SLOT/60;const a=Math.min(drag.s,drag.e),b=Math.max(drag.s,drag.e)+1;ghost.style.top=(a*SPX)+'px';ghost.style.height=((b-a)*SPX-2)+'px';ghost.innerHTML='<div class="l">'+fromMin(H0*60+a*SLOT)+'–'+fromMin(H0*60+b*SLOT)+'</div>'}
    grid.appendChild(c);
  }
  if(base1<24)grid.appendChild(band('bottom',base1,24));
  wrap.appendChild(grid);
  if(pendingEdit){const pe=pendingEdit;pendingEdit=null;const it=p.items.find(x=>x.id===pe.itemId);if(it)setTimeout(()=>openLabelEditor(p,it,pe.isNew,grid,pe),0)}
  return wrap;
}

let lblEd=null;
function closeLabelEditor(){if(lblEd){lblEd.el.remove();lblEd.blk&&lblEd.blk.classList.remove('editing');lblEd=null}}
function settleLabelEditor(keep){ // 열린 이름 편집기를 렌더 없이 확정. 새 항목이 빈 이름이면 삭제(단 keep 항목은 유지). 블록 드래그 직전에 씀
  if(!lblEd)return;
  const {p,it,isNew,inp,blk}=lblEd;const v=inp.value.trim();
  if(isNew&&!v&&it!==keep){p.items=p.items.filter(x=>x!==it);blk&&blk.remove()}else commitLabel(p,it,v);
  save();closeLabelEditor();
}
const LBLW=236; // 라벨 편집기 폭 (styles.css .lbled width 와 같게)
// 형제 블록: 같은 페이지에서 이름(정규화)·시작·끝이 같은 블록들 (자기 자신 포함). 요일 체크박스와 이름 일괄 변경의 기준
function siblingsOf(p,it){const k=labelKey(it.label);return p.items.filter(x=>x.start===it.start&&x.end===it.end&&labelKey(x.label)===k)}
function commitLabel(p,it,v){for(const x of siblingsOf(p,it))x.label=v;it.label=v}
function openLabelEditor(p,it,isNew,grid,opts){
  closeLabelEditor();
  const blk=grid.querySelector(`.blk[data-id="${it.id}"]`);if(!blk)return;
  const colEl=blk.parentElement;
  blk.classList.add('editing');
  const inp=h('input',{type:'text',value:it.label||'',placeholder:'이름 (Enter 확정, Esc 취소)'});
  const done=()=>{commitLabel(p,it,inp.value.trim());save();closeLabelEditor();render()};
  const cancel=()=>{if(isNew&&!inp.value.trim()){p.items=p.items.filter(x=>x!==it);save()}closeLabelEditor();render()};
  const del=()=>{p.items=p.items.filter(x=>x!==it);save();closeLabelEditor();render()};
  inp.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();done()}else if(e.key==='Escape'){e.preventDefault();cancel()}});
  inp.addEventListener('blur',()=>{setTimeout(()=>{if(lblEd&&lblEd.inp===inp&&!lblEd.el.contains(document.activeElement)){isNew&&!inp.value.trim()?cancel():done()}},80)});
  // 요일 체크박스: 체크 = 그 요일에 같은 이름·시작·끝의 형제가 있음. 현재 블록의 요일은 해제 불가.
  // 체크/해제하면 입력 중인 이름을 먼저 형제 전체에 확정하고, 형제를 만들거나 지운 뒤 다시 그리고 편집기를 같은 블록에 다시 연다
  const days=h('div',{class:'days'});
  const sib=siblingsOf(p,it);
  dayOrder().forEach(i=>{const d=DAYS[i];
    const has=i===it.day||sib.some(x=>x.day===i);
    const cb=h('input',{type:'checkbox',...(has?{checked:''}:{}),...(i===it.day?{disabled:''}:{}),onchange:(e)=>{
      const v=inp.value.trim();commitLabel(p,it,v);
      if(e.target.checked){if(!siblingsOf(p,it).some(x=>x.day===i))p.items.push({id:uid(),day:i,start:it.start,end:it.end,label:v})}
      else{const rm=new Set(siblingsOf(p,it).filter(x=>x.day===i&&x!==it).map(x=>x.id));p.items=p.items.filter(x=>!rm.has(x.id))}
      save();pendingEdit={itemId:it.id,isNew:false,caretEnd:true};closeLabelEditor();render();
    }});
    days.appendChild(h('label',{title:d+'요일에 같은 이름·시간 블록'},[cb,d]));
  });
  const el=h('div',{class:'lbled',onpointerdown:e=>e.stopPropagation(),onclick:e=>e.stopPropagation()},[inp,h('button',{class:'quiet',title:'삭제',onmousedown:e=>e.preventDefault(),onclick:del},['✕']),days]);
  // position: below block, keep inside grid horizontally; if it would run past the bottom, put it above the block
  const top=colEl.offsetTop+blk.offsetTop+blk.offsetHeight+4;
  const gridW=grid.scrollWidth;
  let left=colEl.offsetLeft;if(left+LBLW>gridW)left=Math.max(0,gridW-LBLW-4);
  el.style.top=top+'px';el.style.left=left+'px';
  grid.appendChild(el);
  if(top+el.offsetHeight>grid.clientHeight)el.style.top=Math.max(0,colEl.offsetTop+blk.offsetTop-el.offsetHeight-4)+'px';
  lblEd={el,inp,blk,p,it,isNew};
  inp.focus();
  if(opts&&opts.caretEnd){const n=inp.value.length;inp.setSelectionRange(n,n)}else inp.select();
}

/* =========================================================
   3. 이벤트 모달 · 약속 기본값 · 토스트
   ========================================================= */

/* event modal */
/* ---------- 하단 시트 (약속·설정 모달 공용): 딤 페이드, 스프링 진입, Esc·바깥 클릭·아래로 드래그로 닫힘 ---------- */
function openSheet(ov,md,close){
  md.insertBefore(h('div',{class:'grab','aria-hidden':'true'}),md.firstChild);
  ov.appendChild(md);document.body.appendChild(ov);
  anim(ov,{opacity:[0,1]},{duration:180,easing:'ease-out'});
  anim(md,{y:[56,0],opacity:[0,1]},{duration:250,bounce:.25});
  // 아래로 드래그: 입력·버튼·탭 위에서는 시작하지 않는다. 90px 넘게 내리면 닫고, 아니면 스프링으로 복귀
  let dg=null;
  md.addEventListener('pointerdown',ev=>{if(ev.button!==0&&ev.pointerType==='mouse')return;if(ev.target.closest('input,select,textarea,button,a,label,.stabs,.swatches,.seg,.pvbox,.tpick'))return;dg={y0:ev.clientY,dy:0};try{md.setPointerCapture(ev.pointerId)}catch(e){}md.classList.add('grabbing')});
  md.addEventListener('pointermove',ev=>{if(!dg)return;dg.dy=Math.max(0,ev.clientY-dg.y0);md.style.transform=`translateY(${dg.dy}px)`});
  const end=()=>{if(!dg)return;const dy=dg.dy;dg=null;md.classList.remove('grabbing');if(dy>90)close();else{md.style.transform='';anim(md,{y:[dy,0]},{duration:250,bounce:.3})}};
  md.addEventListener('pointerup',end);md.addEventListener('pointercancel',end);
}
function dismissSheet(ov,md){ // 닫힘: 시트는 아래로 사라지고 딤은 페이드아웃, 끝나면 제거 (두 번 호출돼도 한 번만)
  if(ov.dataset.closing)return;ov.dataset.closing='1';ov.style.pointerEvents='none';
  const m=/translateY\((-?[\d.]+)px\)/.exec(md.style.transform||'');const cur=m?Number(m[1]):0;
  Promise.all([anim(md,{y:[cur,72],opacity:[1,0]},{duration:160,easing:'ease-in',fill:'forwards'}),anim(ov,{opacity:[1,0]},{duration:160,easing:'ease-in',fill:'forwards'})]).then(()=>ov.remove());
}
/* ---------- 팝오버 (약속 추가·편집, 데스크톱 폭): 기준점 = 클릭한 블록·버튼 사각형과 클릭/드래그 끝 지점. 오른쪽 → 왼쪽 → (둘 다 안 들어가면) 지점 기준으로 두고, 팝오버의 위쪽 모서리(오른쪽에 뜨면 왼쪽 위, 왼쪽에 뜨면 오른쪽 위)를 기준점 상단에 맞춰 아래로 펼친다. 아래가 부족하면 위로 밀어 화면 안에. 폭 360, 화살표·딤 없음, Esc·바깥 클릭으로 닫힘 ---------- */
const POP_GAP=10,POP_M=12;
const usePopover=()=>innerWidth>720; // 모바일 폭은 기존 하단 시트
function anchorRects(anchor){ // 후보 사각형 순서: 요소 사각형 → 지점(1×1)
  const out=[];if(!anchor)return out;
  const el=anchor.el||(anchor instanceof Element?anchor:null);
  if(el&&el.isConnected){const r=el.getBoundingClientRect();out.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom})}
  if(typeof anchor.x==='number'&&typeof anchor.y==='number')out.push({left:anchor.x,right:anchor.x,top:anchor.y,bottom:anchor.y});
  return out;
}
function openPopover(ov,md,anchor){
  ov.classList.add('clear');md.classList.add('pop');
  ov.appendChild(md);document.body.appendChild(ov);
  const rects=anchorRects(anchor);
  if(!rects.length){const cx=innerWidth/2,cy=innerHeight/2;rects.push({left:cx,right:cx,top:cy,bottom:cy})} // 기준점 없으면 화면 가운데
  const place=()=>{
    const vw=innerWidth,vh=innerHeight,w=md.offsetWidth,hh=md.offsetHeight;
    let left=null,side='right',a=rects[0];
    for(const r of rects){ // 요소 사각형부터: 오른쪽에 들어가면 오른쪽, 아니면 왼쪽. 둘 다 안 되면 지점으로 다시
      if(r.right+POP_GAP+w<=vw-POP_M){left=r.right+POP_GAP;side='right';a=r;break}
      if(r.left-POP_GAP-w>=POP_M){left=r.left-POP_GAP-w;side='left';a=r;break}
    }
    if(left===null){a=rects[rects.length-1];side='right';left=Math.min(vw-POP_M-w,Math.max(POP_M,a.right+POP_GAP))}
    const top=Math.max(POP_M,Math.min(vh-POP_M-hh,a.top)); // 위쪽 모서리를 기준점 상단(블록 위쪽·클릭 지점)에 맞춰 아래로 펼치고, 아래가 부족하면 위로 밀어 화면 안에
    md.style.left=left+'px';md.style.top=top+'px';md.dataset.side=side;
    md.style.transformOrigin=(side==='right'?0:w)+'px 0px'; // 기준점에 닿은 위쪽 모서리에서 커지며 등장
  };
  place();
  anim(md,{scale:[.9,1],opacity:[0,1]},{duration:120,bounce:.2});
  let ro=null;try{ro=new ResizeObserver(()=>place());ro.observe(md)}catch(e){} // 충돌 경고가 늘어나 높이가 바뀌어도 화면 안에
  addEventListener('resize',place);
  md._place=place;md._popCleanup=()=>{ro&&ro.disconnect();removeEventListener('resize',place)};
}
function dismissPopover(ov,md){
  if(ov.dataset.closing)return;ov.dataset.closing='1';ov.style.pointerEvents='none';
  md._popCleanup&&md._popCleanup();
  anim(md,{scale:[1,.96],opacity:[1,0]},{duration:100,easing:'ease-in',fill:'forwards'}).then(()=>ov.remove());
}
/* ---------- 시간 휠 피커 (약속 폼): <input type=time> 대신 iOS 식 휠. 시 00~23 · 분 5분 단위 두 열, 5줄(TROW 32px), 가운데 행이 선택값 ----------
   timePickerHost(): 폼 안에 한 번에 하나만 뜨는 피커. host.field(get,set) 이 값을 보여주는 .tf 버튼을 만들고, 누르면 host.anchor(끝 시간 label) 뒤에
   .tpick 를 폼 전체 폭으로 펼친다. 조작: 휠(마우스 한 눈금 = 한 칸, 트랙패드는 TROW px 마다 한 칸), 드래그(5px 미만은 그 행 클릭), 키보드(↑↓ 한 칸,
   ←→ 열 전환, 숫자 타이핑은 그 값으로 점프 — 시는 첫 자리가 3 이상이면 바로 확정하고 분 열로, 분은 두 자리를 5분 단위로 반올림, 1.2초 지나면 버퍼 초기화,
   Enter/Esc 는 닫고 필드로 포커스, Tab 은 닫기). 바깥 클릭으로 닫힘. 값은 바뀔 때마다 set(v) 로 바로 반영된다. 스냅은 .wlist.snap 의 CSS transition
   (prefers-reduced-motion 이면 즉시). 5분 단위가 아닌 값(구글 10:07 등)은 가장 가까운 행을 보여주되 건드리기 전까지 값은 그대로 둔다 */
const TROW=32,TMINS=[0,5,10,15,20,25,30,35,40,45,50,55];
function timePickerHost(){
  const host={anchor:null,field,close,isOpen:()=>!!cur};
  let cur=null;
  const near5=m=>Math.max(0,Math.min(55,Math.round(m/5)*5));
  const clampI=(w,i)=>Math.max(0,Math.min(w.values.length-1,i));
  const onDoc=e=>{if(cur&&!cur.pick.contains(e.target)&&e.target!==cur.field)close()};
  function close(){if(!cur)return;const c=cur;cur=null;clearTimeout(c.timer);c.pick.remove();c.field.classList.remove('open');document.removeEventListener('pointerdown',onDoc,true)}
  function makeWheel(values,name){
    const list=h('div',{class:'wlist'});values.forEach(v=>list.appendChild(h('div',{class:'wrow'},[pad(v)])));
    const el=h('div',{class:'wheel','data-col':name},[list]);
    const w={el,values,idx:0,onchange:null,activate:null,
      paint(off,snap){list.classList.toggle('snap',!!snap);list.style.transform=`translateY(${(2-w.idx)*TROW-(off||0)}px)`;[...list.children].forEach((r,k)=>r.classList.toggle('on',k===w.idx))},
      set(i,snap){w.idx=clampI(w,i);w.paint(0,snap)},
      step(n){const i=clampI(w,w.idx+n);if(i===w.idx)return;w.idx=i;w.paint(0,true);w.onchange&&w.onchange()}};
    let acc=0,dg=null;
    el.addEventListener('wheel',e=>{e.preventDefault();w.activate&&w.activate();const d=e.deltaMode===1?e.deltaY*TROW:e.deltaY;
      if(Math.abs(d)>=50){acc=0;w.step(Math.sign(d))}else{acc+=d;const n=Math.trunc(acc/TROW);if(n){acc-=n*TROW;w.step(n)}}},{passive:false});
    el.addEventListener('pointerdown',e=>{if(e.button!==0&&e.pointerType==='mouse')return;e.preventDefault();w.activate&&w.activate();dg={y0:e.clientY,idx0:w.idx,last:w.idx,moved:false};try{el.setPointerCapture(e.pointerId)}catch(x){}});
    el.addEventListener('pointermove',e=>{if(!dg)return;const dy=e.clientY-dg.y0;if(!dg.moved){if(Math.abs(dy)<5)return;dg.moved=true}
      const pos=dg.idx0*TROW-dy;const i=clampI(w,Math.round(pos/TROW));w.idx=i;w.paint(Math.max(-TROW/2,Math.min(TROW/2,pos-i*TROW)),false);
      if(i!==dg.last){dg.last=i;w.onchange&&w.onchange()}});
    const up=e=>{if(!dg)return;const d=dg;dg=null;
      if(!d.moved){const r=el.getBoundingClientRect();w.step(Math.floor((e.clientY-r.top)/TROW)-2);return} // 클릭: 그 행으로
      w.paint(0,true)};
    el.addEventListener('pointerup',up);el.addEventListener('pointercancel',()=>{if(dg){dg=null;w.paint(0,true)}});
    return w;
  }
  function open(field,get,set){
    if(cur&&cur.field===field)return;close();
    const [hh,mm]=String(get()||'00:00').split(':').map(Number);
    const wh=makeWheel(Array.from({length:24},(_,i)=>i),'h'),wm=makeWheel(TMINS,'m');
    const pick=h('div',{class:'tpick',tabindex:'0',role:'group','aria-label':'시간 선택'},[h('div',{class:'wsel','aria-hidden':'true'}),wh.el,h('span',{class:'colon'},[':']),wm.el]);
    const c=cur={field,get,set,pick,wh,wm,col:'h',typed:'',timer:null};
    c.emit=()=>{const v=pad(wh.values[wh.idx])+':'+pad(wm.values[wm.idx]);if(v!==get()){set(v);field.textContent=v}};
    c.setCol=k=>{c.col=k;c.typed='';wh.el.classList.toggle('act',k==='h');wm.el.classList.toggle('act',k==='m')};
    wh.onchange=c.emit;wm.onchange=c.emit;wh.activate=()=>c.setCol('h');wm.activate=()=>c.setCol('m');
    wh.set(hh||0);wm.set(TMINS.indexOf(near5(mm||0)));c.setCol('h');
    pick.addEventListener('keydown',onKey);
    host.anchor.after(pick);field.classList.add('open');
    document.addEventListener('pointerdown',onDoc,true);
    pick.focus({preventScroll:true});
  }
  function onKey(e){
    if(!cur)return;const c=cur,w=c.col==='h'?c.wh:c.wm;const stop=()=>{e.preventDefault();e.stopPropagation()};
    if(e.key==='ArrowUp'){stop();w.step(-1)}
    else if(e.key==='ArrowDown'){stop();w.step(1)}
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){stop();c.setCol(c.col==='h'?'m':'h')}
    else if(e.key==='Enter'||e.key==='Escape'){stop();const f=c.field;close();f.focus()}
    else if(/^[0-9]$/.test(e.key)){stop();typeDigit(c,Number(e.key))}
    else if(e.key==='Tab')close();
  }
  function typeDigit(c,d){
    clearTimeout(c.timer);c.timer=setTimeout(()=>{if(cur===c)c.typed=''},1200);
    c.typed+=String(d);
    if(c.col==='h'){
      if(c.typed.length===1&&d<=2){c.wh.set(d,true);c.emit();return} // 0~2 는 둘째 자리를 기다린다
      const n=Number(c.typed);c.wh.set(n<=23?n:d,true);c.emit();c.setCol('m');
    }else{
      if(c.typed.length===1&&d<=5){c.wm.set(TMINS.indexOf(d*10),true);c.emit();return} // 십의 자리
      const n=Number(c.typed);c.wm.set(TMINS.indexOf(near5(n)),true);c.emit();c.typed='';
    }
  }
  function field(get,set){
    const f=h('button',{type:'button',class:'tf',title:'시간 선택 — 휠·드래그·숫자 입력'},[get()]);
    f.addEventListener('click',()=>{cur&&cur.field===f?close():open(f,get,set)});
    f.addEventListener('keydown',e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'||/^[0-9]$/.test(e.key)){if(!cur||cur.field!==f)open(f,get,set);onKey(e)}});
    f._sync=()=>{f.textContent=get()}; // 바깥에서 값이 바뀌면(시작을 따라 끝이 이동) 표시 갱신
    return f;
  }
  return host;
}
function openEvent(ev,dateKey,preset,anchor){ // preset: 드래그 생성 시 {startTime,endTime}. anchor: {el,x,y} 팝오버 기준점(데스크톱)
  // 연결돼 있으면 새 약속과 구글 이벤트는 구글 캘린더(primary)에 직접 쓴다. 로컬 약속은 미연결 상태에서만 새로 만들 수 있고, 남아 있는 로컬 약속은 "임시" 로 편집·삭제만 된다
  const isNew=!ev;
  const gmode=G.status==='on'&&(isNew||!!(ev&&ev.google));
  const raw=ev&&ev.google?ev.raw:null;
  const pst=(preset&&preset.startTime)||cfg('defaultStart');
  const draft=raw?draftFromGoogle(raw):ev?{note:'',...ev}:{id:uid(),title:'',note:'',startDate:dateKey||today,endDate:dateKey||today,startTime:pst,endTime:(preset&&preset.endTime)||fromMin(Math.min(toMin(pst)+cfg('defaultDur'),1439))};
  let busy=false;
  const ov=h('div',{class:'ov',onclick:(e)=>{if(e.target===ov&&!busy)close()}});
  const cfBox=h('div');
  function refreshCf(){
    cfBox.innerHTML='';
    if(!draft.startDate||!draft.endDate||!draft.startTime||!draft.endTime)return;
    const cf=eventConflicts(draft);
    if(!cf.length)return;
    const ul=h('ul');
    cf.slice(0,8).forEach(c=>ul.appendChild(h('li',null,[`${c.date.slice(5).replace('-','/')} ${DAYS[wd(parse(c.date))]} · ${c.item.page.name} ${c.item.start}–${c.item.end} ${c.item.label||''}`])));
    if(cf.length>8)ul.appendChild(h('li',null,[`외 ${cf.length-8}개`]));
    cfBox.appendChild(h('div',{class:'cfbox'},[`활성 루틴과 ${cf.length}건 겹쳐요. 저장은 됩니다.`,ul]));
  }
  const afterCf=()=>{if(md._place)md._place()}; // 팝오버: 경고 박스로 높이가 바뀌면 자리를 다시 잡는다
  // 길이 유지: dur(분, 연속 = 종료일시 − 시작일시). 새 약속은 설정 기본 길이(드래그 생성은 그 범위), 기존 약속은 현재 길이. 시작일·시작 시간을 바꾸면
  // followEnd() 가 끝 = 시작 + dur 로 종료일·끝 시간을 맞추고(24:00 을 넘으면 종료일 +1), 종료일·끝 시간을 직접 바꾸면 그때부터 그 길이가 기준(0 이하는 무시)
  const durOf=d=>{if(!d.startDate||!d.endDate||!d.startTime||!d.endTime)return 0;const a=parse(d.startDate),b=parse(d.endDate);const n=Math.round((b-a)/60000)+toMin(d.endTime)-toMin(d.startTime);return isNaN(n)?0:n};
  const freshNew=isNew&&!(preset&&preset.endTime);
  let dur=freshNew?cfg('defaultDur'):(durOf(draft)>0?durOf(draft):cfg('defaultDur'));
  const followEnd=()=>{if(!draft.startDate||!draft.startTime)return;const x=parse(draft.startDate);if(isNaN(x))return;x.setMinutes(toMin(draft.startTime)+dur);draft.endDate=ymd(x);draft.endTime=fromMin(x.getHours()*60+x.getMinutes());edI.value=draft.endDate;endF._sync()};
  const endEdited=()=>{const d=durOf(draft);if(d>0)dur=d};
  const inp=(k,type,extra)=>h('input',{type,value:draft[k],...(extra||{}),oninput:(e)=>{draft[k]=e.target.value;if(k==='startDate')followEnd();else if(k==='endDate')endEdited();refreshCf();afterCf()}});
  const edI=inp('endDate','date');
  const tp=timePickerHost(); // 시작·끝 시간 휠 피커 (한 폼에 하나만 펼침)
  const startF=tp.field(()=>draft.startTime,v=>{draft.startTime=v;followEnd();refreshCf();afterCf()});
  const endF=tp.field(()=>draft.endTime,v=>{draft.endTime=v;endEdited();refreshCf();afterCf()});
  const endLabel=h('label',null,['끝 시간',endF]);tp.anchor=endLabel; // 피커는 끝 시간 label 뒤(폼 전체 폭)에 펼쳐진다
  if(freshNew)followEnd(); // 새 약속: 기본 길이로 끝을 맞춘다 (자정을 넘으면 종료일 +1)
  const tf=titleField(draft.title,isNew); // [태그] 제목 (가일정)
  if(gmode)ensureTitles().then(()=>{if(md.isConnected){tf.refresh();afterCf()}}); // 예전 제목은 처음 한 번만 받아 온다. 오면 추천을 다시
  const form=h('div',{class:'f'},[
    ...tf.els,
    h('label',null,['시작일',inp('startDate','date')]),
    h('label',null,['종료일',edI]),
    h('label',null,['시작 시간',startF]),
    endLabel,
    h('label',{class:'full'},['메모',h('textarea',{rows:'3',placeholder:'여러 줄 메모 (구글 캘린더의 설명과 같이 저장돼요)',oninput:e=>{draft.note=e.target.value}},[draft.note||''])]),
  ]);
  const calId=raw?(ev.cal&&ev.cal.id):null; // 수정·삭제는 이벤트가 속한 캘린더로, 추가는 primary
  const calName=raw&&ev.cal&&!ev.cal.primary&&ev.cal.name?`「${ev.cal.name}」 캘린더`:'구글 캘린더';
  const readOnly=!!(raw&&ev.cal&&isReadOnlyCal(ev.cal)); // 읽기 권한뿐인 공유 캘린더: 안내 + 저장·삭제 비활성
  const note=gmode?(raw?(readOnly?`${calName}는 읽기 전용이라 수정·삭제할 수 없어요.`:raw.recurringEventId?`${calName} 반복 일정 — 이 일정만 수정·삭제돼요.`:draft.allDay?`${calName} 종일 일정 — 시간을 00:00~23:59 그대로 두면 종일로 저장돼요.`:`${calName} 일정이에요. 저장하면 바로 반영돼요.`):'연결된 구글 캘린더(기본)에 추가돼요.')
    :(G.status==='on'?'임시(로컬) 약속이에요. 설정 > 구글 탭에서 구글 캘린더로 옮길 수 있어요.':null);
  const setBusy=on=>{busy=on;md.querySelectorAll('button').forEach(b=>b.disabled=on)};
  const fail=e=>{setBusy(false);toast('구글 캘린더 오류: '+(e&&e.message?e.message:String(e)))}; // 로컬 상태는 그대로
  const done=msg=>{close();invalidateGoogle(calId||primaryId());render();toast(msg)}; // 성공 후 그 캘린더만 다시 조회
  const validate=()=>{
    if(!draft.startDate||!draft.endDate||!draft.startTime||!draft.endTime){toast('날짜와 시간을 채워주세요');return false}
    if(draft.endDate<draft.startDate){toast('종료일이 시작일보다 앞설 수 없어요');return false}
    if(draft.startDate===draft.endDate&&toMin(draft.endTime)<=toMin(draft.startTime)){toast('끝 시간이 시작 시간보다 늦어야 해요');return false}
    return true;
  };
  const md=h('div',{class:'md'},[
    h('h3',null,[isNew?'약속 추가':'약속 편집']),
    note?h('p',{class:'hint',style:'margin:-6px 0 10px'},[note]):null,
    form,cfBox,
    h('div',{class:'acts'},[
      isNew?null:h('button',{class:'quiet danger',...(readOnly?{disabled:''}:{}),onclick:async()=>{
        if(gmode){if(readOnly){toast('읽기 전용 캘린더의 일정이에요');return}setBusy(true);try{await gapiCall('DELETE',gEventUrl(raw.id,calId));done('구글 캘린더에서 삭제했어요')}catch(e){fail(e)}}
        else{S.events=S.events.filter(x=>x.id!==ev.id);save();close();render()}
      }},['삭제']),
      h('span',{class:'sp'}),
      h('button',{onclick:close},['취소']),
      h('button',{class:'primary',...(readOnly?{disabled:''}:{}),onclick:async()=>{
        if(!validate())return;
        draft.title=tf.value();
        if(gmode){
          if(readOnly){toast('읽기 전용 캘린더의 일정이에요');return}
          setBusy(true);
          try{
            const body=toGoogleBody(draft);
            if(isNew||tf.tag()!==tf.firstTag){ // 태그를 새로 달거나 바꿨을 때만 색을 정한다. 손으로 고른 일정 색은 그대로
              const docs=tagDocs(),c=tagColorId(tf.tag(),docs);
              if(c)body.colorId=c;else if(!isNew&&raw.colorId&&raw.colorId===tagColorId(tf.firstTag,docs))body.colorId=null;
            }
            if(isNew)await gapiCall('POST',EV_BASE,body);else await gapiCall('PATCH',gEventUrl(raw.id,calId),body);
            done(isNew?'구글 캘린더에 추가했어요':'구글 캘린더에 저장했어요');
          }catch(e){fail(e)}
        }else{
          if(isNew)S.events.push(draft);else Object.assign(ev,draft);
          save();close();render();
        }
      }},[isNew?'추가':'저장'])
    ])
  ]);
  const pop=usePopover();if(pop)openPopover(ov,md,anchor);else openSheet(ov,md,close);
  refreshCf();afterCf();
  const onKey=(e)=>{if(e.key==='Escape'&&!busy)close()};document.addEventListener('keydown',onKey);
  function close(){tp.close();(pop?dismissPopover:dismissSheet)(ov,md);document.removeEventListener('keydown',onKey)}
  setTimeout(()=>{const t=md.querySelector('input[type=text]');t&&t.focus()},0);
}
/* settings modal (좌측 탭: 일반 / 약속 / 백업). 모든 뷰의 상단바 ⚙ 설정 버튼으로 연다 */
function exportBackup(){
  const name=`routine-calendar-${ymd(new Date())}.json`;
  const data={version:BACKUP_VERSION,exportedAt:new Date().toISOString(),pages:S.pages,events:S.events,settings:S.settings};
  const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=h('a',{href:url,download:name});document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast(`내보냈어요: ${name}`);
}
function openSettings(tab){
  const TABS=[['general','일반'],['event','약속'],['google','구글'],['backup','백업'],['notify','알림']].filter(([k])=>!(HOST&&k==='notify')); // 앱 안에서는 아일랜드가 알린다
  let cur=TABS.some(([k])=>k===tab)?tab:'general';
  const ov=h('div',{class:'ov',onclick:(e)=>{if(e.target===ov)close()}});
  const tabs=h('div',{class:'stabs',role:'tablist'});
  const pane=h('div',{class:'spane'});
  function drawTabs(){tabs.innerHTML='';TABS.forEach(([k,label])=>tabs.appendChild(h('button',{class:k===cur?'sel':'',role:'tab','aria-selected':k===cur?'true':'false',onclick:()=>{cur=k;drawTabs();drawPane()}},[label])))}
  function drawPane(){pane.innerHTML='';({general:generalTab,event:eventTab,google:googleTab,backup:backupTab,notify:notifyTab})[cur](pane);layoutSegs(pane)}
  // 값이 바뀌면 바로 저장·적용한다. 모달은 body 에 붙어 있어 render() 에 지워지지 않으므로 패널만 다시 그린다
  const apply=fn=>{fn();save();render();drawPane()};
  const seg=segControl;
  function generalTab(el){
    if(!HOST)el.appendChild(h('div',{class:'sect'},['테마'])); // 앱 안에서는 아일랜드의 색을 따른다
    if(!HOST)el.appendChild(h('div',{class:'frow'},[seg('테마',[['system','시스템'],['light','라이트'],['dark','다크']],cfg('theme'),k=>apply(()=>{S.settings.theme=k;applyTheme()}))]));
    el.appendChild(h('div',{class:'sect'},['주 시작 요일']));
    el.appendChild(h('div',{class:'frow'},[seg('주 시작 요일',[['mon','월요일'],['sun','일요일']],cfg('weekStart'),k=>apply(()=>{S.settings.weekStart=k;if(view.weekStart){const mid=new Date(view.weekStart);mid.setDate(mid.getDate()+3);view.weekStart=weekStartOf(mid)}}))]));
    el.appendChild(h('p',{class:'hint'},['월간·주간·편집 그리드가 이 요일부터 시작해요.']));
    el.appendChild(h('div',{class:'sect'},['주간 뷰 시간 범위']));
    const a=h('input',{type:'number',min:'0',max:'23',step:'1',value:cfg('dayStart')}),b=h('input',{type:'number',min:'1',max:'24',step:'1',value:cfg('dayEnd')});
    const commit=()=>{
      let st=Math.round(Number(a.value)),en=Math.round(Number(b.value));
      if(!Number.isFinite(st)||!Number.isFinite(en)){drawPane();return}
      st=Math.min(23,Math.max(0,st));en=Math.min(24,Math.max(1,en));
      if(st>=en){toast('시작 시가 끝 시보다 앞서야 해요');drawPane();return}
      apply(()=>{S.settings.dayStart=st;S.settings.dayEnd=en});
    };
    a.addEventListener('change',commit);b.addEventListener('change',commit);
    el.appendChild(h('div',{class:'frow'},[h('label',null,['시작 ',a,' 시']),h('span',{class:'hint',style:'margin:0'},['~']),h('label',null,['끝 ',b,' 시'])]));
    el.appendChild(h('p',{class:'hint'},['주간 뷰와 편집 그리드에 적용돼요. 범위 밖 루틴은 잘려 보이지만 데이터는 그대로예요.']));
    el.appendChild(h('div',{class:'sect'},['루틴 블록 흐림']));
    const pct=h('span',{class:'pct'},[cfg('routineAlpha')+'%']);
    const rng=h('input',{type:'range',min:'5',max:'100',step:'1',value:cfg('routineAlpha'),'aria-label':'루틴 블록 불투명도',
      oninput:(e)=>{S.settings.routineAlpha=Number(e.target.value);pct.textContent=e.target.value+'%';document.documentElement.style.setProperty('--routine-alpha',String(Number(e.target.value)/100))},
      onchange:(e)=>apply(()=>{S.settings.routineAlpha=Number(e.target.value)})});
    el.appendChild(h('div',{class:'frow'},[rng,pct]));
    el.appendChild(h('p',{class:'hint'},['일간·주간 뷰의 루틴 블록과 편집 그리드의 다른 페이지 루틴이 이만큼 불투명하게 보여요. 약속이 루틴 위에서 뚜렷하게 구분되도록 낮게 두는 게 기본이에요.']));
    el.appendChild(h('div',{class:'sect'},['시간당 높이']));
    const hh=cfg('hourHeight');const fixed=hh!=='fit';
    el.appendChild(h('div',{class:'frow'},[seg('시간당 높이',[['fit','높이 맞춤'],['fixed','고정']],fixed?'fixed':'fit',k=>apply(()=>{S.settings.hourHeight=k==='fit'?'fit':(fixed?hh:44)}))]));
    if(fixed){
      const pxl=h('span',{class:'pct'},[hh+'px']);
      const hr=h('input',{type:'range',min:'24',max:'80',step:'2',value:hh,'aria-label':'시간당 높이(px)',
        oninput:(e)=>{S.settings.hourHeight=Number(e.target.value);pxl.textContent=e.target.value+'px';fitGrids()},
        onchange:(e)=>apply(()=>{S.settings.hourHeight=Number(e.target.value)})});
      el.appendChild(h('div',{class:'frow'},[hr,pxl]));
    }
    el.appendChild(h('p',{class:'hint'},[fixed?'편집·주간·일간 그리드의 한 시간 높이를 고정해요.':'그리드 영역의 높이에 맞춰 하루가 스크롤 없이 들어가도록 한 시간 높이를 계산해요 (최소 32px, 그 밑이면 세로 스크롤). 창 크기가 바뀌면 다시 계산해요.']));
  }
  function eventTab(el){
    el.appendChild(h('div',{class:'sect'},['새 약속 기본값']));
    el.appendChild(h('div',{class:'f'},[
      h('label',null,['기본 시작 시간',h('input',{type:'time',value:cfg('defaultStart'),onchange:(e)=>{if(e.target.value)apply(()=>{S.settings.defaultStart=e.target.value});else drawPane()}})]),
      h('label',null,['기본 길이(분)',h('input',{type:'number',min:'5',step:'5',value:cfg('defaultDur'),onchange:(e)=>apply(()=>{S.settings.defaultDur=Math.max(5,Number(e.target.value)||60)})})]),
    ]));
    el.appendChild(h('p',{class:'hint'},['새 약속을 열 때 이 값으로 채워집니다. 날짜는 클릭한 날이 기본이에요.']));
    el.appendChild(h('div',{class:'sect'},['약속 색']));
    const sw=h('div',{class:'swatches'});
    ECOL.forEach((c,i)=>sw.appendChild(h('button',{class:i===cfg('eventColor')?'sel':'',style:'background:'+c,title:'약속 색 '+(i+1),'aria-pressed':i===cfg('eventColor')?'true':'false',onclick:()=>apply(()=>{S.settings.eventColor=i})})));
    el.appendChild(h('div',{class:'frow'},[sw]));
    el.appendChild(h('p',{class:'hint'},['로컬(임시) 약속과 색을 정하지 않은 캘린더의 일정에 적용돼요. 구글 캘린더별 색은 구글 탭에서 고를 수 있어요. 루틴 팔레트와 겹치지 않는 색들이에요.']));
    // 태그 색: 새 약속에 그 태그를 달면 구글 일정의 색(colorId)이 된다
    el.appendChild(h('div',{class:'sect'},['태그 색']));
    const docs=tagDocs(),tags=tagList(docs).slice(0,12),own=getTagColors(),tl=h('div',{class:'callist tags'});
    if(G.status==='on'&&!G.titles&&!G.titlesLoading)ensureTitles().then(()=>{if(G.titles&&cur==='event'&&el.isConnected)drawPane()});
    tags.forEach(t=>{const now=tagColorId(t,docs),set=id=>{setTagColor(t,id);drawPane()};
      const sw=h('div',{class:'swatches cal'},[h('button',{class:'auto'+(own[t]?'':' sel'),style:'background:'+(GEVCOL[now]||'var(--muted)'),title:'자동: 예전 일정에서 쓰던 색','aria-label':t+' 색: 자동','aria-pressed':String(!own[t]),onclick:()=>set('')},['A'])]);
      Object.keys(GEVCOL).forEach(id=>sw.appendChild(h('button',{class:own[t]===id?'sel':'',style:'background:'+GEVCOL[id],'aria-label':t+' 색 '+id,'aria-pressed':String(own[t]===id),onclick:()=>set(id)})));
      tl.appendChild(h('div',{class:'crow'},[h('span',{class:'chk'},[t]),sw]))});
    el.appendChild(tl);
    el.appendChild(h('p',{class:'hint'},[tags.length?'그 태그로 새로 추가하는 구글 일정에 이 색이 붙어요. 이미 있는 일정의 색은 바꾸지 않아요.':'제목 앞에 [태그] 를 단 일정이 생기면 여기에서 색을 고를 수 있어요.']));
  }
  function backupTab(el){
    const countOf=s=>`페이지 ${s.pages.length}개 (루틴 ${s.pages.reduce((n,p)=>n+p.items.length,0)}개) · 약속 ${s.events.length}개`;
    let pending=null; // 검증을 통과한 가져오기 데이터
    const preview=h('div');
    const setReady=on=>{btnOver.disabled=!on;btnMerge.disabled=!on};
    const btnOver=h('button',{class:'danger',disabled:'',onclick:()=>{
      if(!pending)return;
      if(!confirm(`현재 데이터(${countOf(S)})를 모두 지우고 파일 내용으로 바꿀까요?`))return;
      S={pages:pending.pages,events:pending.events,settings:pending.settings};save();applyTheme();
      close();view.type='month';view.pageId=null;view.weekStart=weekStartOf(new Date());render();toast(`덮어썼어요: ${countOf(S)}`);
    }},['덮어쓰기']);
    const btnMerge=h('button',{class:'primary',disabled:'',onclick:()=>{
      if(!pending)return;
      const r=mergeBackup(pending);save();close();render();
      toast(`합쳤어요: 페이지 ${r.addP}개, 루틴 ${r.addI}개, 약속 ${r.addE}개 추가 · 중복 ${r.dup}개 건너뜀`);
    }},['합치기']);
    const file=h('input',{type:'file',accept:'.json,application/json',onchange:async(e)=>{
      pending=null;preview.innerHTML='';setReady(false);
      const f=e.target.files&&e.target.files[0];if(!f)return;
      let obj;
      try{obj=JSON.parse(await f.text())}catch(err){e.target.value='';toast('가져오기 실패: JSON 파일이 아니거나 형식이 깨졌어요');return}
      const r=validateBackup(obj);
      if(r.error){e.target.value='';toast('가져오기 실패: '+r.error);return}
      pending=r.data;
      preview.appendChild(h('div',{class:'pvbox'},[
        h('div',null,[countOf(pending)]),
        h('div',{class:'hint',style:'margin:2px 0 0'},[`${f.name}${pending.exportedAt?' · 내보낸 시각 '+pending.exportedAt.replace('T',' ').slice(0,16):''}`]),
        h('div',{class:'hint',style:'margin:2px 0 0'},['덮어쓰기: 현재 데이터를 지우고 파일로 교체 · 합치기: id 가 겹치지 않는 페이지·루틴·약속만 추가'])
      ]));
      setReady(true);
    }});
    el.appendChild(h('div',{class:'sect'},['내보내기']));
    el.appendChild(h('p',{class:'hint',style:'margin:0 0 8px'},[`현재 ${countOf(S)} · 설정을 JSON 파일로 내려받아요.`]));
    el.appendChild(h('button',{onclick:exportBackup},['JSON 내려받기']));
    el.appendChild(h('div',{class:'sect'},['가져오기']));
    el.appendChild(file);el.appendChild(preview);
    el.appendChild(h('div',{class:'acts',style:'justify-content:flex-start'},[btnOver,btnMerge]));
  }
  function notifyTab(el){
    el.appendChild(h('div',{class:'sect'},['브라우저 알림']));
    const p=notifyPermission();
    el.appendChild(h('label',{class:'chk'},[h('input',{type:'checkbox',...(cfg('notifyOn')&&p==='granted'?{checked:''}:{}),...(p==='unsupported'||p==='denied'?{disabled:''}:{}),onchange:async e=>{
      if(e.target.checked){const ok=await notifyEnable();if(!ok)toast(notifyPermission()==='denied'?'알림 권한이 거부돼 있어요. 브라우저 사이트 설정에서 허용하세요':'알림 권한을 허용하지 않았어요')}
      else{S.settings.notifyOn=false;save()}
      drawPane();
    }}),'알림 켜기 — 약속·루틴이 시작하기 전에 브라우저 알림']));
    el.appendChild(h('p',{class:'hint'},[p==='unsupported'?'이 브라우저는 알림을 지원하지 않아요.':p==='granted'?'권한: 허용됨':p==='denied'?'권한: 거부됨':'권한: 아직 요청하지 않음 — 켜면 브라우저가 허용 여부를 물어봐요.']));
    if(p==='denied')el.appendChild(h('div',{class:'cfbox'},['알림 권한이 거부돼 있어요. 주소창 왼쪽 자물쇠(사이트 정보) → 알림 → 허용으로 바꾼 뒤 새로고침하면 켤 수 있어요.']));
    el.appendChild(h('div',{class:'sect'},['얼마나 전에 알릴지']));
    const num=(k,label)=>{const i=h('input',{type:'number',min:'0',max:'1440',step:'1',value:cfg(k),onchange:e=>{const v=Math.round(Number(e.target.value));if(!Number.isFinite(v)){drawPane();return}apply(()=>{S.settings[k]=Math.min(1440,Math.max(0,v))})}});return h('div',{class:'frow'},[h('label',null,[label,' ',i,' 분 전'])])};
    el.appendChild(num('notifyEventMin','약속'));
    el.appendChild(num('notifyRoutineMin','루틴 (활성 페이지만)'));
    el.appendChild(h('div',{class:'frow'},[h('button',{...(p==='granted'?{}:{disabled:''}),onclick:()=>showNotification({key:'test:'+Date.now(),kind:'ev',title:'테스트 알림',sub:'이렇게 보여요',note:'',date:ymd(clockNow())},5)},['지금 테스트'])]));
    el.appendChild(h('p',{class:'hint'},['앱이 열려 있을 때만 1분마다 검사해요(백그라운드·소리·폰 알림은 없어요). 같은 항목은 한 번만 알리고, 알림을 누르면 이 창이 앞으로 오면서 그 날짜의 일간 뷰로 가요.']));
  }
  function googleTab(el){
    el.appendChild(h('div',{class:'sect'},['Google Calendar']));
    if(!HOST&&!googleClientId()){el.appendChild(h('p',{class:'hint'},['config.js 에 GOOGLE_CLIENT_ID 를 넣으면 연결할 수 있어요.']));return}
    // 로그인 유지: 켜져 있으면 로드 시 연결 플래그(토큰 아님)로 조용히 재연결. 끄면 새로고침 시 미연결
    if(!HOST)el.appendChild(h('label',{class:'chk'},[h('input',{type:'checkbox',...(cfg('googleKeepLogin')?{checked:''}:{}),onchange:(e)=>{S.settings.googleKeepLogin=e.target.checked;save();drawPane()}}),'로그인 유지 — 새로고침해도 팝업 없이 자동으로 다시 연결']));
    const st=G.status;
    if(st==='on'){
      el.appendChild(h('div',{class:'frow'},[h('span',null,['연결됨: ',h('b',null,[G.email||'(이메일 확인 불가)'])])]));
      el.appendChild(h('p',{class:'hint'},[G.loading?'이벤트를 가져오는 중…':G.syncedAt?`마지막 조회 ${pad(G.syncedAt.getHours())}:${pad(G.syncedAt.getMinutes())} · 이벤트 ${G.events.length}개 (표시 중인 달 ±1개월)`:'월간·주간 뷰를 열면 이벤트를 가져와요.']));
      // 읽을 캘린더: calendarList 의 각 항목을 체크박스(이름 + 색 점)로. 기본 캘린더는 항상 읽으므로 체크 고정. 선택은 GCALS_KEY. 바꾸면 그 캘린더만 조회(캐시) 후 다시 그림
      el.appendChild(h('div',{class:'sect'},['읽을 캘린더']));
      if(G.calendars){
        const sel=new Set(getCalSel()||[]);const list=h('div',{class:'callist'});
        // 캘린더별 색: 각 항목 아래 스와치(구글 기본색 사용 + 약속 팔레트 6색). 선택은 GCOLORS_KEY(체크를 해제해도 유지). 바꾸면 세 뷰를 바로 다시 그린다
        G.calendars.forEach(c=>{const ci=calColorIdx(c);const pick=idx=>{setCalColor(c.id,idx);render();drawPane()};
          const sw=h('div',{class:'swatches cal'},[h('button',{class:'auto'+(ci===null?' sel':''),style:'background:'+(c.color||'var(--muted)'),title:'구글 기본색 사용','aria-label':c.name+' 색: 구글 기본색 사용','aria-pressed':ci===null?'true':'false',onclick:()=>pick(null)},['G'])]);
          ECOL.forEach((col,i)=>sw.appendChild(h('button',{class:i===ci?'sel':'',style:'background:'+col,title:'약속 색 '+(i+1),'aria-label':c.name+' 색: 약속 색 '+(i+1),'aria-pressed':i===ci?'true':'false',onclick:()=>pick(i)})));
          list.appendChild(h('div',{class:'crow','data-cal':c.id},[h('label',{class:'chk'},[
            h('input',{type:'checkbox',...(c.primary||sel.has(c.id)?{checked:''}:{}),...(c.primary?{disabled:''}:{}),onchange:e=>{const s=new Set(getCalSel()||[]);if(e.target.checked)s.add(c.id);else s.delete(c.id);setCalSel([...s]);G.anchor=null;render();drawPane()}}),
            h('i',{class:'cdot',style:'background:'+calColorCss(c)}),c.name,
            c.primary?h('span',{class:'hint',style:'margin:0 0 0 2px'},['(기본 · 약속 추가 대상)']):isReadOnlyCal(c)?h('span',{class:'hint',style:'margin:0 0 0 2px'},['읽기 전용']):null
          ]),sw]))});
        el.appendChild(list);
        el.appendChild(h('p',{class:'hint'},['체크한 캘린더의 일정을 월간·주간·일간에 보여주고 겹침 검사에 넣어요. 약속 추가는 기본 캘린더에, 수정·삭제는 그 일정이 속한 캘린더에 반영돼요. 읽기 전용 캘린더의 일정은 보기만 해요. 색은 캘린더마다 고를 수 있고(G = 구글 기본색), 체크를 해제해도 색은 남아요.']));
      }else{
        el.appendChild(h('div',{class:'cfbox'},[G.calNote||'캘린더 목록이 없어요.']));
        if(!G.canList)el.appendChild(h('div',{class:'frow'},[h('button',{class:'primary',onclick:()=>googleConnect({consent:true})},['다시 연결 (권한 허용)'])]));
      }
      el.appendChild(h('div',{class:'frow'},[h('button',{onclick:async()=>{invalidateGoogle();await loadCalendarList();render();drawPane()}},['새로고침']),HOST?null:h('button',{class:'danger',onclick:googleDisconnect},['연결 해제'])]));
      if(S.events.length){
        el.appendChild(h('div',{class:'sect'},['임시(로컬) 약속']));
        el.appendChild(h('p',{class:'hint'},[`미연결 상태에서 만든 로컬 약속 ${S.events.length}개가 남아 있어요. 구글 캘린더로 옮기면 로컬에서는 지워져요.`]));
        el.appendChild(h('div',{class:'frow'},[h('button',{class:'primary',onclick:migrateLocalEvents},[`로컬 약속 ${S.events.length}개 구글로 옮기기`])]));
      }
    }else if(st==='connecting'){
      el.appendChild(h('p',{class:'hint'},[HOST?'연결 중…':'연결 중… 팝업에서 계정을 선택하세요.']));
    }else if(HOST){ // 로그인은 앱이 브라우저에서 한다. 끝나고 이 창으로 돌아오면(focus) 저절로 이어진다
      el.appendChild(h('div',{class:'cfbox'},[G.note||'구글에 연결되지 않았어요.']));
      el.appendChild(h('div',{class:'frow'},[h('button',{class:'primary',onclick:()=>{HOST.call('login').then(()=>toast('브라우저에서 승인한 뒤 이 창으로 돌아오세요')).catch(e=>toast(hostErr(e)))}},['구글 연결']),h('button',{onclick:()=>googleConnect()},['다시 시도'])]));
    }else{
      if(st==='expired')el.appendChild(h('div',{class:'cfbox'},[G.note||'토큰이 만료됐어요. 다시 연결하면 이어서 볼 수 있어요.']));
      el.appendChild(h('div',{class:'frow'},[h('button',{class:'primary',onclick:()=>googleConnect()},[st!=='expired'?'Google 연결':G.needConsent?'다시 연결 (권한 허용)':'다시 연결'])]));
      if(G.error)el.appendChild(h('p',{class:'hint danger'},[G.error]));
    }
    if(HOST){el.appendChild(h('p',{class:'hint'},['아일랜드의 구글 연결을 같이 써요. 연결을 바꾸려면 트레이 메뉴의 "구글 다시 연결" 을 누르세요.']));return}
    el.appendChild(h('p',{class:'hint'},['연결하면 약속 추가는 기본 캘린더에, 수정·삭제는 그 일정이 속한 캘린더에 바로 반영되고, 체크한 캘린더들의 표시 중인 달 ±1개월 범위를 읽어 월간·주간·일간에 보여줘요. 반복 일정은 이 일정만 편집돼요. 토큰은 메모리에만 두고 저장하지 않아요. 연결한 적이 있으면 새로고침할 때 화면 없이 조용히 다시 연결을 시도하고, 실패하면 미연결 상태로 두고 "다시 연결" 만 보여줘요.']));
    el.appendChild(h('p',{class:'hint'},['Chrome 이 서드파티 쿠키를 차단하면 조용한 재연결이 실패해요. 주소창 오른쪽의 쿠키(눈 모양) 아이콘 → 서드파티 쿠키 허용, 또는 chrome://settings/content/siteData 에서 이 사이트를 "쿠키 허용" 에 추가하세요. 팝업 차단도 같은 곳(chrome://settings/content/popups)에서 허용하면 돼요.']));
  }
  const md=h('div',{class:'md settings',role:'dialog','aria-label':'설정'},[
    h('div',{class:'shead'},[h('h3',null,['설정']),h('button',{class:'quiet',title:'닫기',onclick:()=>close()},['닫기'])]),
    h('div',{class:'sbody'},[tabs,pane])
  ]);
  drawTabs();drawPane();onGoogleChange=drawPane;
  openSheet(ov,md,close);layoutSegs(md);
  // 탭 전환 때 모달 높이가 바뀌지 않게: 다섯 탭을 차례로 그려 가장 긴 패널 높이를 재고, 모달 높이를 그 값(뷰포트 85% 이하)으로 고정한다.
  // 짧은 탭은 아래가 비고, 넘치는 탭은 패널(.spane) 안에서만 스크롤. 창 크기가 바뀌면 다시 잰다. 하단 시트(720px 이하)도 같은 규칙
  function fitHeight(){
    const keep=cur;md.style.height='';
    let max=0;TABS.forEach(([k])=>{cur=k;drawPane();max=Math.max(max,pane.scrollHeight)});
    cur=keep;drawTabs();drawPane();
    const chrome=md.getBoundingClientRect().height-pane.getBoundingClientRect().height; // 헤더·탭·테두리 등 패널 밖 높이
    md.style.height=Math.min(Math.ceil(max+chrome),Math.floor(innerHeight*0.85))+'px';
  }
  fitHeight();addEventListener('resize',fitHeight);
  const onKey=(e)=>{if(e.key==='Escape')close()};document.addEventListener('keydown',onKey);
  function close(){dismissSheet(ov,md);document.removeEventListener('keydown',onKey);removeEventListener('resize',fitHeight);onGoogleChange=null}
}

/* toast */
let toastEl=null,toastT=null;
function toast(msg,lines){
  if(toastEl)toastEl.remove();clearTimeout(toastT);
  toastEl=h('div',{class:'toast',onclick:()=>{toastEl.remove();toastEl=null}},[msg]);
  if(lines&&lines.length){const ul=h('ul');lines.slice(0,6).forEach(l=>ul.appendChild(h('li',null,[l])));if(lines.length>6)ul.appendChild(h('li',null,[`외 ${lines.length-6}개`]));toastEl.appendChild(ul)}
  document.body.appendChild(toastEl);
  toastT=setTimeout(()=>{toastEl&&toastEl.remove();toastEl=null},lines&&lines.length?9000:3000);
}

/* ---------- 앱 안의 창: 얇은 제목 표시줄, Esc 로 숨기기, 다시 열릴 때 ---------- */
async function hostOpened(){ // 창이 보일 때마다. 날짜를 눌러 열었으면 그날로
  if(document.querySelector('.ov'))return; // 쓰던 폼은 그대로
  if(ymd(new Date())!==today){location.reload();return} // 숨은 채 날이 바뀌었다. today 를 다시 정하려고 새로 연다
  const d=await HOST.call('getOpenDate').catch(()=>null);
  if(isDate(d)){view.type='day';view.day=d}
  if(G.status==='on')invalidateGoogle();else if(G.status!=='connecting')hostConnect({silent:true}); // 폰에서 바꾼 것도 보이게 다시 읽는다
  render();
}
async function hostBoot(){
  const setTheme=t=>{hostTheme=t;applyTheme();render()};
  HOST.on('themeChanged',setTheme);HOST.on('shown',hostOpened);
  addEventListener('focus',()=>{if(G.status==='off'||G.status==='expired')hostConnect({silent:true})});
  document.addEventListener('keydown',e=>{ // 열린 폼·피커·이름 편집기가 먼저 닫힌다. 그런 것이 없을 때만 창을 숨긴다
    if(e.key!=='Escape'||e.isComposing||document.querySelector('.ov')||/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement&&document.activeElement.tagName||''))return;
    HOST.call('closeWindow').catch(()=>{});
  },true);
  const w=await HOST.call('getWindow').catch(()=>null);
  if(!w||w.customFrame!==false){
    document.body.prepend(h('div',{class:'hbar'},[h('span',null,['루틴 캘린더']),h('button',{type:'button',title:'닫기 (Esc)','aria-label':'닫기',onclick:()=>HOST.call('closeWindow').catch(()=>{})},['✕'])]));
    document.documentElement.setAttribute('data-host','bar');
  }
  try{setTheme(await HOST.call('getTheme'))}catch(e){}
  hostOpened();
}

render();
if(HOST)hostBoot();else googleAutoReconnect(); // 이전 연결 기록이 있으면 조용히 재연결
// OS 테마가 바뀌면 다시 그려서 라벨 변형색 등이 새 팔레트를 따르게
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{if(!S.settings.theme||S.settings.theme==='system')render()});
setInterval(()=>{ // 현재 시각 선·pill 위치 갱신 (재렌더 없이) + 알림 검사
  notifyTick();
  const nm=new Date(),m=nm.getHours()*60+nm.getMinutes();
  document.querySelectorAll('.wgrid[data-h0]').forEach(g=>{const t=`calc(var(--px) * ${(m-Number(g.dataset.h0)*60)/60})`;g.querySelectorAll('.nowline,.nowpill').forEach(el=>el.style.top=t);const p=g.querySelector('.nowpill');if(p)p.textContent=pad(nm.getHours())+':'+pad(nm.getMinutes())});
},60000);
})();
