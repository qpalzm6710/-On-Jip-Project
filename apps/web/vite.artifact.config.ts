// 공유용 미리보기(artifact/) 전용 빌드 설정. 모의 자료를 번들에 넣고, 서버 없이 돌게 한다. 운영 빌드(vite.config.ts)와 무관하다.
import { defineConfig } from 'vite';
import { motionDocs } from './vite.motion.mjs';
export default defineConfig({
  plugins: [motionDocs({ external: false })], // 미리보기는 모션 문서를 그대로 쓴다
  root: 'artifact',
  define: {
    'import.meta.env.DEV': 'true', 'import.meta.env.PROD': 'false',
    'import.meta.env.VITE_MOTION_FILES': JSON.stringify(process.env.MOTION_FILES === '1' ? '1' : ''), // 1 이면 숨숨이 모션을 본문에 넣지 않고 따로 올린 파일에서 읽는다
    'import.meta.env.VITE_USE_MOCK': '"1"', 'import.meta.env.VITE_MOCK_HOUSEHOLD': '"0"', // 가구 없음으로 시작: 가입 뒤 숨숨이의 방이 나온다(홈 바로 보기는 모의 가구를 따로 만든다)
  },
  build: { outDir: '../dist/artifact', emptyOutDir: true, cssCodeSplit: false, assetsInlineLimit: 100_000_000, rollupOptions: { output: { inlineDynamicImports: true } } },
});
