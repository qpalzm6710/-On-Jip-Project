import { defineConfig } from 'vitest/config';
import { motionDocs } from './vite.motion.mjs';
export default defineConfig({
  plugins: [motionDocs({ external: true })], // 운영 빌드: 숨숨이 모션의 스크립트를 따로 파일로 내보낸다(배포 서버가 인라인 스크립트를 막는다)
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  test: { environment: 'jsdom', setupFiles: ['./src/test-setup.ts'], clearMocks: true },
});
