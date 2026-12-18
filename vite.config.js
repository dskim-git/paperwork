import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

import { defineConfig, loadEnv } from 'vite';

// 진입점은 루트의 index.html, 빌드 출력은 dist. 둘 다 Vite 기본값이라 따로 적지 않는다.

/**
 * 로컬 개발에서 /api/*를 Vercel 서버 함수(api/<이름>.js)로 잇는다.
 *
 * Vercel은 api/ 폴더의 파일을 서버 함수로 배포한다. 로컬에서도 같은 코드가 돌아야 하므로
 * Vite 개발 서버의 미들웨어로 그 파일을 불러 호출한다. 함수는 Web 표준 Request/Response를 쓰므로
 * Node의 req/res를 그쪽으로 바꾸기만 하면 된다. 요청마다 다시 불러오므로 api/를 고쳐도 서버를
 * 다시 켤 필요가 없다. 프로덕션 빌드에는 아무 영향이 없다(개발 서버에서만 산다).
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

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://localhost');
        const match = url.pathname.match(/^\/api\/([a-zA-Z0-9_-]+)\/?$/);
        if (!match) return next();

        try {
          const file = pathToFileURL(`${server.config.root}/api/${match[1]}.js`).href;
          const mod = await import(`${file}?t=${Date.now()}`);
          const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
          const request = new Request(url, {
            method: req.method,
            headers: req.headers,
            body: hasBody ? Readable.toWeb(req) : undefined,
            duplex: 'half',
          });
          const response = await mod.default(request);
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
});
