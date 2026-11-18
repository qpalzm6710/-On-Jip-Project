// 빌드 결과(JS·CSS)를 한 장짜리 HTML 조각으로 합친다: dist/artifact/onjip-preview.html
// 글꼴은 Google Fonts에서 읽고(허용된 호스트), 나머지는 전부 안에 넣는다.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const out = 'dist/artifact';
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'vite.artifact.config.ts', '--configLoader', 'native'], { stdio: 'inherit' });
const files = readdirSync(join(out, 'assets'));
const read = ext => files.filter(f => f.endsWith(ext)).map(f => readFileSync(join(out, 'assets', f), 'utf8')).join('\n');
const js = read('.js').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const css = read('.css').replace(/<\/style/gi, '<\\/style');
const html = `<title>온집 UI 미리보기</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap">
<style>${css}</style>
<div id="root"></div>
<script type="module">${js}</script>
`;
writeFileSync(join(out, 'onjip-preview.html'), html);
console.log(`onjip-preview.html ${(html.length / 1024).toFixed(0)} KB`);
