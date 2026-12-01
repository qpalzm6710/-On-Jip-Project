// 숨숨이 모션 문서(src/assets/sumsum/*.html)를 앱에 넣는 도우미.
// 배포 서버는 모든 응답에 보안 규칙(script-src 'self')을 붙여서, 문서 안에 직접 적힌(인라인) 스크립트는 막힌다. 그래서 운영 빌드에서는
//   ① 모션 문서의 인라인 스크립트를 따로 .js 파일로 빼서 함께 내보내고(문서는 <script src> 로 부른다),
//   ② 홈에서 모션 위에 소품을 얹는 그리기 코드(props.ts)도 .js 파일로 내보낸다('virtual:sumsum-deco').
// 개발 서버·시험·공유용 미리보기(external: false)에서는 문서를 그대로 쓴다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { transformWithEsbuild } from 'vite';

const MOTION = '?motion', DECO = 'virtual:sumsum-deco', DECO_ID = '\0virtual:sumsum-deco';
// 문서 주소의 ?mode= 대신 문서 머리의 <meta name="ss-search"> 값을 읽게 한다(srcdoc 에서는 주소가 비어 있다). 값은 앱이 withMode() 로 채운다.
const SEARCH = "(document.querySelector('meta[name=ss-search]')||{content:''}).content";
const HOOK = `;(function(){var cs=document.currentScript,SET=JSON.parse(cs.getAttribute('data-set')||'{}'),SIT=cs.getAttribute('data-sit')||'normal';function go(){var s=window.sumsum;if(!s||!s.clip){setTimeout(go,60);return}var cv=document.getElementById('c'),d0=s.clip.draw,t0=performance.now(),st={},calm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;s.clip.draw=function(ctx,t){d0(ctx,t);try{var n=(performance.now()-t0)/1000;decorate(ctx,cv.width,cv.height,SET,SIT,calm?1.1:n,calm?9:n,st)}catch(e){}}}go()})();`;
const short = text => createHash('sha1').update(text).digest('hex').slice(0, 8);

/** @param {{ external: boolean }} opts */
export function motionDocs({ external }) {
  let build = false;
  return {
    name: 'sumsum-motion-docs',
    configResolved(c) { build = c.command === 'build'; },
    resolveId(id) { return id === DECO ? DECO_ID : null; },
    async load(id) {
      const ext = external && build;
      if (id === DECO_ID) {
        if (!ext) return 'export default ""';
        const src = readFileSync(new URL('./src/onjip/closet/props.ts', import.meta.url), 'utf8');
        const js = (await transformWithEsbuild(src, 'props.ts', { loader: 'ts' })).code.replace('export function decorate', 'function decorate') + HOOK;
        const fileName = `assets/sumsum-deco-${short(js)}.js`;
        this.emitFile({ type: 'asset', fileName, source: js });
        return `export default ${JSON.stringify('/' + fileName)}`;
      }
      if (!id.endsWith(MOTION)) return null;
      const file = id.slice(0, -MOTION.length);
      let html = readFileSync(file, 'utf8');
      if (!ext) return `export default ${JSON.stringify(html)}`;
      const name = basename(file, '.html');
      let n = 0;
      html = html.replace(/<script>([\s\S]*?)<\/script>/g, (_, code) => {
        const js = code.split('location.search').join(SEARCH);
        const fileName = `assets/sumsum-${name}-${n++}-${short(js)}.js`;
        this.emitFile({ type: 'asset', fileName, source: js });
        return `<script src="/${fileName}"></script>`;
      });
      html = html.replace('<head>', '<head><meta name="ss-search" content="">');
      return `export default ${JSON.stringify(html)}`;
    },
  };
}
