# 루틴 캘린더

요일별 루틴(시간표)을 페이지 단위로 만들어 켜고 끄고, 날짜별 약속을 등록하면 활성 루틴과 겹치는 시간을 경고해 주는 개인용 캘린더.

## 스택

- 바닐라 JS (ES2015+), 프레임워크·번들러·빌드 도구 없음
- 파일: `index.html`(마크업), `styles.css`(스타일), `app.js`(전체 로직, IIFE 하나), `config.js`(공개 설정: Google 클라이언트 ID)
- 저장소는 `localStorage` 한 키뿐. 서버·백엔드 없음
- Google Calendar 연동(선택): `config.js` 의 `var GOOGLE_CLIENT_ID` + Google Identity Services 토큰 클라이언트 + Calendar API v3 를 브라우저에서 직접 호출(읽기 + 약속 쓰기). GIS 스크립트는 연결을 시도할 때만 로드
- `manifest.json` + `icon.svg` 로 PWA(standalone) 설치 가능. 서비스 워커는 없음
- 폰트는 시스템 폰트 스택(-apple-system / Segoe UI / Apple SD Gothic Neo / Malgun Gothic …). 외부 CDN 없음
- UI는 iOS 느낌: `styles.css` 상단의 토큰으로 관리. 사이드바·상단바·모달·토스트·라벨 팝오버는 반투명 유리(`--glass`, backdrop-filter), 배경은 그라데이션. 캘린더 격자·표·루틴/약속 블록은 불투명(`--panel`, `--grid-line`) — 페이지 색 구분이 기능이라 투명도를 주지 않는다. 라이트/다크는 `prefers-color-scheme` 과 `:root[data-theme]` 둘 다 지원

## 실행

- 그냥 `index.html`을 브라우저로 열면 된다 (`file://` 로도 동작)
- 로컬 서버가 필요하면 `python -m http.server 8000` 후 `http://localhost:8000/`
- 린트·빌드 단계 없음. 수정 후 새로고침으로 확인하고, 브리프를 끝낼 때 `python tests/run.py`(헤드리스 Chrome; root 컨테이너면 `CHROME_FLAGS=--no-sandbox`) 전체 실행이 통과해야 한다 ("작업 시 주의" 의 하네스 규칙)

## 범위

- **PC 전용, 나만 씀.** 다중 사용자·동기화·인증·모바일 최적화는 고려하지 않는다
- 720px 이하 미디어쿼리가 있지만 "깨지지 않는" 수준이지 모바일 지원 목표는 아니다
- 데이터는 이 브라우저의 `localStorage`에만 있다. 내보내기/가져오기 없음

## 데이터 모델

`localStorage` 키: **`routine-cal-v1`** (이 키를 바꾸면 기존 데이터가 사라진다). 값은 아래 객체의 JSON.

```
{
  pages: Page[],
  events: Event[],
  settings: Settings
}
```

### Page (루틴 페이지)

| 필드 | 타입 | 설명 |
|---|---|---|
| `id` | string | `uid()` 로 생성한 7자리 랜덤 문자열 |
| `name` | string | 페이지 이름. 빈 문자열이면 UI에 "(이름 없음)" |
| `color` | number | 0~5. `PCOL` 팔레트 인덱스 (`--p0`~`--p5`) |
| `active` | boolean | 켜져 있어야 주간 뷰에 표시되고 겹침 검사 대상이 된다 |
| `colorByLabel` | boolean | 기본 false. 켜면 이 페이지 블록 색을 라벨별 변형색으로 배정 (아래 "라벨 색·형제 블록") |
| `items` | Item[] | 이 페이지의 루틴 목록 |

### Item (루틴 한 칸)

| 필드 | 타입 | 설명 |
|---|---|---|
| `id` | string | `uid()` |
| `day` | number | 0=월 … 6=일 (`wd()` 기준, `Date.getDay()` 와 다름) |
| `start` | string | `"HH:MM"` 24시간제 |
| `end` | string | `"HH:MM"`. `start`/`end` 중 하나라도 비어 있으면 뷰·검사에서 무시. **`end < start` 면 자정을 넘겨 다음 요일 `end` 까지 이어지는 루틴**(일요일 → 월요일). `end == start` 는 무시. 표에서 끝 시간을 이르게 넣거나 블록 하단을 24:00 넘겨 당기면 생긴다 |
| `label` | string | 표시 이름. 비어 있으면 페이지 이름으로 대체 |

### Event (약속)

| 필드 | 타입 | 설명 |
|---|---|---|
| `id` | string | `uid()` |
| `title` | string | 제목. 비어 있으면 "(제목 없음)" |
| `startDate` | string | `"YYYY-MM-DD"` |
| `endDate` | string | `"YYYY-MM-DD"`. `startDate` 보다 앞이면 `startDate` 로 취급 |
| `startTime` | string | `"HH:MM"`. 기간 내 모든 날짜에 같은 시간대로 적용 |
| `endTime` | string | `"HH:MM"`. 같은 날이면 `startTime` 보다 늦어야 함. **종료일이 시작일 다음 날이고 `endTime < startTime` 이면 자정을 넘긴 하나의 약속**(두 조각으로 표시) |
| `note` | string | 선택. 여러 줄 메모(줄바꿈 그대로). 없거나 `""` 면 메모 없음. 예전 데이터엔 키가 없을 수 있어 읽는 쪽은 항상 `ev.note||''`. 폼에서 저장하면 키가 생긴다. 구글 이벤트의 `description` 과 왕복 |

### Settings

| 필드 | 타입 | 설명 |
|---|---|---|
| `defaultStart` | string | 새 약속의 기본 시작 시간 `"HH:MM"` (초기값 `"10:00"`) |
| `defaultDur` | number | 새 약속의 기본 길이(분, 최소 5, 초기값 60) |
| `theme` | string | `"system"` \| `"light"` \| `"dark"`. 없으면 system(OS 설정 따름). 설정 모달 일반 탭에서 바꾸며 `applyTheme()` 이 `<html data-theme>` 에 반영 |
| `weekStart` | string | `"mon"` \| `"sun"`. 없으면 mon. 월간·주간·편집 그리드·표·요일 체크박스의 **표시 순서만** 바뀌고 데이터의 `day`(0=월)는 그대로 (`dayOrder()`, `dayPos()`, `weekStartOf()`) |
| `dayStart` | number | 주간 뷰·편집 그리드가 보여줄 시작 시(0~23). 없으면 6 |
| `dayEnd` | number | 끝 시(1~24, `dayStart` 보다 커야 함). 없으면 24. 범위 밖 루틴은 잘려 보이거나(일부) 그리드에서 안 보이지만(전부 밖) 데이터·표는 그대로 |
| `googleKeepLogin` | boolean | 기본 true. 켜져 있으면 로드 시 구글 연결 플래그로 조용히 재연결. 끄면 새로고침 시 미연결 |
| `routineAlpha` | number | 5~100(%), 기본 22. 일간·주간 뷰 루틴 블록(`.blk.rt`)과 편집 그리드 다른 페이지 루틴(`.blk.other`)의 불투명도. CSS 변수 `--routine-alpha` 로 적용 |
| `hourHeight` | `'fit'` \| number | 기본 `'fit'`. 세 그리드 공통 시간당 높이. fit 은 그리드 영역 높이 ÷ 표시 시간 수(최소 32px, 그 밑이면 세로 스크롤), 숫자는 고정 px(24~80). `fitGrids()` 가 그리드마다 CSS 변수 `--px` 로 넣고 창 크기 변경 시 다시 계산 |
| `eventColor` | number | 0~5, 기본 0. 로컬 약속과 캘린더 색이 없는 구글 일정의 블록·칩 색(`--e0..--e5`, 루틴 팔레트와 겹치지 않는 핑크·레드·인디고·슬레이트·브라운·차콜). 구글 일정은 캘린더별 색이 우선(아래 "캘린더별 색"). `eventStyle(mode,ev)` → `eventColorOf(ev)` 가 배경과 글자색을 정한다 |
| `notifyOn` | boolean | 기본 false. 브라우저 알림 켬. 실제 동작은 `Notification.permission==='granted'` 일 때만(`notifyActive()`) |
| `notifyEventMin` | number | 0~1440, 기본 10. 약속 시작 몇 분 전에 알릴지 |
| `notifyRoutineMin` | number | 0~1440, 기본 5. 활성 페이지 루틴 시작 몇 분 전에 알릴지 |

저장값에 없는 설정 키는 `cfg(key)` 가 `SETTINGS_DEFAULTS` 로 채워 읽는다. 설정 모달(`openSettings(tab)`, 사이드바 맨 아래 ⚙ 설정)은 좌측 탭 일반(테마·주 시작 요일·시간 범위) / 약속(기본 시작·길이) / 구글(연결·해제·읽을 캘린더) / 백업 / 알림 으로 나뉘고, 값은 바꾸는 즉시 `save()`+`render()` 된다(저장 버튼 없음). **모달 높이는 탭 전환에 따라 변하지 않는다**: 열 때 `fitHeight()` 가 다섯 탭을 차례로 그려 가장 긴 패널 높이를 재고 `md.style.height` 를 그 값(뷰포트 85% 이하)으로 고정한다. 짧은 탭은 아래를 비워 두고, 넘치는 탭은 `.spane` 안에서만 스크롤. 창 크기가 바뀌면 다시 잰다(하단 시트도 같음)

## 알림 (브라우저 Notification API)

- 앱이 열려 있을 때만 동작(서비스 워커 없음). `notifyTick()` 이 1분 interval 과 `render()` 끝에서 돈다(저장 직후에도 바로 검사되므로 몇 분 뒤 약속을 만들면 즉시 알림). 현재 시각은 `clockNow()`(하네스가 가짜 시계로 바꾼다)
- 후보(`notifyCandidates`): 오늘·내일 날짜의 약속(로컬 `S.events` + 연결 중이면 `G.events`; 종일과 `seg` tail/mid 조각 제외, `eventSegs` 의 tail 조각 제외)과 활성 페이지 루틴(`activeItems` × `itemSegs`, tail 조각 제외). 조건 `시작 − N분 ≤ 지금 < 시작`(내일 항목은 +1440). N 은 `notifyEventMin`/`notifyRoutineMin`
- 중복 방지: key `ev:<id|gid>:<날짜>` / `rt:<루틴 id>:<날짜>` 를 `routine-cal-notified`({날짜:[key]}, 오늘·내일만 유지, 백업과 무관)에 적는다. 알림 `tag` 도 같은 key
- 알림 제목 `약속 N분 뒤: 제목` / `루틴 N분 뒤: 라벨`, 본문 시간(+캘린더 이름, 메모 첫 줄). 클릭 → `window.focus()` + `view.type='day'; view.day=날짜; render()`
- 설정 알림 탭(`notifyTab`): 켜기 체크(`notifyEnable()`: 권한 `default` 면 `requestPermission()`, 허용되면 `notifyOn=true` + 즉시 검사, 거부·취소면 false), 권한 상태 문구, 거부면 `.cfbox` 로 사이트 설정 안내(체크박스 비활성), 약속/루틴 N분 전 숫자 입력(0~1440), "지금 테스트" 버튼(권한 허용 시). 범위 밖: 백그라운드 알림, 소리, 폰 알림

`load()` 는 저장값에 `pages` 와 `events` 가 있으면 그대로 쓰고, 아니면 빈 상태로 시작한다. 마이그레이션 로직은 없다.

## 충돌(겹침) 규칙

- **검사 대상은 활성(`active: true`) 페이지의 `start`·`end` 가 모두 있는 아이템뿐.** 비활성 페이지는 어디에서도 검사하지 않는다
- **조각 단위 검사**: 루틴은 `itemSegs(it)` → `[{day,s,e}]`(자정 넘김은 그 요일 s~1440 + 다음 요일 0~e), 약속은 `eventSegs(ev)` → `[{date,s,e}]`(자정 넘김은 두 조각, 그 외 여러 날은 날짜마다 같은 시간). 검사·표시는 모두 이 조각으로 한다
- **겹침 판정**: `a.start < b.end && b.start < a.end` (분 단위). 끝나는 시각과 시작 시각이 같으면 겹치지 않는다
- **약속 ↔ 루틴** (`eventConflicts`): 약속의 `startDate`~`endDate` 각 날짜의 요일(월=0)과 같은 `day` 인 활성 아이템 중 시간이 겹치는 것을 `{date, item}` 목록으로 반환
  - 약속 모달에서 입력할 때마다 재계산해 경고 박스 표시 (최대 8건 + "외 N개")
  - 월간 뷰: 해당 날짜의 약속 앞에 점 표시. 주간 뷰: 약속 블록 테두리를 경고색으로
  - **경고만 하고 저장은 막지 않는다**
- **루틴 페이지 ↔ 루틴 페이지** (`pageConflicts`): 페이지를 켤 때, 다른 활성 페이지 아이템과 같은 `day` 에 시간이 겹치는 쌍을 찾아 토스트로 알린다 (최대 6건). **양쪽 모두 활성 상태로 유지**한다. 끌 때는 검사하지 않는다
- 같은 페이지 안의 아이템끼리는 충돌 검사(토스트·약속 경고)에 넣지 않는다. 대신 편집 그리드에서만 경고색 테두리(`.ovl`)와 툴팁 "같은 페이지 루틴과 겹침"으로 표시한다
- 페이지 편집 그리드에는 다른 활성 페이지의 아이템이 흐리게 깔려 보인다 (참고용, 클릭 불가)

## 접힌 띠 · 자정 넘김 표시

- 설정 시간 범위(`dayStart`~`dayEnd`) 밖은 주간·일간·편집 그리드 위아래에 `.band` 로 접힌다. 띠에는 그 뷰(그 주/그 날/그 페이지)에서 범위 밖에 걸친 "루틴 N · 약속 M" 을 표시하고, 아무것도 없으면 `.band.empty`(6px). 클릭하면 `toggleExpand(key, side)` 로 그쪽 범위(00~dayStart 또는 dayEnd~24)가 그리드에 포함되고(`view.expand`, 키가 다른 곳으로 가면 초기화), 다시 클릭하면 접힌다. 펼치면 시간 수가 늘어 `fitGrids()` 가 --px 를 다시 계산한다
- 자정을 넘긴 약속·루틴은 두 조각: 첫날 `.seg-head`(위만 둥글게), 다음 날 `.seg-tail`(아래만 둥글게). 구글 조각은 `toLocalEvents()` 가 `seg` 를 붙이고, 로컬 자정 넘김은 `indexEvents()` 가 `src` 로 원본을 가리키는 두 조각을 만든다(클릭하면 `openEvent(ev.src||ev)`). 편집 그리드의 루틴 꼬리는 `.blk.tail[data-tail]`(다음 요일 상단, 클릭=이름 편집기, 드래그는 본체에서)
- 편집 그리드 드래그: 하단 리사이즈는 `s0+1440-SLOT` 까지 허용해 24:00 을 넘기면 `end < start` 로 저장. 넘긴 블록의 이동은 시작만 보이는 범위에 두고 길이를 유지

## 룩 · 모션 (docs/ref 참고 이미지 기준)

- 룩: iOS 이미지 = 컴포넌트(세그먼트·토글·알약 버튼·그룹 리스트 설정·굵은 제목), macOS 이미지 = 레이아웃(사이드바 216px, 헤더의 요일 작게 + 날짜 굵게, 오늘 빨간 원, 현재 시각 빨간 선 + 시각 pill, 작은 모서리·촘촘한 블록 여백, 긴 약속 블록엔 시간 줄). 캘린더 상단바(`calBar()`, `.bar.cal`)는 macOS 식 grid `1fr auto 1fr`: 왼쪽 큰 제목(월간 `2026년 10월`, 주간은 그 주가 속한 달 `2026년 9월`, 두 달에 걸치면 `2026년 9월–10월`(연도는 주 시작일), 일간 `10월 1일 수요일`), 가운데 일간/주간/월간 세그먼트, 오른쪽 `‹ 오늘 ›` 한 묶음(`.navpair`, 세 뷰 모두 버튼 이름은 오늘)과 그 왼쪽의 + 약속(월간·일간). 제목 길이가 바뀌어도 세그먼트는 정중앙, 화살표는 오른쪽 끝에 고정. 범례 칩은 그리드 위 왼쪽: 활성 루틴 페이지 → (연결 중이고 목록이 있으면) 읽는 캘린더 `.cal`(이름 + 캘린더 색) → 로컬 `약속` 칩 `.loc`(미연결이거나 로컬 약속이 남아 있을 때만). 규칙은 `styles.css` 맨 아래 "iOS / macOS 룩" 절에 모아 두었다(뒤에 와서 앞 규칙을 덮어씀)
- 월간 칩은 `eventStyle('chip')` 이 `--ec`(약속 색)만 넘기고 CSS 가 `color-mix` 로 옅은 배경(라이트 16%, 다크 30%) + 진한 글자를 만든다(iOS 칩). 시간축 뷰의 약속 블록은 채움 + 3px 왼쪽 띠(`inset box-shadow`). 월간 요일 헤더는 평일 진하게, `.we`(토·일) 흐리게
- 모션은 의존성 없이 Web Animations API 로 구현(`anim()`). 스프링은 감쇠 진동(ζ=1−bounce, ω=2π: 정규화 시간 1 에서 안착)을 `linear()` 이징으로 32점 샘플링(`springEasing(bounce)`), 각 150~250ms. `prefers-reduced-motion` 이면 `anim()` 이 즉시 최종 상태를 적용한다. `anim()` 은 `finished` 와 `duration+40ms` 타이머 중 먼저 끝나는 쪽으로 resolve 한다(애니메이션 클록이 멈춘 환경에서도 제거 등 후속 작업 보장)
  - 뷰 전환(`transitionMain`): `render()` 에서 `viewKey`(일/주/월/페이지)가 바뀔 때만 나가는 `.main` 을 `.leaving` 으로 겹쳐 페이드아웃 + 새 화면 페이드인/8px 슬라이드. ‹ › 이동은 즉시
  - 하단 시트(`openSheet`/`dismissSheet`): 설정 모달, 그리고 720px 이하 폭에서의 약속 모달. 딤 페이드, 시트 스프링 진입, Esc·바깥 클릭·90px 이상 아래로 드래그하면 닫힘. `.md` 위에 `.grab` 핸들
  - 약속 팝오버(`openPopover`/`dismissPopover`, 데스크톱 폭 `usePopover()` = 창 너비 > 720px): `openEvent(ev,dateKey,preset,anchor)` 의 `anchor={el,x,y}` = 클릭한 블록·칩·버튼 요소 + 클릭/드래그를 놓은 지점. 자리는 요소 사각형 오른쪽 → 왼쪽 → 지점 오른쪽 → 왼쪽 순으로 처음 들어가는 곳(일간 뷰의 폭 전체 블록은 지점 기준이 됨). 세로는 팝오버의 위쪽 모서리(오른쪽에 뜨면 왼쪽 위, 왼쪽에 뜨면 오른쪽 위)를 기준점 상단(블록 위쪽·클릭 지점)에 맞춰 아래로 펼치고, 아래가 부족하면 위로 밀어 12px 여백 안에 둔다. 폭 360 `.md.pop`(`data-side`), 화살표 없음, 딤 없는 투명 `.ov.clear`, 기준점에 닿은 위쪽 모서리를 `transform-origin` 으로 scale .9→1 스프링 120ms. 충돌 박스로 높이가 바뀌면 `md._place()` 로 다시 배치. Esc·바깥 클릭으로 닫힘, 드래그 이동 없음. 필드·검증·충돌 경고는 시트와 같다
  - 블록 드래그(편집 그리드 루틴 블록, 주간·일간 약속 블록): 잡으면 `scale(1.02)` + `.dragging` 그림자, 놓으면 재렌더 뒤 `pendingSettle` 로 그 블록을 1.02→1 스프링 안착(`settleBlock`, `.egrid`·`.wgrid` 둘 다 찾는다)
  - 토글·세그먼트: `.sw .knob`(실제 요소)와 `.seg .pill`(선택 배경)이 이전 위치에서 미끄러진다(`pendingKnob`, `segPrev` → `animateKnob`/`layoutSegs`, render 끝에 호출)
- 비교표와 스크린샷은 `docs/design-review.md`, `docs/shots/`
- 헤드리스 검증: 가상 시간에서는 애니메이션이 진행되지 않으므로 동작 검사는 Chrome `--force-prefers-reduced-motion` 으로 돌리고(`tests/run.py` 가 이 플래그로 돌린다), 프레임 캡처는 `document.getAnimations()` 를 원하는 시각으로 pause 해서 찍는다

## 그리드 레이아웃 (편집·주간·일간·월간)

- 세 시간축 그리드는 `grid-template-columns: <시간열> repeat(7, minmax(0,1fr))`, 셀 `min-width:0` 이라 내용 길이가 열 폭에 영향을 주지 않고 창 너비에 맞춰 늘어난다(월간도 `minmax(0,1fr)`). 열당 76px 미만이 되면 `min-width`(주간 580px, 편집 576px)로 래퍼에 가로 스크롤 (900px 창에서 사이드바 240px 를 빼고도 폭에 맞도록 76px 로 잡음)
- 세로 좌표(열 높이, 눈금, 블록 top/height)는 전부 `calc(var(--px) * 시간)` 이다. `hourPx()`/`fitGrids()` 가 설정 `hourHeight` 에 따라 `--px` 를 그리드 요소에 넣는다. 드래그·리사이즈의 픽셀 계산은 그때그때 `--px` 를 읽는다(`PXv()`)
- 제목이 길면 월간 칩은 시간을 두고 제목만 말줄임, 블록은 한 줄 말줄임 + 툴팁에 전체

## 라벨 색 · 형제 블록 (페이지 편집기)

- 라벨 정규화 `labelKey()`: trim + 연속 공백을 하나로. 색과 형제 판정 모두 이 키로 비교
- **같은 이름끼리 같은 색** (`page.colorByLabel`): `blockStyle()` 이 현재 테마의 `--p0..--p5` 실제 색을 HSL 로 읽어(`refreshPalette()`, render 마다) 라벨 해시(FNV-1a) % 6 으로 고른 변형(`LABEL_VARIANTS`: 명도 -16/-8/+8/+16/+24/+32%p 사다리 + 채도 ±8~12%p, 색상 유지; 기본색이 밝은 다크 팔레트에서는 명도 방향을 반대로)을 배경으로 준다. 명도가 62% 를 넘으면 글자색을 어둡게. 이름 없는 블록은 기본색. 편집 그리드·주간 뷰 모두 적용, 꺼진 페이지는 단색
- **형제 블록** `siblingsOf(p,it)`: 같은 페이지에서 시작·끝·라벨키가 같은 블록들(요일만 다름). 라벨 편집창의 월~일 체크박스는 형제가 있는 요일이 체크되며, 현재 블록의 요일은 해제 불가
  - 체크: 입력 중인 이름을 `commitLabel()` 로 형제 전체에 확정한 뒤 그 요일에 같은 시간·이름 블록 생성. 해제: 그 요일 형제 삭제. 둘 다 `pendingEdit` 로 다시 그린 뒤 편집기를 같은 블록에 재오픈
  - 이름 확정(Enter/blur/드래그 전 settle)은 형제 전체의 이름을 바꾼다. 시간은 각자 독립이라 표·드래그로 한 요일 시간을 바꾸면 그 블록은 형제에서 빠진다(체크 해제로 보임)
  - ✕ 삭제는 현재 블록만

## 구글 캘린더 (약속 저장소)

- 설정 모달 구글 탭: `Google 연결` → GIS 팝업(요청 스코프 `GOOGLE_SCOPES` = `calendar.events` + `calendar.calendarlist.readonly`) → 토큰을 `G.token`(메모리)에만 둔다. **localStorage 에 토큰 저장 금지.** `연결 해제` 는 토큰 revoke + 구글 이벤트·캘린더 목록·선택 제거(로컬 데이터 그대로)
- **스코프와 호출의 대응**: `calendar.events`(필수)로 허용되는 Calendar API 는 `events.list/insert/patch/delete` 뿐이다(어느 캘린더든 ACL 이 허용하는 한). `calendars.get` 은 부르지 않는다. 읽을 캘린더 목록 `users/me/calendarList` 는 이 스코프로 403 이라 **`calendar.calendarlist.readonly` 를 선택 스코프로 함께 요청**한다(최소 범위; `calendar`·`calendar.readonly` 가 있어도 충분). 토큰에 목록 스코프가 없으면(`hasListScope` → `G.canList=false`) 연결은 유지하되 primary 만 읽고 구글 탭에 "다시 연결 (권한 허용)"(`googleConnect({consent:true})` = `prompt:'consent'`). 목록 호출은 `gapiCall(…,{optionalScope:true})` 라 403 이어도 연결을 끊지 않는다. 새 호출을 추가할 때 스코프를 더 늘리지 않는다
- **스코프 검사**: 토큰 응답의 `scope` 에 `calendar.events`(또는 전체 권한 `calendar`)가 없으면(`hasEventsScope`) 토큰을 버리고 `googleNeedConsent()` → **미연결(`expired`) + `G.needConsent=true`**, 탭에 안내와 "다시 연결 (권한 허용)". 그 버튼의 `googleConnect()` 는 `prompt:'consent'` 로 동의 화면을 다시 띄운다(권한을 받으면 `needConsent=false`). API 가 scope 부족 403(`isScopeError`: 메시지 "insufficient authentication scopes" / `errors[].reason` `insufficientPermissions` / `details[].reason` `ACCESS_TOKEN_SCOPE_INSUFFICIENT`)을 줘도 같은 처리. `needConsent` 는 메모리에만 있어 새로고침 뒤의 자동 재연결은 평소처럼 `prompt:'none'` 이고, 실패하면 `expired` + "다시 연결"(`prompt:''` 면 구글이 부족한 권한의 동의 화면을 띄운다)
- 연결 여부 플래그 `routine-cal-google-linked`(값 `'1'`), 마지막 계정 이메일 `routine-cal-google-hint`(토큰 아님), 읽을 캘린더 선택 `routine-cal-google-cals`(캘린더 id JSON 배열)를 별도 키에 둔다(백업 데이터 키와 분리). 페이지 로드 시 설정 `googleKeepLogin`(구글 탭 "로그인 유지", 기본 true)이 켜져 있고 플래그가 있으면 `googleAutoReconnect()` → `googleConnect({silent:true})` 가 `requestAccessToken({prompt:'none', hint:이메일})` 로 **UI 없이** 재연결한다. 실패(`consent_required`, `interaction_required`, 쿠키·팝업 차단 등)하면 자동으로 팝업을 띄우지 않고 `expired` 상태 + `G.note` 로 탭에 "다시 연결" 만 보여주며 플래그는 유지(해제 시 둘 다 삭제). 수동 연결은 `prompt:''` + hint. 흐름은 `console.info('[gcal]', …)` 로 남긴다(시작·GIS 준비·요청 옵션·콜백 응답의 error 값)
- Chrome 이 서드파티 쿠키를 차단하면 조용한 재연결이 실패할 수 있어 구글 탭에 허용 안내를 둔다
- 상태 `G.status`: `off` | `connecting` | `on` | `expired`. API 가 401 을 주거나 `expires_in` 이 지나면 `expired` 로 바꾸고 이벤트를 비운 뒤 탭에 "다시 연결" 을 보여준다
- 계정 이메일은 `fetchGoogleEmail()`: `events.list?maxResults=1&fields=summary` 응답의 `summary`(primary 캘린더 제목 = 계정 이메일, `@` 가 없으면 빈 문자열). `calendars.get` 은 `calendar.events` 스코프로 403 이라 쓰지 않는다
- **읽을 캘린더**(`loadCalendarList`, 연결 직후): `users/me/calendarList?fields=items(id,summary,summaryOverride,backgroundColor,accessRole,primary)` → `G.calendars=[{id,name,color,role,primary}]`(primary 먼저, 없으면 합성; 실패·권한 없음이면 `null` + `G.calNote`). 구글 탭 "읽을 캘린더" 체크박스(이름 + 색 점 `.cdot`, 기본 캘린더는 체크 고정, reader 는 "읽기 전용" 표시). 선택은 `GCALS_KEY` 에 id 배열. `readCalendars()` = primary + 체크한(목록에 있는) 캘린더, 목록이 없으면 `'primary'` 별칭 하나. 체크를 바꾸면 `G.anchor=null;render()`. 범위 밖: 캘린더 간 이동
- **캘린더별 색**: 구글 탭의 캘린더 항목(`.callist .crow`)마다 스와치 줄 `.swatches.cal` = `G`(구글 기본색 사용, 배경은 calendarList 의 `backgroundColor`) + 약속 팔레트 6색. 선택은 `GCOLORS_KEY`=`routine-cal-google-calendar-colors` 에 `{캘린더 id: 0~5}`(구글 기본색은 키 삭제 = null). 읽기 체크를 해제해도 색은 남고, 연결 해제 때 선택 키와 함께 삭제. `eventColorOf(ev)`: 구글 일정이면 그 캘린더(`ev.cal`)의 팔레트 색 → 없으면 `cal.color`(구글 기본색) → 그것도 없으면(목록 없음 `PRIMARY_ONLY`) 설정 `eventColor`; 로컬 약속은 항상 설정 `eventColor`. 월간 칩(`--ec`)·주간/일간 블록·종일 줄·설정의 색 점 모두 같은 함수. 드래그 생성 고스트는 연결 중이면 primary 캘린더 색. 바꾸면 `render()` 로 세 뷰 즉시 반영. 범위 밖: 이벤트 개별 색(구글 `colorId`), 캘린더 이름 변경
- 조회 범위: 표시 중인 달(월간은 `view.ym`, 주간은 주 시작일의 달) ±1개월 = `[전달 1일, 다다음달 1일)`. `ensureGoogleEvents(ym)` 은 읽을 캘린더마다 `fetchGoogleEvents(cal,…)` 를 **병렬**로 돌리고 **캐시는 캘린더별** `G.calCache[id]={ym,events}` — 캐시가 있는 캘린더는 건너뛰고(체크 해제·재체크는 조회 없이 `assembleGoogleEvents` 로 조립만) 달이 바뀌거나 새로 체크한 것만 조회한다. 쓰기 뒤에는 `invalidateGoogle(calId)` 로 그 캘린더만 지운다. `G.events` 는 선택 캘린더 캐시의 합. 끝나면 `render()`
- `toLocalEvents()` 가 구글 이벤트 하나를 화면용 조각 배열로 바꾼다(`id:'g:<id>'`, `gid`, `raw`, `google:true`, `allDay`, `recurring`, `link`, `note`=description, `cal`=캘린더 항목 참조). 종일은 `end.date` exclusive 라 하루 뺀 범위 한 조각. 여러 날에 걸친 시간 이벤트는 날짜별 조각(`id:'g:<id>:<날짜>'`, 첫날 start~24:00 `seg:'head'`, 중간 00:00~24:00 `'mid'`, 마지막 00:00~end `'tail'`, 최대 62일)으로 나누고 편집은 `raw` 의 실제 시작·끝으로 한다. `cancelled` 는 버린다
- **약속 저장소**: 연결돼 있으면 약속 폼(`openEvent`)이 직접 쓴다: **추가는 primary 에 `POST`, 수정·삭제는 그 이벤트가 속한 캘린더(`ev.cal.id`)에 `PATCH`/`DELETE`**(`gEventUrl(id,calId)`, `toGoogleBody`). 읽기 권한뿐인 캘린더(`isReadOnlyCal`: accessRole reader/freeBusyReader)의 일정은 폼에 안내 + 저장·삭제 비활성, 블록 드래그 불가. 성공하면 `invalidateGoogle(calId)` 로 그 캘린더만 다시 조회. 실패하면 토스트에 "상태코드 메시지" 를 보여주고 로컬 상태는 바꾸지 않는다. 401 은 만료 처리(재연결 유도), 403 중 scope 부족은 `googleNeedConsent()`(미연결 + 재동의 안내), 그 외 403(캘린더 ACL·할당량 등)은 토스트만
  - 폼의 메모는 `description` 과 왕복: `draftFromGoogle` 이 description 을 메모로 채우고, `toGoogleBody` 는 항상 `description: note||''` 를 보낸다(비우면 구글 쪽 설명도 지워짐, HTML 설명은 원문 그대로 보임). 다른 기기에서 고친 설명은 달을 옮기는 등 재조회 때 반영된다. 로컬 → 구글 옮기기도 메모를 함께 보낸다
  - 폼의 시작일~종료일은 구글에서는 연속 구간(시작일+시작시간 ~ 종료일+끝시간)이 된다. 종일 이벤트는 폼에 00:00~23:59 로 보이며 그대로 두고 저장하면 종일로 유지(time 입력은 24:00 을 못 보여줌). 자정에 끝나는 이벤트는 다음날 00:00 으로 표기. 반복 일정은 `singleEvents` 인스턴스 id 로 PATCH/DELETE 하므로 "이 일정만" 바뀐다
  - 로컬 `S.events` 는 미연결 상태에서만 새로 만들 수 있고 그때 "임시" 배지(`.tmp`)가 붙는다. 연결 중에 남아 있는 로컬 약속은 배지 없이 편집·삭제만 된다. 구글 탭의 "로컬 약속 N개 구글로 옮기기"(`migrateLocalEvents`) 는 날짜마다 이벤트를 하나씩 만들고 성공한 것만 로컬에서 지운다. JSON 백업에는 로컬 약속만 들어간다(구글 이벤트는 `S` 에 없음)
- 표시: `toLocalEvents()` 가 구글 이벤트를 화면용 조각으로 바꾼다(여러 날에 걸친 시간 이벤트는 날짜별 조각, `gid`/`raw` 로 원본 참조). `indexEvents()` 가 로컬 약속과 구글 조각을 함께 날짜별로 묶는다(종일 먼저). 월간은 `.ev`(약속 색 옅은 배경 + 진한 글자), 종일은 `.ev.allday` 한 줄. 주간·일간은 `.blk.evb`(채움), 종일은 헤더 아래 `.wad` 줄. 구글과 로컬을 시각적으로 구분하지 않는다. 클릭하면 편집 모달(`draftFromGoogle(raw)` 로 실제 시작·끝을 채움)
- 충돌: 시간 있는 구글 이벤트는 로컬 약속과 같은 규칙(`eventConflicts`)으로 활성 루틴과 검사해 경고 점·경고색. 종일 이벤트는 검사하지 않는다
- 범위 밖: 루틴 업로드, 이벤트 개별 색(colorId), 캘린더 간 이동, 참석자·알림·장소, 반복 규칙 편집

## 백업 (JSON 내보내기/가져오기)

- 설정 모달(사이드바 맨 아래 ⚙ 설정) 의 백업 탭. 내보내기는 `routine-calendar-YYYY-MM-DD.json` 다운로드, 가져오기는 파일 선택 → 미리보기(페이지·루틴·약속 수) → 덮어쓰기 / 합치기
- 파일 형식: `{ version: 1, exportedAt: ISO 문자열, pages, events, settings }`. `version` 이 1이 아니면 거부
- `validateBackup()` 은 모든 레코드를 엄격히 검사(id 문자열, day 0~6, HH:MM, YYYY-MM-DD, 같은 배열 안 id 중복 없음)하고 알려진 필드만 복사한 새 객체를 만든다. 약속의 `note` 는 문자열일 때만 복사(없는 예전 파일도 그대로 통과). 실패하면 에러 토스트만 띄우고 기존 데이터는 그대로
- 덮어쓰기: `confirm` 후 `S` 전체 교체(설정·테마 포함). 합치기(`mergeBackup`): id 기준 중복 제거 — 새 id 의 페이지·약속만 추가하고, 같은 id 페이지는 기존 것을 두고 그 안의 새 id 루틴만 추가. 설정은 유지

## 코드 구조 (`app.js`)

세 섹션으로 나뉜 IIFE 하나. 더 쪼개지 말 것.

1. **상태 · 충돌 로직**: 상수(`KEY`, `DAYS`, `PCOL`), 유틸(`toMin`, `fromMin`, `ymd`, `wd`, `overlap`…), `load`/`save`, `applyTheme`, 설정 기본값(`SETTINGS_DEFAULTS`, `cfg`, `dayOrder`, `weekStartOf`), 백업 검증·합치기(`validateBackup`, `mergeBackup`), 구글 연동(`G`, `googleConnect`/`googleDisconnect`, `ensureGoogleEvents`, `toLocalEvents`), `view` 상태, `activeItems`/`eventConflicts`/`pageConflicts`
2. **렌더링**: `render()` 가 `#app` 을 통째로 다시 그린다. `h()` 로 DOM 생성. 사이드바(`캘린더` 항목 하나 + 루틴 페이지 목록 + 하단 고정 ⚙ 설정), 월간, 주간, 일간, 페이지 편집기, 드래그 그리드, 라벨 편집기
   - 캘린더 뷰 전환은 상단바 세그먼트(`calSeg()`: 일간/주간/월간, `setCalView()`). 세 캘린더 뷰의 상단바는 `calBar(title,{prev,next,today},addBtn)` 하나로 그린다. 마지막 뷰는 `routine-cal-view` 키에 기억(`lastCalView()`), 백업과 무관
   - 주간과 일간은 `timeGridBody(dates)` 를 공유한다(7열/1열). 일간(`renderDay`)은 `view.day`(YYYY-MM-DD) 기준으로 ‹ › 하루 이동·오늘·+ 약속. 주간의 오늘 버튼은 이번 주로 간다. 활성 페이지가 없어도 빈 그리드는 항상 그리고 위에 얇은 `.notice` 한 줄만
   - 일간·주간의 빈 시간을 드래그하면 약속이 생긴다(편집 그리드와 같은 30분 스냅·고스트, 놓으면 `openEvent(null, 날짜, {startTime,endTime})`). 5px 미만 움직임은 클릭 = 그 슬롯부터 기본 길이. 루틴 블록은 배경(`.blk.rt`, 흐림)이라 그 위에서 시작해도 된다
   - **약속 블록(`.blk.evb`) 조작은 편집 그리드 루틴 블록과 같다**: 본체 드래그=이동(주간은 다른 날 열로도, `dayAt`), 상·하단 6px `.rs`=시작/끝 조절, 30분 스냅, 최소 30분, 끝은 23:59 까지. 5px 미만 움직임은 클릭 = 편집 팝오버(pointerup 에서 연다, onclick 없음). pointerdown 은 열로 전파하지 않는다. 드래그 중 `eventConflicts` 로 겹침을 계산해 `.cf` 테두리를 미리 보여주고, 놓으면 `commitEventDrag()`: 로컬 약속은 날짜 범위를 요일 차이만큼 옮기고 시간을 바꿔 `save()`, 구글 이벤트는 `start`/`end` 만 PATCH 하고 응답으로 `G.events` 의 그 `gid` 조각을 갈아끼운다(재조회 없음). 실패하면 상태를 바꾸지 않고 `render()` 로 원위치 + 토스트. 종일(`.wad` 줄)과 조각(`seg` 있음: 자정 넘김·여러 날 구글 이벤트, 로컬 자정 넘김)은 `.mv` 없이 클릭만. 놓은 블록은 `pendingSettle` 로 안착. 범위 밖: 월간 뷰 드래그, 반복 이벤트 전체 시리즈 이동
   - 약속 블록·칩 색: 구글 일정은 캘린더별 색(`eventColorOf`, 지정 없으면 구글 기본색), 로컬 약속은 설정의 약속 색(시간축 뷰는 채움 + 왼쪽 띠, 월간 칩은 옅은 배경; 툴팁에 [구글] 없음). 툴팁(`eventTip`)은 제목(+겹침 표시) 다음 줄에 메모의 첫 줄(비어 있지 않은 첫 줄). 구글 일정은 제목 뒤에 ` · 캘린더 이름`(기본 캘린더는 생략). 미연결 상태의 로컬 약속에만 작은 "임시" 배지. 활성 루틴과 겹치면 월간은 점, 시간축 뷰는 경고색 안쪽 테두리
   - 주간 뷰 겹침 배치(`layoutOverlaps`): 같은 요일에서 겹치는 루틴 블록은 이어져 겹치는 묶음별로 열을 배정해 폭을 n등분(구글 캘린더 방식). 3열 이상이면 라벨을 빼고 title 툴팁만. 겹치지 않는 블록은 기본 폭. 약속 블록은 대상 아님
   - 편집 그리드 블록 조작(`renderEditGrid`): 본체 드래그=이동(요일 간 이동 가능), 상단/하단 6px 핸들(`.rs`)=시작/끝 조절. 30분 스냅, 최소 30분, 06:00~24:00 안으로 클램프. 5px 미만 움직임은 클릭(이름 편집기). 드래그 중엔 시간 텍스트만 바꾸고 놓을 때 `save()`+`render()`. 블록을 누르면 열려 있던 이름 편집기는 `settleLabelEditor()` 로 렌더 없이 확정한다 (드래그 도중 재렌더 방지)
3. **이벤트 모달 · 설정 · 토스트**: `openEvent`(제목·시작일·종료일·시작 시간·끝 시간·메모 textarea; 데스크톱은 `openPopover`, 좁으면 `openSheet`)
   - **시간 입력은 `timePickerHost()` 의 휠 피커**(`<input type=time>` 아님): `.tf` 버튼을 누르면 끝 시간 label 뒤에 `.tpick`(시 00~23 · 분 5분 단위, 5줄 × `TROW` 32px, 가운데 행 선택)가 폼 전체 폭으로 펼쳐진다. 휠(마우스 한 눈금 = 한 칸, 트랙패드는 32px 마다)·드래그(5px 미만은 행 클릭)·키보드(↑↓ 한 칸, ←→ 열 전환, 숫자 타이핑 점프 — 시는 첫 자리 3 이상이면 즉시 확정하고 분 열로, 분은 두 자리를 5분 반올림, 1.2초 뒤 버퍼 초기화, Enter/Esc 닫고 필드로 포커스). 바깥 클릭으로 닫힘, 한 폼에 하나만, 값은 바뀔 때마다 바로 반영. 스냅은 `.wlist.snap` 의 CSS transition(reduced-motion 이면 즉시). 5분 단위가 아닌 값(구글 10:07 등)은 가장 가까운 행을 보여주고 건드리기 전까지 값은 그대로. 루틴 표의 `<input type=time>` 은 그대로(범위 밖: 날짜 피커, 1분 단위)
   - **길이 유지**: `dur`(분, 연속 = 종료일시 − 시작일시; 새 약속은 설정 기본 길이, 드래그 생성은 그 범위, 기존 약속은 현재 길이)를 두고 시작일·시작 시간을 바꾸면 `followEnd()` 가 끝 = 시작 + dur 로 종료일·끝 시간을 맞춘다(24:00 을 넘으면 종료일 +1). 종료일·끝 시간을 직접 바꾸면 `durOf()` 로 dur 를 다시 잡는다(0 이하면 무시). 새 약속은 열 때 한 번 `followEnd()` 로 기본 길이를 적용, `openSettings`(탭: 일반/약속/구글/백업/알림, `exportBackup`·`fitHeight` 포함, 항상 하단 시트), `toast`

상태가 바뀌면 `save()` 후 `render()` 를 호출하는 단순한 방식. 부분 갱신·가상 DOM 없음.

## 아일랜드 안의 창 · 제목 서식 · 루틴 페이지 올리기

- **호스트 브리지(`HOST`)**: 다이나믹 아일랜드(Windows 앱)의 WebView2 안에서 열리면 `window.chrome.webview` 가 있고 `HOST` 가 생긴다. 브라우저에서는 `null` 이고 아래 분기는 모두 돌지 않는다
  - 토큰은 `hostToken()` 이 앱에서 access token 만 받는다(메모리에만, 5분마다 다시 물음). GIS 는 부르지 않는다. 401 이면 거절된 토큰을 알려 새로 받고 **한 번만** 다시 한다. 쓰기가 끝나면 `hostSaved()` 가 `saved` 를 보낸다(250ms 로 묶음)
  - 색은 앱의 토큰(`--surface`, `--raised`, `--text-*`, `--accent`, `--radius-*`, `--inset`)을 `applyHostTheme()` 이 그대로 넣고 `styles.css` 끝의 `:root[data-host]` 가 편집기 토큰으로 옮긴다. 모양(매트한 블록, 알약 단추, 색 점 일정, 부분 그림자)도 `:root[data-host]` 안에서만 바꾼다. **웹의 모습은 바뀌면 안 되므로 이 구역의 모든 선택자는 `:root[data-host]` 로 시작한다.** 앱의 `material`(노이즈·윤곽·그림자 모양)은 `applyHostTheme()` 이 `--noise`, `--edge`, `data-shadow` 로 넣는다. 테마 설정·알림 탭·연결 해제는 숨긴다
  - Esc 는 열린 폼이 없을 때만 창을 숨긴다. 창은 숨은 채 오래 살아 있으므로 다시 보일 때(`shown`) 날이 바뀌었으면 새로 연다(`today` 가 상수)
- **제목 서식**: `[태그] 제목 (가일정)`. `parseTitle`/`composeTitle`. 폼에서는 `titleField()` 가 태그와 가일정을 입력칸 **밖에** 보여주고 저장할 때 붙인다. **입력 중에 입력칸의 값을 바꾸지 말 것**(한글 조합이 깨진다). 안 고친 제목은 글자 그대로 저장한다
- **태그 추천**: `suggestTag()` 가 예전 제목(기본 캘린더 1년, `ensureTitles()`, 연결마다 한 번, 메모리에만)과 비교한다. **이 저장소는 공개다. 실제 태그나 일정 제목을 코드·테스트·문서에 적지 말 것**
- **태그 색**: `tagColorId()`. 설정에서 고른 것(`routine-cal-tag-colors`) → 예전 일정에서 절반 넘게 쓴 색 → 없음. 태그를 새로 달거나 바꿀 때만 `colorId` 를 보낸다. 화면에서는 일정의 색이 캘린더 색보다 먼저다
- **루틴 페이지 올리기**: `uploadPage(p)`. 페이지 하나 = 세부 캘린더 하나, 루틴 하나 = 매주 반복 일정 하나. 짝은 캘린더 설명의 `routine-calendar-page:<페이지 id>` 와 일정의 `extendedProperties.private.rcItem` 으로 찾고, `rcSig` 가 다른 것만 고친다. 표식 없는 일정은 건드리지 않는다. 페이지를 켜고 끄면 `calendarList` 의 `selected` 가 따라간다. 페이지를 지워도 구글의 캘린더는 숨기기만 한다
- **스코프 하나를 더 쓴다**: `calendar.app.created`(앱이 만든 캘린더만). 일정 권한만으로는 캘린더를 만들 수 없어서다. 브라우저에서는 처음 올릴 때만 더 요청하므로 안 쓰면 동의 화면이 전과 같다

## 작업 시 주의

- 기능 추가·디자인 변경보다 현재 동작 유지가 우선. 동작이 바뀌는 수정은 먼저 확인
- `KEY` 값과 위 데이터 모델의 필드명은 기존 `localStorage` 데이터와 호환되어야 한다
- 프레임워크·빌드 도구·파일 추가 분할 금지
- **검증 하네스는 `tests/` 에 저장한다** (`t-<이름>.html` + 공용 `tests/lib.js`, 러너 `tests/run.py`, 목록은 `tests/README.md`). **브리프를 끝낼 때 `python tests/run.py` 전체 실행이 통과해야 한다.** 동작을 바꾸거나 더하면 해당 하네스를 같이 고치고, 새 동작엔 새 하네스를 둔다. 하네스는 `app.js` 원문의 IIFE 를 벗겨 평가해 내부 함수·상태를 `RC.<이름>` 으로 부르므로 프로덕션 코드에 테스트용 훅을 넣지 않는다. 변형(쿼리·창 크기)은 파일 첫 줄 `<!-- variants: s=A s=B@600x800 -->`
