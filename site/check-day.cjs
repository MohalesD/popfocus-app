// The tub must match the text a person is reading, going down and up, in every shape of window.
//   node site/build.mjs && node site/check-day.cjs   (needs Playwright)
const { chromium } = require('playwright');
(async()=>{ const b=await chromium.launch(); let fails=0;
const sizes=[[360,740],[390,844],[720,1000],[820,1180],[1024,700],[1280,720],[1366,600],[1920,1080]];
await Promise.all(sizes.map(async([w,h])=>{ const p=await b.newPage({viewport:{width:w,height:h}}); const errs=[]; p.on('pageerror',e=>errs.push(''+e)); await p.goto('file://'+__dirname+'/popfocus.html'); await p.waitForTimeout(400);
 const r=await p.evaluate(async()=>{ document.documentElement.style.scrollBehavior='auto'; const f=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const day=document.getElementById('day'), t0=day.offsetTop, t1=t0+day.offsetHeight, bad=[], seq={d:[],u:[]};
  const look=async(y,dir)=>{ scrollTo(0,y); await f(); const st=document.querySelector('.standee').getBoundingClientRect(), i=Number(document.getElementById('bigtub').dataset.i); const band=innerWidth<=820;
   const s=[...document.querySelectorAll('.scene')], at=s[i].querySelector('time').textContent; if(!document.getElementById('now-time').textContent.startsWith(at)) bad.push('label '+y);
   if(seq[dir].at(-1)!==i) seq[dir].push(i);
   const top=band?Math.max(65,st.bottom):65; const box=x=>{const a=x.querySelector('h3').getBoundingClientRect(),c=x.querySelector('p').getBoundingClientRect(); return [a.top,c.bottom]};
   // Fully readable scenes: if there are any, the tub must belong to one of them; if exactly one, to that one.
   const full=s.map((x,n)=>[n,...box(x)]).filter(([,a,c])=>a>=top&&c<=innerHeight).map(x=>x[0]);
   if(st.bottom>0&&st.top<innerHeight*0.6&&full.length&&!full.includes(i)) bad.push(`${dir}@${y-t0}: tub ${i}, readable ${full}`);
   if(s.filter(x=>x.classList.contains('on')).length!==1) bad.push('on');
  };
  for(let y=t0;y<t1;y+=60) await look(y,'d'); for(let y=t1;y>t0;y-=60) await look(y,'u'); return {bad,seq}});
 const ok=!r.bad.length&&r.seq.d.join()==='0,1,2,3,4,5,6,7,8'&&r.seq.u.join()==='8,7,6,5,4,3,2,1,0'&&!errs.length; if(!ok) fails++; console.log(ok?'ok  ':'FAIL',w+'x'+h,ok?'':JSON.stringify(r).slice(0,500)+errs.join()); await p.close(); }));
await b.close(); process.exit(fails?1:0)})();
