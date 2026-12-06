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
// 글꼴을 파일 안에 직접 넣는다(외부 글꼴 주소는 아티팩트에서 막혀, 기기마다 다른 시스템 글꼴로 보이는 문제가 있었다).
const b64 = p => readFileSync(p).toString('base64');
const FD = 'node_modules/@fontsource/noto-sans-kr/files/';
const KO = 'U+AC00-D7A3,U+1100-11FF,U+3130-318F,U+A960-A97F,U+D7B0-D7FF';
const face = (fam, w, file, range, fmt = 'woff2') => `@font-face{font-family:'${fam}';font-style:normal;font-weight:${w};font-display:swap;src:url(data:font/${fmt};base64,${b64(file)}) format('${fmt}');${range ? 'unicode-range:' + range + ';' : ''}}`;
const fonts = [400, 500, 700].map(w => face('Noto Sans KR', w, FD + 'noto-sans-kr-latin-' + w + '-normal.woff2', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD') + face('Noto Sans KR', w, FD + 'noto-sans-kr-korean-' + w + '-normal.woff2', KO)).join('')
  + ' ' + face('Pretendard Variable', '45 920', 'node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2');
const html = `<title>시온 UI 미리보기</title>
<style>${fonts}</style>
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
