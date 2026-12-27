const fs=require("fs");const h=require("./data/history.json"),g=require("./data/goodreads.json"),l=require("./data/listening.json");
const esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;").replace(/'/g,"’");
const N="ZERO ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE TEN ELEVEN TWELVE".split(" ");
const ep=h.tv[0],book=g.currentlyReading,tr=l.recentTracks[0];const en=N[ep.episode.number]||ep.episode.number;
const cap={tv:[`IT WAS EPISODE ${en}...`,`“${esc(ep.episode.title).toUpperCase()}.”`],rec:["STILL HUMMING",`${esc(tr.artist).toUpperCase()}!`],read:`I meant to sleep... but then came ${esc(book.title)}.`};
const K="var(--k)";
// ---------- drawing helpers
const R=(x,y,w,hh,f,s=6,x2="")=>`<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${f}" stroke="${K}" stroke-width="${s}" ${x2}/>`;
const P=(d,f,s=6,x2="")=>`<path d="${d}" fill="${f}" stroke="${K}" stroke-width="${s}" stroke-linejoin="round" stroke-linecap="round" ${x2}/>`;
const T=(x,y,z,s,x2="")=>`<text x="${x}" y="${y}" font-size="${z}" ${x2}>${s}</text>`;
const at=(x,y,k,s)=>`<g transform="translate(${x} ${y}) scale(${k})">${s}</g>`;
const hot=(id,label,s,href)=>`<a class="hot" id="ID-${id}" data-p="${id}" href="${href}" aria-label="${label}"><g class="wig">${s}</g></a>`;
// rows of dots that shrink as they go down: the printed-sky fade
const fade=(w,hh,n,c,up)=>{let o="";const st=hh/n;for(let i=0;i<n;i++){const t=up?i/(n-1):1-i/(n-1),r=(st*.16+st*.5*t).toFixed(1);let d="";for(let x=(i%2?st/2:0);x<=w+st;x+=st)d+=`M${x.toFixed(1)} ${(i*st+st/2).toFixed(1)}h.01`;o+=`<path d="${d}" stroke="${c}" stroke-width="${(r*2).toFixed(1)}" stroke-linecap="round"/>`}return o};
const tag=(x,y,s)=>{const w=s.length*9.4+16;return `<g class="tag"><rect x="${x}" y="${y}" width="${w}" height="24" fill="${K}"/>${T(x+w/2,y+17.5,15,s,'fill="#fff" text-anchor="middle"')}</g>`};
let uid=0;
// ---------- objects
const tv=()=>{const c="c"+(++uid),s="M52 34Q220 20 388 34Q402 160 388 288Q220 302 52 288Q38 160 52 34Z";return `
 ${P("M190 -8L128 -74M236 -8L322 -92","none",7)}<circle cx="128" cy="-76" r="9" fill="var(--y)" stroke="${K}" stroke-width="5"/><circle cx="322" cy="-94" r="9" fill="var(--y)" stroke="${K}" stroke-width="5"/>
 ${P("M168 0Q213 -34 258 0Z",K,4)}
 ${P("M70 330L52 362M452 330L470 362","none",12)}
 <rect x="0" y="0" width="520" height="326" rx="26" fill="var(--r)" stroke="${K}" stroke-width="9"/>
 <path d="M12 300Q14 318 34 318H488Q510 316 512 292V60" fill="none" stroke="${K}" stroke-width="13" stroke-linecap="round"/>
 <clipPath id="${c}"><path d="${s}"/></clipPath><g clip-path="url(#${c})"><image href="i/tv-d.webp" x="36" y="18" width="370" height="288" preserveAspectRatio="xMidYMid slice"/>
 <path d="M300 10L352 10L232 310L180 310ZM370 10L384 10L264 310L250 310Z" fill="#fff" opacity=".28"/></g>
 <path d="${s}" fill="none" stroke="${K}" stroke-width="12"/>
 <circle cx="454" cy="72" r="27" fill="#fff" stroke="${K}" stroke-width="7"/>${P("M454 72L468 54","none",7)}
 <circle cx="454" cy="142" r="19" fill="var(--y)" stroke="${K}" stroke-width="7"/>${P("M454 142L454 130","none",6)}
 ${P("M428 192H482M428 210H482M428 228H482M428 246H482M428 264H482","none",6)}`};
const console_=()=>{let sq="";for(const x of [30,330])for(let i=0;i<9;i++)sq+=`<rect x="${x+i*27}" y="34" width="16" height="16" fill="${["var(--r)","#fff","var(--b)"][i%3]}" stroke="${K}" stroke-width="4"/>`;
 return `${R(18,110,54,66,K,4)}${R(528,110,54,66,K,4)}${R(0,14,600,104,"#fff",8)}<path d="M8 66H296M8 74H296M304 66H592M304 74H592" stroke="${K}" stroke-width="3.5"/><path d="M8 90Q90 82 180 92T294 88M8 104Q100 96 190 106T294 102M308 90Q400 82 480 92T592 88M308 104Q400 96 490 106T592 102" fill="none" stroke="${K}" stroke-width="3"/>${sq}${P("M300 14V118","none",8)}${R(-26,0,652,16,"var(--b)",7)}<rect x="-26" y="112" width="652" height="13" fill="${K}"/>`};
const shelf=(w,rh,rows)=>{const H=rows.length*rh;const C=["var(--r)","var(--y)","#fff","var(--b)","url(#dr)","#fff","var(--y)","url(#db)"];let q=7,rnd=()=>(q=(q*73+41)%997)/997,o=R(0,0,w,H+14,K,10);
 rows.forEach((cv,i)=>{const y0=i*rh+12,ih=rh-22;o+=`<rect x="12" y="${y0}" width="${w-24}" height="${ih}" fill="var(--in)"/>`;const cw=ih*.9*2/3;let x=16,cx=[],slot=(w-32)/(cv.length||1);const base=y0+ih;
  const covers=cv.map((n,j)=>{const X=16+slot*j+(i%2?slot-cw-10:slot*.18);cx.push([X-6,X+cw+6]);return `<image href="i/${n}-d.webp" x="${X}" y="${base-ih*.9}" width="${cw}" height="${ih*.9}"/><rect x="${X}" y="${base-ih*.9}" width="${cw}" height="${ih*.9}" fill="none" stroke="${K}" stroke-width="5"/>`}).join("");
  while(x<w-24){const bw=11+rnd()*15|0,bh=ih*(.62+rnd()*.3),b=cx.find(c=>x+bw>c[0]&&x<c[1]);if(b){x=b[1];continue}if(x+bw>w-14)break;if(rnd()<.07){x+=16;continue}const f=C[rnd()*C.length|0];o+=`<rect x="${x}" y="${base-bh}" width="${bw}" height="${bh}" fill="${f}" stroke="${K}" stroke-width="3.5"/>`;if(rnd()<.6)o+=`<path d="M${x} ${base-bh*.8}h${bw}M${x} ${base-bh*.7}h${bw}" stroke="${K}" stroke-width="3"/>`;x+=bw}
  o+=covers+`<rect x="4" y="${base}" width="${w-8}" height="11" fill="var(--b)" stroke="${K}" stroke-width="4"/>`});
 return o+`<rect x="0" y="0" width="${w}" height="12" fill="var(--b)" stroke="${K}" stroke-width="5"/><path d="M5 0V${H+14}M${w-5} 0V${H+14}" stroke="var(--b)" stroke-width="9"/><path d="M-1 0V${H+16}M11 12V${H}M${w+1} 0V${H+16}M${w-11} 12V${H}" stroke="${K}" stroke-width="4.5"/>`};
const record=()=>{const pl=`<g transform="translate(150 55) scale(1 .44)"><circle r="112" fill="#fff" stroke="${K}" stroke-width="7"/><circle r="103" fill="${K}"/><circle r="88" fill="none" stroke="#fff" stroke-width="2"/><circle r="72" fill="none" stroke="#fff" stroke-width="2"/><circle r="56" fill="none" stroke="#fff" stroke-width="2"/><path d="M0 0L-96 -34A102 102 0 0 1 -72 -72ZM0 0L96 34A102 102 0 0 1 72 72Z" fill="#fff"/><g class="spin"><circle r="40" fill="var(--r)" stroke="${K}" stroke-width="6"/><path d="M0 -37A37 37 0 0 1 0 37Z" fill="var(--y)"/></g><circle r="6" fill="${K}"/></g>`;
 return `<g transform="rotate(5 250 -80)"><rect x="176" y="-152" width="160" height="160" fill="#fff" stroke="${K}" stroke-width="7"/><image href="i/alb0-d.webp" x="180" y="-148" width="152" height="152"/><path d="M336 -148V8" stroke="${K}" stroke-width="11"/></g>
 ${P("M36 0H304L340 110H0Z","var(--y)",8)}${pl}
 <circle cx="290" cy="28" r="15" fill="#fff" stroke="${K}" stroke-width="6"/>${P("M290 28L282 74L226 78","none",9)}${P("M232 70L212 76L216 88L236 84Z","#fff",5)}
 ${R(0,110,340,34,"var(--r)",8)}<path d="M20 122H190M20 132H190" stroke="${K}" stroke-width="4"/><circle cx="286" cy="127" r="8" fill="#fff" stroke="${K}" stroke-width="4"/><circle cx="312" cy="127" r="8" fill="#fff" stroke="${K}" stroke-width="4"/>
 ${R(8,144,324,142,"var(--b)",8)}<path d="M20 156H320V272H20Z" fill="url(#st)" stroke="${K}" stroke-width="5"/><path d="M36 286V306M304 286V306" stroke="${K}" stroke-width="16"/>`};
const cone=(H)=>`<g class="cone"><path d="M-24 104L-120 ${H+10}H280L184 104Z" fill="url(#dy)"/><path d="M44 0L-30 -190H190L116 0Z" fill="url(#dy)"/></g>`;
const lamp=(H)=>{let p="",q="";for(let i=1;i<6;i++)p+=`M${44+i*12} 0L${-24+i*34.7} 76`;for(let i=0;i<8;i++)q+=`<rect x="${-18+i*25.4}" y="82" width="18" height="16" fill="${i%2?"var(--b)":"var(--r)"}" stroke="${K}" stroke-width="4"/>`;
 return `<rect x="-26" y="0" width="212" height="${H}" fill="transparent"/>${R(66,100,9,H-126,"#fff",5)}${R(85,100,9,H-126,"#fff",5)}${[.35,.6,.85].map(t=>R(60,100+(H-126)*t,40,13,"var(--r)",5)).join("")}
 ${R(44,H-34,72,18,"var(--r)",6)}${R(20,H-18,120,18,"#fff",7)}${P("M142 104V160","none",4)}${R(133,160,18,18,"var(--r)",5)}
 <path d="M44 0H116L184 78H-24Z" fill="var(--shade)" stroke="${K}" stroke-width="8" stroke-linejoin="round"/><path d="${p}M22 24H138M-1 52H161" stroke="${K}" stroke-width="4.5" fill="none"/>
 <path d="M68 24H92V52H68ZM10 52L22 38 34 52ZM126 52L138 38 150 52Z" fill="var(--r)" stroke="${K}" stroke-width="4"/>
 <rect x="-28" y="76" width="216" height="28" fill="var(--y)" stroke="${K}" stroke-width="7"/>${q}${R(36,-10,88,12,"var(--b)",6)}`};
const E="var(--be)",BD="var(--bd)",KD="var(--kd)";
const chicago=()=>{const b=(x,y,w,f=BD,l="")=>`<rect x="${x}" y="${y}" width="${w}" height="${200-y}" fill="${f}" stroke="${E}" stroke-width="2.6"/>${l}`;
 const v=(x,y,w,n)=>{let d="";for(let i=1;i<n;i++)d+=`M${x+w*i/n} ${y+4}V200`;return `<path d="${d}" stroke="${E}" stroke-width="1.6"/>`},hz=(x,y,w,st)=>{let d="";for(let i=y+st;i<200;i+=st)d+=`M${x} ${i}h${w}`;return `<path d="${d}" stroke="${E}" stroke-width="1.6"/>`};
 const cob=x=>{let d=`M${x} 200V122`,n=9;for(let i=0;i<n;i++)d+="";let bumps="";for(let y=122;y<196;y+=9)bumps+=`<path d="M${x-2} ${y}q-4 4 0 8M${x+26} ${y}q4 4 0 8M${x-2} ${y+8}H${x+26}" fill="none" stroke="${E}" stroke-width="2"/>`;return `<rect x="${x-2}" y="120" width="28" height="80" fill="${BD}" stroke="${E}" stroke-width="2.4"/><rect x="${x+7}" y="112" width="10" height="9" fill="${BD}" stroke="${E}" stroke-width="2"/>${bumps}`};
 let lit="";for(const [x,y] of [[12,150],[24,170],[44,140],[52,165],[70,150],[106,120],[118,90],[128,105],[120,140],[138,110],[112,165],[134,170],[166,150],[182,130],[172,175],[210,160],[242,150],[276,90],[284,120],[276,150],[316,120],[322,170],[360,150],[372,170],[388,140]])lit+=`<rect x="${x}" y="${y}" width="5" height="8" fill="var(--y)"/>`;
 return `${b(-10,138,30)}${b(20,122,22,BD,hz(20,122,22,10))}${b(42,132,28)}${b(66,140,24,BD,v(66,140,24,4))}
 ${b(150,128,16)}${b(192,142,16)}${b(262,150,12)}${b(344,146,20,BD,hz(344,146,20,9))}${b(362,128,20)}${b(380,142,34)}
 <path d="M160 200V104L178 70L196 104V200Z" fill="${BD}" stroke="${E}" stroke-width="2.6"/><path d="M178 70V200M160 104L178 116L196 104M160 120L178 132L196 120M160 136L178 148L196 136" fill="none" stroke="${E}" stroke-width="2"/>
 ${b(270,62,24,BD,v(270,62,24,6))}
 <path d="M114 46V14M130 46V8" stroke="${E}" stroke-width="4"/><path d="M92 200V108H101V78H109V44H135V68H143V96H151V200Z" fill="${KD}" stroke="${E}" stroke-width="2.6"/><path d="M109 58H135M101 90H143M92 118H151M117.5 46V200M126.5 46V200" stroke="var(--kl)" stroke-width="1.4"/>
 <path d="M315 62V26M329 62V20" stroke="${E}" stroke-width="4"/><path d="M300 200L309 60H335L344 200Z" fill="${KD}" stroke="${E}" stroke-width="2.6"/><path d="M309 62L340 106M335 62L305 106M306 108L343 156M339 108L302 156M303 158L344 200M342 158L301 200M306 107H339M302 157H342" stroke="var(--kl)" stroke-width="2.2"/>
 ${cob(210)}${cob(240)}<g class="nt">${lit}</g>`};
const ltrain=()=>{const car=x=>`<g transform="translate(${x} 0)"><rect x="0" y="0" width="112" height="30" rx="3" fill="#fff" stroke="${K}" stroke-width="3.4"/><path d="M2 23H110" stroke="var(--r)" stroke-width="5"/>${[8,24,48,64,90].map(q=>`<rect x="${q}" y="6" width="11" height="11" fill="var(--tw)" stroke="${K}" stroke-width="2"/>`).join("")}<path d="M41 4V28M82 4V28" stroke="${K}" stroke-width="2.4"/><path d="M14 31h16M82 31h16" stroke="${K}" stroke-width="6"/></g>`;return `<g class="train">${car(0)}${car(117)}${car(234)}</g>`};
const track=()=>{let d="";for(let x=-20;x<440;x+=70)d+=`M${x} 184V240M${x} 200L${x+16} 186M${x} 200L${x-16} 186`;return `<path d="${d}" stroke="${K}" stroke-width="6" fill="none"/><rect x="-60" y="176" width="540" height="9" fill="var(--r)" stroke="${K}" stroke-width="3.4"/>`};
// Prairie-style leaded glass: clear in the middle, pattern at the edges
const glass=(w,hh,sd,tp)=>{const c=["var(--r)","var(--y)","var(--b)"];let o=`<rect x="0" y="0" width="${w}" height="${tp}" fill="var(--gl)"/><rect x="0" y="${tp}" width="${sd}" height="${hh-tp}" fill="var(--gl)"/><rect x="${w-sd}" y="${tp}" width="${sd}" height="${hh-tp}" fill="var(--gl)"/>`,d=`M0 ${tp}H${w}M0 ${tp*.45}H${w}`;
 const n=Math.round((w-2*sd)/26),st=(w-2*sd)/n;for(let i=0;i<=n;i++)d+=`M${sd+i*st} 0V${i%2?tp*.45:tp}`;for(let i=0;i<n;i++)if(i%2)o+=`<rect x="${sd+i*st+st*.18}" y="${tp*.52}" width="${st*.64}" height="${tp*.4}" fill="${c[(i>>1)%3]}" stroke="${K}" stroke-width="3"/>`;
 for(const m of [0,1]){const X=v=>m?w-v:v,q=sd/3;d+=`M${X(sd)} 0V${hh}M${X(q)} 0V${hh}M${X(2*q)} 0V${hh}`;const sq=(a,y,k)=>{o+=`<rect x="${Math.min(X(a),X(a+q))+2}" y="${y}" width="${q-4}" height="${q-4}" fill="${k}" stroke="${K}" stroke-width="3"/>`};
  sq(q,tp+8,c[0]);sq(0,tp+8+q,c[1]);sq(2*q,tp+8+q,c[1]);sq(q,tp+8+2*q,c[2]);
  const y=hh-sd*1.15;o+=`<path d="M${X(0)} ${hh}L${X(sd/2)} ${y}L${X(sd)} ${hh}Z" fill="${c[0]}" stroke="${K}" stroke-width="3"/><path d="M${X(0)} ${hh-14}L${X(sd/2)} ${y-14}L${X(sd)} ${hh-14}" fill="none" stroke="${K}" stroke-width="3"/><path d="M${X(sd*.22)} ${hh}L${X(sd/2)} ${y+sd*.62}L${X(sd*.78)} ${hh}Z" fill="${c[1]}" stroke="${K}" stroke-width="3"/>`}
 return o+`<path d="${d}" stroke="${K}" stroke-width="3.4" fill="none"/>`};
const win=(w,hh,sd,tp,k,dx)=>{const c="c"+(++uid);return `<clipPath id="${c}"><rect width="${w}" height="${hh}"/></clipPath><g clip-path="url(#${c})"><rect width="${w}" height="${hh}" fill="var(--sky)"/>${fade(w,hh,Math.round(hh/15),"var(--skd)")}
 <circle class="dy" cx="${sd+34}" cy="${tp+32}" r="21" fill="var(--y)" stroke="${K}" stroke-width="4.5"/><path class="nt" d="M${sd+34} ${tp+14}a18 18 0 1 0 19 25a15 15 0 0 1 -19 -25Z" fill="var(--y)" stroke="${K}" stroke-width="4"/>
 <g transform="translate(${dx} ${hh-212*k}) scale(${k})">${chicago()}<g transform="translate(0 142)">${ltrain()}</g>${track()}</g>${glass(w,hh,sd,tp)}</g>
 <rect width="${w}" height="${hh}" fill="none" stroke="${K}" stroke-width="20"/><rect width="${w}" height="${hh}" fill="none" stroke="#fff" stroke-width="9"/>${R(-20,hh+8,w+40,15,"#fff",6)}`};
const star=(x,y,q)=>{let d="";for(let i=0;i<12;i++){const a=i*Math.PI/6-Math.PI/2,z=i%2?q*.5:q;d+=(i?"L":"M")+(x+Math.cos(a)*z).toFixed(1)+" "+(y+Math.sin(a)*z).toFixed(1)}return `<path d="${d}Z" fill="var(--r)"/>`};
const flag=(w)=>{const q=w*.62;return `<rect width="${w}" height="${q}" fill="#fff" stroke="${K}" stroke-width="6"/><rect x="3" y="${q*.17}" width="${w-6}" height="${q*.16}" fill="#6fb7ea"/><rect x="3" y="${q*.67}" width="${w-6}" height="${q*.16}" fill="#6fb7ea"/>${[.17,.39,.61,.83].map(t=>star(w*t,q*.5,q*.145)).join("")}<path d="M${w} 2V${q}H2" fill="none" stroke="${K}" stroke-width="10"/><circle cx="7" cy="7" r="3.5" fill="${K}"/><circle cx="${w-7}" cy="7" r="3.5" fill="${K}"/>`};
// ---- things on the coffee table (each drawn about 100 wide)
const hit=(w,hh)=>`<rect x="-4" y="-4" width="${w+8}" height="${hh+8}" fill="transparent"/>`;
const pad=()=>`${hit(150,86)}<path d="M34 8Q75 0 116 8Q138 12 146 58Q150 84 132 84Q118 84 104 60H46Q32 84 18 84Q0 84 4 58Q12 12 34 8Z" fill="#fff" stroke="${K}" stroke-width="7" stroke-linejoin="round"/><path d="M12 72Q20 84 30 72M120 72Q130 84 138 72" stroke="${K}" stroke-width="7" fill="none"/><path d="M38 20H48V29H57V39H48V48H38V39H29V29H38Z" fill="${K}"/><circle cx="108" cy="22" r="6.5" fill="var(--y)" stroke="${K}" stroke-width="3.5"/><circle cx="108" cy="46" r="6.5" fill="var(--b)" stroke="${K}" stroke-width="3.5"/><circle cx="96" cy="34" r="6.5" fill="var(--r)" stroke="${K}" stroke-width="3.5"/><circle cx="120" cy="34" r="6.5" fill="var(--r)" stroke="${K}" stroke-width="3.5"/><path d="M68 24H82M68 32H82" stroke="${K}" stroke-width="4"/>`;
const elden=()=>`<rect width="76" height="96" fill="${K}" stroke="${K}" stroke-width="6"/><path d="M38 88V46M38 60Q20 52 18 34M38 60Q56 52 58 34M38 50Q28 40 30 22M38 50Q48 40 46 22M26 88Q38 78 50 88" fill="none" stroke="var(--y)" stroke-width="5" stroke-linecap="round"/><circle cx="38" cy="30" r="21" fill="url(#dy)"/>`;
const prime=()=>`<rect width="76" height="96" fill="var(--r)" stroke="${K}" stroke-width="6"/><path d="M8 76Q4 20 38 14Q72 20 68 76Q56 88 38 88Q20 88 8 76Z" fill="var(--y)" stroke="${K}" stroke-width="5"/><path d="M12 42Q38 28 64 42L58 58Q46 54 44 74H32Q30 54 18 58Z" fill="#49c46b" stroke="${K}" stroke-width="5" stroke-linejoin="round"/><path d="M22 45Q30 40 38 40" stroke="#fff" stroke-width="4" fill="none"/>`;
const games=()=>`${hit(270,104)}<g transform="rotate(-7 40 50)">${elden()}</g><g transform="translate(64 6) rotate(8 38 48)">${prime()}</g><g transform="translate(150 26) scale(.86)">${pad()}</g>`;
const suit={d:`<path d="M0 -13L10 0L0 13L-10 0Z" fill="var(--r)"/>`,s:`<path d="M0 -13C6 -4 13 0 10 7Q6 11 1.5 6L4 13H-4L-1.5 6Q-6 11 -10 7C-13 0 -6 -4 0 -13Z" fill="#111"/>`};
const card=(a,x,q,n,c)=>`<g transform="translate(${x} 4) rotate(${a} 26 90)"><rect width="52" height="76" rx="5" fill="#fff" stroke="${K}" stroke-width="5"/>${T(6,20,18,n,`fill="${c}"`)}<g transform="translate(27 44) scale(1.25)">${suit[q]}</g></g>`;
const cards=()=>`${hit(112,92)}${card(-20,14,"s","K","#111")}${card(0,30,"d","7","#e1261c")}${card(20,46,"s","A","#111")}`;
const phone=()=>`${hit(58,92)}<rect width="54" height="90" rx="9" fill="${K}"/><rect x="5" y="9" width="44" height="70" fill="var(--y)"/>${T(27,38,11.5,"HEADS",'text-anchor="middle" fill="#111"')}${T(27,56,17,"UP!",'text-anchor="middle" fill="#c41a11"')}`;
const kindle=()=>`${hit(72,92)}<rect width="70" height="92" rx="6" fill="${K}"/><rect x="7" y="8" width="56" height="68" fill="#dbded8"/><path d="M13 18H56M13 27H56M13 36H48M13 45H56M13 54H52M13 63H36" stroke="${K}" stroke-width="3.5"/><circle cx="35" cy="84" r="3" fill="#dbded8"/>`;
const table=(w,dp,sk)=>`<path d="M${sk} 0H${w-sk}L${w} ${dp}H0Z" fill="#fff" stroke="${K}" stroke-width="8" stroke-linejoin="round"/><path d="M${sk*.62+16} ${dp*.3}H${w-sk*.62-16}M${sk*.3+12} ${dp*.66}H${w-sk*.3-12}" stroke="${K}" stroke-width="2" stroke-dasharray="70 26 130 40"/>${R(0,dp,w,20,"var(--b)",7)}${[0,1].map(m=>{const X=m?w-88:18;let o=R(X,dp+20,70,46,"#fff",6);for(let i=1;i<5;i++)o+=`<path d="M${X+i*14} ${dp+20}V${dp+66}" stroke="${K}" stroke-width="5"/>`;return o}).join("")}${R(88,dp+42,w-176,11,"var(--r)",5)}`;
const rugP=(xa,xb,ya,xc,xd,yb)=>{const q=(t,u)=>{const y=ya+(yb-ya)*u,l=xa+(xc-xa)*u,z=xb+(xd-xb)*u;return [l+(z-l)*t,y]};const poly=(a,b,c,d2,f,s=5)=>`<path d="M${q(a,c)}L${q(b,c)}L${q(b,d2)}L${q(a,d2)}Z" fill="${f}" stroke="${K}" stroke-width="${s}"/>`;let o=poly(0,1,0,1,"var(--r)",7)+poly(.035,.965,.09,.91,"#fff")+poly(.12,.88,.09,.91,"var(--rg)");
 for(const u of [.14,.34,.54,.74])for(const m of [0,1]){const a=m?.905:.055;o+=poly(a,a+.04,u,u+.13,["var(--r)","var(--b)","var(--y)","var(--b)"][Math.round(u*5)%4],3.5)}
 for(let i=0;i<9;i++)o+=poly(.15+i*.08,.18+i*.08,.8,.89,i%2?"var(--y)":"var(--r)",3.5)+poly(.15+i*.08,.18+i*.08,.11,.2,i%2?"var(--r)":"var(--y)",3.5);return o};
const caption=(x,y,w,z,lines)=>`<g class="say"><rect x="${x}" y="${y}" width="${w}" height="${lines.length*z*1.22+z*.75}" fill="var(--y)" stroke="${K}" stroke-width="${z/7}"/>${lines.map((s,i)=>T(x+w/2,y+z*1.22*(i+1),z,s,`text-anchor="middle" fill="#111"`)).join("")}</g>`;
const bubble=(x,y,w,hh,tail,z,lines)=>`<g class="say"><path d="M${x+w*.5} ${y}C${x+w*.95} ${y} ${x+w} ${y+hh*.25} ${x+w} ${y+hh*.5}S${x+w*.9} ${y+hh} ${x+w*.72} ${y+hh*.97}L${tail[0]} ${tail[1]}L${x+w*.52} ${y+hh}C${x+w*.1} ${y+hh} ${x} ${y+hh*.8} ${x} ${y+hh*.5}S${x+w*.05} ${y} ${x+w*.5} ${y}Z" fill="#fff" stroke="${K}" stroke-width="${z/6}" stroke-linejoin="round"/>${lines.map((s,i)=>T(x+w/2,y+hh/2+z*.38+(i-(lines.length-1)/2)*z*1.12,z,s,'text-anchor="middle" fill="#111"')).join("")}</g>`;
const burst=(x,y,r)=>{let d="";for(let i=0;i<22;i++){const a=i/22*Math.PI*2,q=i%2?r*.68:r*(1+.16*(i%4?1:-1));d+=(i?"L":"M")+(x+Math.cos(a)*q*1.25).toFixed(1)+" "+(y+Math.sin(a)*q*.85).toFixed(1)}return `<g class="click"><path d="${d}Z" fill="var(--r)" stroke="${K}" stroke-width="${r/12}" stroke-linejoin="round"/>${T(x,y+r*.17,r*.5,"CLICK!",'text-anchor="middle" fill="#fff"')}</g>`};
const S="https://brendantreed.com";
const A={shelf:"What I’m reading. Open the bookshelf",tv:"What I’m watching. Open the TV",rec:"What I’m listening to. Open the record player"};
const lampBtn=(s,t)=>`<g class="hot lamp" role="button" tabindex="0" aria-label="Lamp: switch between day and night"><g class="wig">${s}</g>${t}</g>`;
const room=(fl,x0,x1,y1,boards,sk)=>`<rect x="${x0}" y="-600" width="${x1-x0}" height="${600+fl}" fill="var(--w)"/><rect x="${x0}" y="-600" width="${x1-x0}" height="${600+fl}" fill="url(#dw)"/>
 <rect x="${x0}" y="${fl}" width="${x1-x0}" height="${y1-fl}" fill="var(--f)"/><path d="${boards}" stroke="${K}" stroke-width="4" fill="none"/><rect x="${x0}" y="${fl-sk}" width="${x1-x0}" height="${sk}" fill="#fff" stroke="${K}" stroke-width="6"/>`;
let bw="",bt="";for(let i=-14;i<=30;i++)bw+=`M${i*110} 640L${800+(i*110-800)*2.1} 1400`;bw+="M-2000 704H3600M-2000 800H3600";for(let i=-14;i<=20;i++)bt+=`M${i*52} 820L${195+(i*52-195)*2.6} 2000`;bt+="M-900 880H1300M-900 980H1300M-900 1110H1300M-900 1270H1300M-900 1450H1300";
const rug=(cx,cy,rx,ry)=>`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" stroke="${K}" stroke-width="7"/><ellipse cx="${cx}" cy="${cy}" rx="${rx*.88}" ry="${ry*.82}" fill="var(--r)" stroke="${K}" stroke-width="5"/><ellipse cx="${cx}" cy="${cy}" rx="${rx*.7}" ry="${ry*.62}" fill="url(#st)" stroke="${K}" stroke-width="5"/>`;
const TB=(id,x,y,k,s,t)=>hot(id,A[id],at(x,y,k,s),L[id])+(t||"");
const L={games:S+"/games",cards:S+"/cards",phone:S+"/headsup",kindle:S+"/pages-per-day"};
Object.assign(A,{games:"What I’m playing. Open the games",cards:"Card games. Open the deck",phone:"Heads Up. Pick up the phone",kindle:"Pages per day. Pick up the Kindle"});
const wide=`<svg class="sc wide" viewBox="0 0 1600 900" role="group" aria-label="My living room in Chicago">${room(640,-2000,3600,1600,bw,26)}${at(402,250,1,cone(470))}
 ${rugP(430,1270,706,290,1410,890)}
 ${at(1164,38,1,win(404,224,58,40,.86,30))}${at(404,46,1,flag(152))}
 ${hot("shelf",A.shelf,at(62,92,1,shelf(310,148,[["book0"],["book1"],["book2"],["book3"]])),S+"/now")}
 ${at(560,520,1,console_())}
 ${hot("tv",A.tv,at(600,186,1,tv()),S+"/now")}
 ${lampBtn(at(402,250,1,lamp(470)),burst(484,215,66))}
 ${hot("rec",A.rec,at(1216,446,.94,record()),S+"/now")}
 ${at(490,742,1,table(720,92,54))}
 ${TB("games",572,722,.9,games())}${TB("cards",846,734,.95,cards())}${TB("phone",982,742,.86,phone())}${TB("kindle",1062,740,.88,kindle())}
 ${caption(620,30,440,27,cap.tv)}${bubble(1130,302,222,104,[1296,474],25,cap.rec)}${tag(150,80,"READING")}${tag(990,500,"WATCHING")}${tag(1310,700,"LISTENING")}</svg>`;
const tall=`<svg class="sc tall" viewBox="0 0 390 1462" role="group" aria-label="My living room in Chicago">${room(820,-900,1300,2000,bt,14)}${at(288,440,.5,cone(760))}
 ${rugP(40,350,850,-60,450,1176)}
 ${at(24,24,1,win(342,190,42,30,.78,14))}
 ${hot("shelf",A.shelf,at(18,266,1,shelf(238,112,[["book0","book1"],["book2","book3"]])),S+"/now")}
 ${at(276,274,1,flag(98))}
 ${at(20,752,.44,console_())}
 ${hot("tv",A.tv,at(22,584,.5,tv()),S+"/now")}
 ${lampBtn(at(288,440,.5,lamp(760)),burst(326,420,36))}
 ${at(12,896,1,table(366,176,30))}
 ${TB("games",44,892,.8,games())}${TB("cards",48,982,.88,cards())}${TB("phone",222,984,.88,phone())}${TB("kindle",290,900,.86,kindle())}
 ${hot("rec",A.rec,at(118,1252,.68,record()),S+"/now")}
 ${caption(18,514,238,16.5,cap.tv)}${bubble(12,1160,152,80,[172,1280],16.5,cap.rec)}
 ${tag(18,255,"READING")}${tag(194,736,"WATCHING")}${tag(128,1430,"LISTENING")}${tag(172,966,"PLAYING")}${tag(118,1044,"CARDS")+tag(296,984,"PAGES")}</svg>`;
const uniq=(s,p)=>s.replace(/ID-/g,p).replace(/id="c(\d+)"/g,`id="${p}c$1"`).replace(/url\(#c(\d+)\)/g,`url(#${p}c$1)`);
const im=(n,w,hh,t,s)=>`<li><span class="cv"><img src="i/${n}-d.webp" width="${w}" height="${hh}" loading="lazy" alt=""><img class="re" src="i/${n}.webp" width="${w}" height="${hh}" loading="lazy" alt=""></span><b>${esc(t)}</b><span>${esc(s)}</span></li>`;
const dt=s=>new Date(s).toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"long",day:"numeric"});
const dlg=(id,c,li,link,t)=>`<dialog id="d-${id}" aria-label="${t}"><p class="nar">${c}</p><ul>${li}</ul><div class="end"><a href="${link}">Everything on /now</a><button type="button" class="x" autofocus>Close</button></div></dialog>`;
const r3=g.recentlyRead,albs=[];l.recentTracks.forEach(t=>{if(!albs.some(a=>a.album===t.album))albs.push(t)});
const D=dlg("shelf",cap.read,im("book0",200,300,book.title,`${book.author}. Reading now`)+r3.map((b,i)=>im("book"+(i+1),200,300,b.title.replace(/ ?[:(].*/,""),"Finished")).join(""),S+"/now","Reading")
+dlg("tv",`It was episode ${en.toLowerCase()}... “${esc(ep.episode.title)}.”`,im("tvp",200,300,ep.show.title,`Season ${ep.episode.season}, episode ${ep.episode.number}`)+h.movies.map((m,i)=>im("mov"+i,200,300,m.movie.title,`${m.movie.year} film, ${dt(m.watched_at)}`)).join(""),S+"/now","Watching")
+dlg("rec",`The record stopped. The song did not... ${esc(tr.artist)}!`,albs.map((a,i)=>im("alb"+i,160,160,a.album,a.artist)).join(""),S+"/now","Listening");
const bar=(t,sub,n,m,link)=>`<li><b><a href="${link}">${t}</a></b><span class="mt" role="img" aria-label="${n} of ${m}"><i style="width:${Math.round(n/m*100)}%"></i></span><span>${sub}</span></li>`;
const small=(id,c,txt,link,go,t)=>`<dialog id="d-${id}" class="sm" aria-label="${t}"><p class="nar">${c}</p><p class="tx">${txt}</p><div class="end"><a class="go" href="${link}">${go}</a><button type="button" class="x">Close</button></div></dialog>`;
const D2=`<dialog id="d-games" class="sm" aria-label="Playing"><p class="nar">Next... the Omega Pirate!</p><ul class="bars">${bar("Metroid Prime Remastered","30 of 123 done",30,123,S+"/games/metroid-prime-remastered")}${bar("Elden Ring","37 of 56 done",37,56,S+"/games/elden-ring")}</ul><div class="end"><a href="${S}/games">All games</a><button type="button" class="x">Close</button></div></dialog>`
+small("cards","One deck... two players... no mercy.","Rules and a scorekeeper for easy card games. No internet needed.",S+"/cards","Deal a hand","Card games")
+small("phone","Quick! Hold it to your forehead!","A Heads Up game for your phone. Tilt to score, make your own decks, and share them by link.",S+"/headsup","Play Heads Up","Heads Up")
+small("kindle","So many pages... so little time.","Work out how much to read each day to finish a book on time.",S+"/pages-per-day","Do the math","Pages per day");
const dots=(id,s,r,c)=>`<pattern id="${id}" width="${s}" height="${s}" patternUnits="userSpaceOnUse"><circle cx="${s/4}" cy="${s/4}" r="${r}" fill="${c}"/><circle cx="${s*.75}" cy="${s*.75}" r="${r}" fill="${c}"/></pattern>`;
fs.writeFileSync("room/index.html",`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Brendan Reed</title><meta name="description" content="Brendan Reed, software engineer in Chicago. Look around the living room to see what is on, what is playing and what is being read."><meta name="theme-color" content="#ffffff"><link rel="icon" href="data:,">
<link rel="preload" href="f/comic.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="f/black.woff2" as="font" type="font/woff2" crossorigin>
<script>(function(){var t;try{t=localStorage.getItem("room")}catch(e){}if(!t){var h=+new Date().toLocaleString("en-US",{timeZone:"America/Chicago",hour:"numeric",hourCycle:"h23"});t=h<7||h>16?"night":"day"}document.documentElement.dataset.t=t})()</script>
<style>
@font-face{font-family:Comic;src:url(f/comic.woff2) format("woff2");font-display:swap}@font-face{font-family:Black;src:url(f/black.woff2) format("woff2");font-display:swap}
:root{--k:#111;--r:#e1261c;--y:#ffd91a;--b:#2459b8;--w:#fff;--wd:#8cc4ee;--f:#ffd91a;--in:#fff;--sky:#fff;--skd:#3f8fdc;--bd:#fff;--be:#111;--shade:#fff;--kd:#111;--kl:#fff;--tw:#8cc4ee;--gl:rgba(255,255,255,.72);--rg:#8cc4ee}
:root[data-t=night]{--w:#0b3a6b;--wd:#17548f;--f:#0a2747;--in:#0a2747;--sky:#061a30;--skd:#2459b8;--bd:#111;--be:#2459b8;--shade:#ffd91a;--kd:#111;--kl:#2459b8;--tw:#ffd91a;--gl:rgba(36,89,184,.55);--rg:#2459b8}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;min-height:100vh;min-height:100svh;display:flex;flex-direction:column;background:var(--f);color:#111;font:1.0625rem/1.4 Comic,"Comic Sans MS",cursive}
header{background:#fff;border-bottom:6px solid #111;display:flex;flex-wrap:wrap;align-items:center;gap:.1rem 1.75rem;padding:.6rem clamp(1.1rem,3vw,2.5rem);position:relative;z-index:1}
h1{font:400 clamp(1.45rem,1rem + 1.9vw,2.35rem)/1 Black,Arial Black,sans-serif;letter-spacing:-.03em;margin:0;text-transform:uppercase}
header p{margin:0;font-size:1.125rem}nav{margin-left:auto;display:flex;gap:1.5rem}nav a{display:inline-flex;align-items:center;min-height:44px;color:#111;text-underline-offset:.25em;text-decoration-thickness:2px}nav a:hover{color:#c41a11}
:focus{outline:none}:focus-visible{outline:4px solid #111;outline-offset:3px}
main{flex:1;display:flex;min-height:0;overflow:hidden;background:var(--f)}
.sc{display:block;width:100%;overflow:visible;font-family:Comic,"Comic Sans MS",cursive}
.wide{height:calc(100vh - 82px);height:calc(100svh - 82px);min-height:430px}.tall{display:none}
@media(max-aspect-ratio:11/10){.wide{display:none}.tall{display:block;height:auto}}
@media(max-aspect-ratio:11/10) and (min-width:560px){.tall{width:min(100%,620px);margin:0 auto}}
.hot{cursor:pointer;-webkit-tap-highlight-color:transparent}.wig{transform-box:fill-box;transform-origin:50% 100%;transition:transform .18s cubic-bezier(.3,1.8,.5,1)}
@media(hover:hover){.hot:hover .wig{transform:rotate(-1.2deg) scale(1.03)}}
.hot:focus-visible{outline:none}.hot:focus-visible .wig{transform:rotate(-1.2deg) scale(1.03);outline:5px solid var(--y);outline-offset:4px}
.wide .tag{display:none}@media(hover:none){.wide .tag{display:inline}}
.tag,.say{pointer-events:none}.spin{animation:sp 3.6s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}
.train{animation:tr 17s linear infinite;transform:translateX(24px)}@keyframes tr{0%{transform:translateX(-380px)}42%,100%{transform:translateX(480px)}}
.sm{width:min(30rem,calc(100vw - 2rem))}.tx{margin:0;padding:1.25rem;font-size:1.1875rem}dialog ul.bars{grid-template-columns:1fr}.mt{height:20px;border:4px solid #111;margin:.4rem 0}.mt i{display:block;height:100%;background:#e1261c}.bars a{color:#111;display:inline-block;padding:.3rem 0}.go{font-size:1.1875rem}
.cone{display:none;pointer-events:none}[data-t=night] .cone{display:block}[data-t=night] .sd{display:none}.nt{display:none}[data-t=night] .nt{display:inline}[data-t=night] .dy{display:none}
.click{opacity:0;pointer-events:none;transform-box:fill-box;transform-origin:center}.click.go{animation:cl .75s steps(6)}@keyframes cl{0%{opacity:1;transform:scale(.4)}25%,80%{opacity:1;transform:scale(1)}100%{opacity:0}}
.sc.in{transition:transform .28s cubic-bezier(.5,0,.8,.4)}
dialog{border:6px solid #111;padding:0;width:min(50rem,calc(100vw - 2rem));max-height:calc(100vh - 2rem);overflow:auto;background:#fff;color:#111}
dialog[open]{animation:pn .22s cubic-bezier(.2,1.5,.4,1)}@keyframes pn{from{transform:scale(.8) rotate(-2deg);opacity:0}}
dialog::backdrop{background:radial-gradient(circle,#111 32%,transparent 36%) 0 0/9px 9px,rgba(17,17,17,.35)}
.nar{background:#ffd91a;border-bottom:6px solid #111;margin:0;padding:.8rem 1.25rem;font-size:clamp(1.2rem,1rem + 1vw,1.6rem);line-height:1.2;text-transform:uppercase;text-wrap:balance}
dialog ul{list-style:none;margin:0;padding:1.25rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(8.25rem,1fr));gap:1.25rem 1rem}dialog li{line-height:1.25}dialog li b,dialog li>span{display:block}dialog li b{margin-top:.5rem}
.cv{position:relative;border:4px solid #111;max-width:11rem}.cv img{display:block;width:100%;height:auto}.cv .re{position:absolute;inset:0;height:100%}dialog[open] .re{animation:rv .5s .45s ease-in both}@keyframes rv{from{clip-path:circle(0 at 50% 50%)}to{clip-path:circle(75% at 50% 50%)}}
.end{display:flex;justify-content:space-between;align-items:center;padding:0 1.25rem 1rem}.end{gap:1rem}.end a{display:inline-flex;align-items:center;min-height:44px;color:#111}.end button{font:inherit;min-height:44px;padding:0 1.25rem;border:4px solid #111;background:#e1261c;color:#fff;cursor:pointer}
@media(max-width:560px){header{padding-bottom:.1rem}nav{margin-left:0;width:100%}header p{font-size:1rem}dialog ul{grid-template-columns:1fr 1fr}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body>
<header><h1>Brendan Reed</h1><p>Software engineer, Chicago</p><nav aria-label="Main"><a href="${S}/portfolio">Work</a><a href="${S}/blog">Writing</a><a id="mail" href="https://www.linkedin.com/in/brendanreed2/">Contact</a></nav></header>
<main><svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${dots("dw",18,4.1,"var(--wd)")}${dots("dr",13,3.3,"var(--r)")}${dots("db",11,2.9,"var(--b)")}${dots("dy",16,4.4,"var(--y)")}<pattern id="st" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="26" height="26" fill="#fff"/><rect width="11" height="26" fill="var(--b)"/></pattern></defs></svg>
${uniq(wide,"w")}${uniq(tall,"t")}</main>${D}${D2}
<script>(function(){var d=document,r=d.documentElement,slow=matchMedia("(prefers-reduced-motion: reduce)").matches;
d.querySelectorAll("a.hot").forEach(function(a){var g=d.getElementById("d-"+a.dataset.p),s=a.closest("svg");a.setAttribute("aria-haspopup","dialog");a.addEventListener("click",function(e){if(e.metaKey||e.ctrlKey||!g.showModal)return;e.preventDefault();if(slow)return g.showModal();var b=a.getBoundingClientRect(),q=s.getBoundingClientRect();s.style.transformOrigin=(b.left+b.width/2-q.left)+"px "+(b.top+b.height/2-q.top)+"px";s.classList.add("in");s.style.transform="scale(1.45)";setTimeout(function(){g.showModal()},230)});
g.addEventListener("close",function(){s.style.transform=""})});
d.querySelectorAll(".hot").forEach(function(a){a.addEventListener("focus",function(){if(!a.matches(":focus-visible"))return;var b=a.getBoundingClientRect();if(b.top<0||b.bottom>innerHeight)scrollBy(0,b.top+b.height/2-innerHeight/2)})});
d.querySelectorAll("dialog").forEach(function(g){g.addEventListener("click",function(e){if(e.target===g||e.target.className==="x")g.close()})});
d.querySelectorAll(".lamp").forEach(function(b){function go(){r.dataset.t=r.dataset.t==="night"?"day":"night";try{localStorage.setItem("room",r.dataset.t)}catch(e){}st();var c=b.querySelector(".click");c.classList.remove("go");void c.getBoundingClientRect();c.classList.add("go")}b.addEventListener("click",go);b.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();go()}})});
function st(){d.querySelectorAll(".lamp").forEach(function(b){b.setAttribute("aria-pressed",r.dataset.t==="night")})}st();
d.getElementById("mail").href="mailto:"+["bren.reed","protonmail.com"].join("@")})()</script></body></html>`);
console.log(fs.statSync("room/index.html").size);
