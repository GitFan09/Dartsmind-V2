/* Hängt sich die Erkennung nach dem Ziehen auf? Jede Szene: Aufnahme werfen, ziehen, zweite Aufnahme werfen, ziehen.
   Erwartet: genau 2 Wechsel, 3 neue Pfeile in Runde 2, am Ende keine Pfeile mehr gemerkt.   node hang.js [Anzahl Szenen] [Ordner] */
const fs=require('fs'),cp=require('child_process'),path=require('path');require('../vision.js');const V=globalThis.Vision;
const REC=process.argv[3]||path.join(__dirname,'rec'),N=+process.argv[2]||4;
const NZ=new Float32Array(1<<18).map(()=>(Math.random()+Math.random()-1)*5);
const CASES={
 'normal':c=>{c.turn();c.take();},
 'ohne sichtbare Hand gezogen':c=>{c.turn();c.F(0,30);},
 'Board beim Ziehen 2° verdreht':c=>{c.turn();c.rot=2;c.take();},
 'Board 4° verdreht':c=>{c.turn();c.rot=4;c.take();},
 'Licht danach fleckig anders':c=>{c.turn();c.grad=.3;c.take();},
 'Handy verrutscht beim Ziehen':c=>{c.turn();c.sx=9;c.sy=-7;c.take();},
 'Neustart mit steckenden Pfeilen':c=>{c.F(3,8);c.take(true);c.outs=0;c.n=0;c.turn();c.take();},
 'einzeln mit Pausen gezogen':c=>{c.turn();c.F(3,4,60);c.F(2,14);c.F(2,3,60);c.F(1,14);c.F(1,3,60);c.F(0,26);},
};
function run(id,name){const m=JSON.parse(fs.readFileSync(`${REC}/${id}.json`)),b=fs.readFileSync(`${REC}/${id}.bin`),W=m.W,H=m.H,S=W*H*3,im=[0,1,2,3].map(i=>b.subarray(i*S,i*S+S)),cam=V.Cam.from(m.cam);
 const c={outs:0,n:0,rot:0,grad:0,sx:0,sy:0,maps:{}};const d=new V.Detector(V.Cam.from(m.cam),W,H,{onDart:()=>c.n++,onTakeout:()=>c.outs++,onLost:()=>c.lost=1});
 const map=()=>{const k=[c.rot,c.sx,c.sy].join();if(c.maps[k])return c.maps[k];const M=new Int32Array(W*H),a=c.rot*Math.PI/180,C=Math.cos(a),s=Math.sin(a);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let X=x-c.sx,Y=y-c.sy;if(a){const p=cam.B(X,Y);if(Math.hypot(...p)<232){const q=cam.P(p[0]*C-p[1]*s,p[0]*s+p[1]*C);X=q[0];Y=q[1]}}M[y*W+x]=Math.min(H-1,Math.max(0,Math.round(Y)))*W+Math.min(W-1,Math.max(0,Math.round(X)))}return c.maps[k]=M};
 c.F=(k,n,blob)=>{const A=im[k],M=map();for(let q=0;q<n;q++){let z=(Math.random()*262143)|0;const u=new Uint8ClampedArray(W*H*4);for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=M[y*W+x]*3,j=(y*W+x)*4,g=1+c.grad*Math.sin(x/90)*Math.cos(y/110),e=NZ[z=(z+1)&262143];if(blob&&x>blob+q*15&&x<blob+q*15+W*.45){u[j]=90+e;u[j+1]=70+e;u[j+2]=60}else{u[j]=A[i]*g+e;u[j+1]=A[i+1]*g+e*.9;u[j+2]=A[i+2]*g-e*.8}u[j+3]=255}d.push({data:u,width:W,height:H})}};
 c.turn=()=>{c.F(0,8);c.F(1,8);c.F(2,8);c.F(3,8)};c.take=()=>{c.F(3,4,60);c.F(1,3);c.F(1,3,60);c.F(0,26)};
 CASES[name](c);const o1=c.outs,left=d.darts.length;c.n=0;c.turn();const n2=c.n;c.take();return{name,id,ok:o1===1&&!left&&n2===3&&c.outs===2&&!d.darts.length,o1,left,n2,o2:c.outs,lost:c.lost}}
if(process.argv[4]==='w'){const out=[];for(const j of process.argv.slice(5)){const[id,k]=j.split(':');out.push(run(id,Object.keys(CASES)[k]))}process.stdout.write(JSON.stringify(out))}
else{const ids=fs.readdirSync(REC).filter(f=>/^r.*json$/.test(f)).map(f=>f.slice(0,-5)).filter((_,i)=>i%5===1||N>9).slice(0,N),jobs=ids.flatMap(i=>Object.keys(CASES).map((_,k)=>i+':'+k)),L=[[],[],[],[]];jobs.forEach((j,i)=>L[(i+(i>>3))%4].push(j));
 Promise.all(L.map(l=>new Promise(r=>cp.execFile('node',[__filename,N,REC,'w',...l],{maxBuffer:1e8},(e,o,se)=>{if(e)console.log(se);r(JSON.parse(o||'[]'))})))).then(x=>{const a=x.flat();let bad=0;for(const n of Object.keys(CASES)){const r=a.filter(q=>q.name===n),k=r.filter(q=>q.ok).length;bad+=r.length-k;console.log(`${k}/${r.length}  ${n}`,r.filter(q=>!q.ok).map(q=>`[${q.id}: Wechsel ${q.o1}, gemerkt ${q.left}, Runde2 ${q.n2}, gesamt ${q.o2}${q.lost?', lost':''}]`).join(' '))}process.exitCode=bad?1:0})}
