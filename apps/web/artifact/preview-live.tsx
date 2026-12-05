// 배포 서버에서 여는 시연 화면(/preview.html). 실제 날씨 대신 개발용 모의 자료(src/mock.ts)로 앱 전체를 돌린다.
// 공유용 단일 파일 미리보기(artifact/main.tsx)와 같은 화면이지만, 배포 서버의 보안 규칙(script-src 'self', font-src 'self')에 맞게
// 글꼴과 스크립트를 따로 파일로 내보낸다(vite.preview-live.config.ts). 기본 주소(/)의 실제 서비스에는 영향이 없다.
import '@fontsource/noto-sans-kr/400.css';
import '@fontsource/noto-sans-kr/500.css';
import '@fontsource/noto-sans-kr/700.css';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './main';
