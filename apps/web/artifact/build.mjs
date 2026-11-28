// 빌드 결과(JS·CSS)를 한 장짜리 HTML 조각으로 합친다: dist/artifact/onjip-preview.html
// 글꼴은 Google Fonts에서 읽고(허용된 호스트), 나머지는 전부 안에 넣는다.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const out = 'dist/artifact';
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'vite.artifact.config.ts', '--configLoader', 'native'], { stdio: 'inherit' });
// MOTION_FILES=1 이면 숨숨이 모션 파일을 dist/artifact/sumsum/ 에 따로 둔다(아티팩트 게시 때 함께 올린다).
if (process.env.MOTION_FILES === '1') { mkdirSync(join(out, 'sumsum'), { recursive: true }); for (const f of readdirSync('src/assets/sumsum')) copyFileSync(join('src/assets/sumsum', f), join(out, 'sumsum', f)); }
const files = readdirSync(join(out, 'assets'));
const read = ext => files.filter(f => f.endsWith(ext)).map(f => readFileSync(join(out, 'assets', f), 'utf8')).join('\n');
const js = read('.js').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const css = read('.css').replace(/<\/style/gi, '<\\/style');
const html = `<title>시온 UI 미리보기</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap">
<style>${css}</style>
<div id="root"></div>
<script type="module">${js}</script>
`;
writeFileSync(join(out, 'onjip-preview.html'), html);
// 아티팩트 밖(파일로 보내거나 웹에 올릴 때)에서도 열리도록 문서 틀(doctype·글자 인코딩·휴대폰 화면 비율)을 갖춘 완전한 HTML도 만든다.
const full = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#a9bf92">
${html.replace('<div id="root"></div>', '</head><body><div id="root"></div>')}
</body></html>
`;
writeFileSync(join(out, 'onjip-share.html'), full);
console.log(`onjip-share.html ${(full.length / 1024).toFixed(0)} KB`);
console.log(`onjip-preview.html ${(html.length / 1024).toFixed(0)} KB`);
