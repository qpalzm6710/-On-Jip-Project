import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { initTheme } from './onjip/theme';
// Noto Sans KR 400·500·700만 번들에 포함한다(외부 글꼴 CDN 없음).
import '@fontsource/noto-sans-kr/400.css';
import '@fontsource/noto-sans-kr/500.css';
import '@fontsource/noto-sans-kr/700.css';
import './styles/tokens.css';
import './styles/layout.css';
import './styles/typography.css';
import './styles/app.css';
import './styles/onjip.css';
import './styles/dash.css';
import './styles/warm.css';
import './styles/modesetup.css';
import './styles/mono.css';
initTheme();
createRoot(document.getElementById('root')!).render(<BrowserRouter><App/></BrowserRouter>);
