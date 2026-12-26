const crypto=require('crypto');
// card = [suit 0..3, rank 0..7] ranks: 7 8 9 10 J Q K A
const PLAIN=[0,1,2,6,3,4,5,7], TRUMP=[0,1,6,4,7,2,3,5];
const isT=(b,c)=>b.mode==='hokm'&&c[0]===b.trump;
const str=(b,c)=>isT(b,c)?100+TRUMP[c[1]]:PLAIN[c[1]];
const pts=(b,c)=>(isT(b,c)?[0,0,14,10,20,3,4,11]:[0,0,0,10,2,3,4,11])[c[1]];
const beats=(b,c,w)=>c[0]===w[0]?str(b,c)>str(b,w):isT(b,c);
const winning=b=>b.trick.reduce((w,x)=>beats(b,x.c,w.c)?x:w);
function legal(b,hand,seat){
  const all=hand.map((_,i)=>i); if(!b.trick.length)return all;
  const lead=b.trick[0].c[0], w=winning(b), only=f=>all.filter(i=>f(hand[i]));
  const follow=only(c=>c[0]===lead);
  if(follow.length){
    if(b.mode==='hokm'&&lead===b.trump){const up=follow.filter(i=>str(b,hand[i])>str(b,w.c));return up.length?up:follow}
    return follow;
  }
  if(b.mode!=='hokm'||w.seat%2===seat%2)return all;
  const tr=only(c=>c[0]===b.trump); if(!tr.length)return all;
  const up=tr.filter(i=>beats(b,hand[i],w.c));return up.length?up:tr;
}
function start(r){
  if(!r.b||r.winner){r.b={sc:[0,0],dealer:-1};r.winner=null}
  const b=r.b, deck=[];for(let s=0;s<4;s++)for(let n=0;n<8;n++)deck.push([s,n]);
  for(let i=31;i>0;i--){const j=crypto.randomInt(i+1);[deck[i],deck[j]]=[deck[j],deck[i]]}
  r.players.forEach(p=>p.hand=deck.splice(0,5));
  b.dealer=(b.dealer+1)%4;
  Object.assign(b,{deck,up:deck.shift(),phase:'bid',round:1,passes:0,mode:null,trump:null,buyer:null,trick:[],last:[],took:[0,0],tricks:[0,0]});
  r.started=true;r.note='';r.turn=(b.dealer+1)%4;
}
function projects(b,hand){
  const out=[], sun=b.mode==='sun';
  for(let n=3;n<8;n++)if(hand.filter(c=>c[1]===n).length===4){
    if(n===7&&sun)out.push({v:200,top:n});else out.push({v:100,top:n});}
  for(let s=0;s<4;s++){
    let run=0;for(let n=0;n<=8;n++){
      if(n<8&&hand.some(c=>c[0]===s&&c[1]===n))run++;
      else{if(run>=3)out.push({v:run>=5?100:run===4?50:20,top:n-1});run=0}
    }
  }
  return out;
}
function deal(r){
  const b=r.b;
  r.players.forEach((p,i)=>{if(i===b.buyer)p.hand.push(b.up,...b.deck.splice(0,2));else p.hand.push(...b.deck.splice(0,3));
    p.hand.sort((x,y)=>x[0]-y[0]||str(b,y)-str(b,x))});
  const best=[null,null],sum=[0,0];
  for(let k=0;k<4;k++){const seat=(b.dealer+1+k)%4,t=seat%2;
    for(const q of projects(b,r.players[seat].hand)){sum[t]+=q.v;const o=best[t];if(!o||q.v>o.v||(q.v===o.v&&q.top>o.top))best[t]={...q,k}}}
  const [x,y]=best, win=!x&&!y?-1:!y?0:!x?1:(x.v-y.v||x.top-y.top||y.k-x.k)>0?0:1;
  b.proj=[0,0];if(win>=0)b.proj[win]=sum[win]*(b.mode==='sun'?2:1)/10;
  b.bal=[0,0];
  if(b.mode==='hokm')r.players.forEach((p,i)=>{if([5,6].every(n=>p.hand.some(c=>c[0]===b.trump&&c[1]===n)))b.bal[i%2]=2});
  b.phase='play';r.turn=(b.dealer+1)%4;
}
function bid(r,seat,choice,suit){
  const b=r.b;if(!r.started||b.phase!=='bid'||r.turn!==seat)return;
  if(choice==='sun'){b.mode='sun';b.trump=null;b.buyer=seat;return deal(r)}
  if(choice==='hokm'){
    if(b.mode)return;
    const s=b.round===1?b.up[0]:suit;
    if(![0,1,2,3].includes(s)||(b.round===2&&s===b.up[0]))return;
    b.mode='hokm';b.trump=s;b.buyer=seat;b.passes=0;
  }else if(choice==='pass')b.passes++;else return;
  r.turn=(r.turn+1)%4;
  if(b.mode&&b.passes===3)return deal(r);
  if(!b.mode&&b.passes===4){if(b.round===1){b.round=2;b.passes=0}else start(r)}
}
function play(r,seat,i){
  const b=r.b,p=r.players[seat];
  if(!r.started||b.phase!=='play'||r.turn!==seat||!legal(b,p.hand,seat).includes(i))return;
  b.trick.push({seat,c:p.hand.splice(i,1)[0]});r.turn=(seat+1)%4;
  if(b.trick.length<4)return;
  const w=winning(b).seat,t=w%2,done=!p.hand.length;
  b.took[t]+=b.trick.reduce((n,x)=>n+pts(b,x.c),0)+(done?10:0);b.tricks[t]++;
  b.last=b.trick;b.trick=[];r.turn=w;
  if(done)score(r);
}
function score(r){
  const b=r.b,sun=b.mode==='sun',me=b.buyer%2,other=1-me,total=sun?26:16,raw=b.took[me];
  const base=sun?(raw%10===5?raw:Math.round(raw/10)*10)/5:Math.ceil(raw/10-0.5);
  let res=[0,0];res[me]=base;res[other]=total-base;
  const kaboot=b.tricks.indexOf(8);
  if(kaboot>=0){res=[0,0];res[kaboot]=(sun?44:25)+b.proj[kaboot]}
  else{res[0]+=b.proj[0];res[1]+=b.proj[1];
    if(res[me]+b.bal[me]<=res[other]+b.bal[other]){res=[0,0];res[other]=total+b.proj[0]+b.proj[1]}}
  res.forEach((v,t)=>b.sc[t]+=v+b.bal[t]);
  r.started=false;b.phase='end';
  r.note=`انتهت الجولة: فريق ١ +${res[0]+b.bal[0]}، فريق ٢ +${res[1]+b.bal[1]}`;
  if(Math.max(...b.sc)>=152&&b.sc[0]!==b.sc[1])r.winner=b.sc[0]>b.sc[1]?'الفريق ١':'الفريق ٢';
}
const view=(r,seat)=>r.game==='baloot'&&r.b?{...r.b,deck:undefined,legal:r.started&&r.b.phase==='play'&&r.turn===seat?legal(r.b,r.players[seat].hand,seat):[]}:null;
module.exports={start,bid,play,view,legal};
