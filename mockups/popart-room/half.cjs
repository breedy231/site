// Any cover -> flat pop-art inks plus a black halftone screen
const sh=require("sharp"),fs=require("fs");
const INK=[[255,255,255],[255,217,26],[225,38,28],[31,79,168],[250,190,165],[120,190,235],[17,17,17]];
async function half(src,w,h,cell,out,ex,ga=.5,br=1.45){let p=sh(src);if(ex)p=p.extract(ex);const buf=await p.resize(w,h,{fit:"cover"}).toBuffer();
const c=await sh(buf).modulate({saturation:1.7,brightness:br}).normalise().gamma(1.7).median(7).removeAlpha().raw().toBuffer();const g=await sh(buf).greyscale().normalise().blur(cell/4).extractChannel(0).raw().toBuffer();
const near=(r,gg,b)=>{let q=0,m=1e9;INK.forEach((k,i)=>{const d=.3*(r-k[0])**2+.5*(gg-k[1])**2+.2*(b-k[2])**2;if(d<m){m=d;q=i}});return INK[q]};
const s=2,o=Buffer.alloc(w*h*s*s*3),C=cell*s,a=Math.SQRT1_2;
for(let y=0;y<h*s;y++)for(let x=0;x<w*s;x++){const u=(x+y)*a,v=(y-x)*a,cu=(Math.floor(u/C)+.5)*C,cv=(Math.floor(v/C)+.5)*C;const px=Math.max(0,Math.min(w-1,((cu-cv)*a/s)|0)),py=Math.max(0,Math.min(h-1,((cu+cv)*a/s)|0));
const L=Math.pow(g[py*w+px]/255,ga),ink=Math.max(0,.72-L)/.72,r=C*.66*Math.sqrt(ink)*(ink<.12?0:1);const i=(((y/s)|0)*w+((x/s)|0))*3;let k=near(c[i],c[i+1],c[i+2]);if((u-cu)**2+(v-cv)**2<r*r)k=INK[6];const j=(y*w*s+x)*3;o[j]=k[0];o[j+1]=k[1];o[j+2]=k[2]}
const pg=await sh(o,{raw:{width:w*s,height:h*s,channels:3}}).resize(w,h).png({palette:true,colours:16,dither:0}).toBuffer();await sh(pg).webp({lossless:true,effort:6}).toFile(out);return out+":"+fs.statSync(out).size}
(async()=>{const m=await sh("img/tvbig.jpg").metadata();console.log(m.width,m.height);const r=await Promise.all([half("img/tvbig.jpg",640,468,7,"room/i/tv-d.webp",{left:0,top:Math.round(m.height*.2),width:m.width,height:Math.round(m.width*468/640)}),half("img/tvbig.jpg",220,330,5,"room/i/tvp-d.webp"),...["book0","book1","book2","book3","mov0","mov1","mov2"].map(n=>half(`img/${n}.jpg`,220,330,5,`room/i/${n}-d.webp`,null,.78,1.2)),...["alb0","alb1","alb2"].map(n=>half(`img/${n}.jpg`,300,300,6,`room/i/${n}-d.webp`))]);console.log(r.join("\n"));
fs.copyFileSync("site/i/tv.webp","room/i/tvp.webp");for(const n of ["tv","book0","book1","book2","book3","mov0","mov1","mov2","alb0","alb1","alb2"])fs.copyFileSync(`site/i/${n}.webp`,`room/i/${n}.webp`);
const L=["tv-d","book0-d","book1-d","mov0-d","alb0-d","alb2-d"];await sh({create:{width:1800,height:400,channels:3,background:"#888"}}).composite(await Promise.all(L.map(async(n,i)=>({input:await sh(`room/i/${n}.webp`).resize(290,390,{fit:"inside"}).toBuffer(),left:i*300,top:4})))).png().toFile("half.png")})()
