// 배포 서버용 시연 화면(/preview.html) 빌드. 모의 자료를 쓰는 화면이라 기본 주소의 실제 서비스(vite.config.ts 빌드)와 섞이지 않게 따로 만든다.
// 운영 빌드가 만든 dist/ 안에 파일을 더하기만 한다(emptyOutDir 꺼짐).
import { defineConfig } from 'vite';
import { motionDocs } from './vite.motion.mjs';
export default defineConfig({
  plugins: [motionDocs({ external: true })], // 배포 서버가 인라인 스크립트를 막으므로 숨숨이 모션 스크립트를 파일로 내보낸다
  root: 'artifact',
  define: {
    'import.meta.env.DEV': 'true', 'import.meta.env.PROD': 'false',
    'import.meta.env.VITE_USE_MOCK': '"1"', 'import.meta.env.VITE_MOCK_HOUSEHOLD': '"0"',
  },
  build: { outDir: '../dist', emptyOutDir: false, rollupOptions: { input: 'artifact/preview.html' } },
});
