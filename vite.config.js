import { Readable } from 'node:stream';

import { createServerModuleRunner, defineConfig, loadEnv } from 'vite';

// 진입점은 루트의 index.html, 빌드 출력은 dist. 둘 다 Vite 기본값이라 따로 적지 않는다.

/**
 * 로컬 개발에서 /api/*를 Vercel 서버 함수(api/<이름>.js)로 잇는다.
 *
 * Vercel은 api/ 폴더의 파일을 서버 함수로 배포한다. 로컬에서도 같은 코드가 돌아야 하므로
 * Vite 개발 서버의 미들웨어로 그 파일을 불러 호출한다. 함수는 Web 표준 Request/Response를 쓰므로
 * Node의 req/res를 그쪽으로 바꾸기만 하면 된다. 함수 파일은 Vite의 서버 모듈 러너로 불러온다.
 * 러너가 파일 변경을 지켜보므로 api/ 안의 어느 파일(_lib 포함)을 고쳐도 다음 요청에 새 코드가 돈다.
 * 프로덕션 빌드에는 아무 영향이 없다(개발 서버에서만 산다).
 *
 * 환경변수: .env.local의 모든 값(VITE_ 접두사 없는 ANTHROPIC_API_KEY 포함)을 process.env에 넣어
 * 서버 함수가 Vercel에서처럼 process.env로 읽게 한다. 브라우저 번들에는 여전히 VITE_만 들어간다.
 */
function vercelApiDev() {
  return {
    name: 'paperwork-vercel-api-dev',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.root, '');
      for (const [key, value] of Object.entries(env)) if (!(key in process.env)) process.env[key] = value;

      const runner = createServerModuleRunner(server.environments.ssr);

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://localhost');
        const match = url.pathname.match(/^\/api\/([a-zA-Z0-9_-]+)\/?$/);
        if (!match) return next();

        try {
          const mod = await runner.import(`/api/${match[1]}.js`);
          const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
          const request = new Request(url, {
            method: req.method,
            headers: req.headers,
            body: hasBody ? Readable.toWeb(req) : undefined,
            duplex: 'half',
          });
          // Vercel의 웹 표준 꼴: export default { fetch }. 예전 꼴(함수 하나)도 받아 둔다.
          const fetchHandler = typeof mod.default === 'function' ? mod.default : mod.default?.fetch?.bind(mod.default);
          if (!fetchHandler) throw new Error(`api/${match[1]}.js가 fetch 함수를 내보내지 않습니다.`);
          const response = await fetchHandler(request);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.flushHeaders?.();
          if (!response.body) return res.end();
          for await (const chunk of response.body) res.write(chunk);
          res.end();
        } catch (error) {
          res.statusCode = 500;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: `서버 함수 오류: ${error.message}` }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [vercelApiDev()],
  build: {
    /*
      라이브러리(Firebase, pdf.js)는 앱 코드와 다른 덩어리로 낸다(2026-12-28 최적화).
      앱은 자주 배포하는데 라이브러리는 거의 안 바뀐다. 한 덩어리면 한 줄 고쳐 배포해도 1.3 MB를 다시 받지만,
      나누면 바뀐 앱 덩어리만 받고 라이브러리는 브라우저 캐시에서 쓴다. pdf.js는 동적 import라 PDF를 열 때만 받는다.
    */
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'firebase', test: /node_modules[\\/](@firebase|firebase)[\\/]/ }],
        },
      },
    },
    chunkSizeWarningLimit: 1300, // candidates 씨앗 JSON 덩어리(1.2 MB, 처음 한 번만 받음)가 경고를 내지 않게
  },
});
