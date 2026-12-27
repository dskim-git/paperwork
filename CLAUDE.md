# paperwork 프로젝트 작업 규칙

Vanilla JavaScript + Vite 프로젝트입니다. 컴퓨터에서는 로컬(`localhost`)에서 실행하고, 아이패드에서 쓰기 위해 GitHub에 올린 뒤 Vercel과 연동해 배포합니다. 배포해도 한 사람(소유자 계정)만 쓸 수 있게 막습니다.

자료는 Firestore(기록·서지·주장)와 Google Drive(PDF)에 둡니다. 자세한 것은 `docs/앱-청사진.md` 6절. AI 기능은 Claude API를 Vercel 서버 함수(`api/ai.js`)로 부릅니다(11절).

**코드 작업 전에 이 문서를 먼저 확인합니다.**

## 작업 규칙

1. HTML, CSS, JavaScript는 각각 별도 파일로 작성합니다. (인라인 `<style>`, `<script>` 코드 블록은 쓰지 않습니다.)
2. 파일 위치
   - `index.html`: 프로젝트 루트
   - 애플리케이션 CSS / JavaScript: `src/` 폴더
   - 서버 함수: `api/` 폴더(Vercel 규약. 함수가 아닌 공용 코드는 `api/_lib/`). 로컬에서는 `vite.config.js`의 플러그인이 같은 파일을 `/api/*`에 붙입니다.
   - `vite.config.js` 등 설정 파일: 프로젝트 루트
3. JavaScript는 ES 모듈로 연결합니다. (`<script type="module" src="/src/main.js">`)
   CSS는 JavaScript 진입 파일(`src/main.js`)에서 `import './style.css'`로 불러와 Vite 빌드에 포함되게 합니다.
4. 외부 JavaScript 라이브러리는 `npm install`로 설치하고 `import`해서 씁니다. CDN은 쓰지 않습니다.
   - 예외는 Google Identity Services와 Google Picker뿐입니다. Google이 스크립트 주소로만 제공하므로 `index.html`에 `<script>`로 싣고 그 까닭을 주석으로 적습니다.
5. 기존 파일과 설정을 먼저 확인하고, 필요한 부분만 수정합니다.
6. Firebase 설정값과 OAuth 클라이언트 id는 `.env.local`에 `VITE_` 접두사로 둡니다(`*.local`은 `.gitignore`에 있음). `.env.example`에는 이름만 적습니다. 진짜 비밀은 `ANTHROPIC_API_KEY` 하나이며 `VITE_` 없이 두어 서버 함수만 읽습니다. 브라우저 코드에서 `import.meta.env`로 읽으려 하지 않습니다.
7. Firestore 보안 규칙은 `firestore.rules` 파일로 저장소에 둡니다. 콘솔에서 바꾸면 파일에도 옮겨 적습니다.

## 빌드 / 실행

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 로컬 개발 서버 |
| `npm run build` | 프로덕션 빌드 (`vite build`) → `dist/` |
| `npm run preview` | 빌드 결과 미리보기 |

- `vite.config.js`는 최소한으로 둡니다. 진입점은 기본값인 루트의 `index.html`, 빌드 출력 폴더는 기본값인 `dist`를 쓰므로 따로 지정하지 않습니다.
  - 예외로 `build`에 덩어리 나누기 하나만 둡니다(2026-12-28): Firebase는 `firebase` 덩어리로 따로 내고(배포마다 다시 받지 않게), pdf.js는 `src/features/reader/pdfjs-loader.js`의 동적 import로만 불러 PDF를 열 때 받습니다. 새 코드에서 `pdfjs-dist`를 정적으로 import하지 않습니다.
- `dist/`는 빌드 산출물이며 `.gitignore`에 포함되어 있습니다.

## Vercel 배포

- GitHub(비공개 저장소) `main`에 push하면 Vercel이 저절로 배포합니다. 콘솔에서 할 일과 확인 순서는 `docs/배포.md`.
- Framework Preset: Vite / Build Command: `npm run build` / Output Directory: `dist` / Install Command: 기본값
- 환경변수: `.env.local`의 `VITE_` 아홉 개와 `ANTHROPIC_API_KEY`를 Vercel 프로젝트에 그대로 넣습니다. `VITE_`는 빌드 때 박히므로 바꾸면 Redeploy. `ANTHROPIC_API_KEY`는 서버 함수가 실행 때 읽습니다.
- 새 주소는 Firebase 승인 도메인과 OAuth 클라이언트의 JavaScript 원본에 더해야 로그인과 드라이브가 됩니다.
- 해시 라우터라 rewrite 설정(`vercel.json`)이 필요 없습니다. Node 버전은 `package.json`의 `engines`(24.x)로 고정합니다.

## 함께 볼 문서

- `docs/앱-청사진.md`: 이 앱이 무엇을 만드는지, 자료 구조, 화면, threadmark에서 가져온 것과 버린 것, 만드는 순서. 코드 작업 전에 읽는다.
- `goprove-handoff/README.md`: 연구 자료 인계 폴더의 안내. 연구 청사진(`01-blueprint/연구-청사진.md`)이 앱의 주제 번호와 기록 항목의 출처다.
- `goprove-handoff/local-only/`는 git에 올리지 않는다(폴더 안 `.gitignore`가 막는다).
