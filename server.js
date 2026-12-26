const baloot=require('./baloot'),express=require('express'),http=require('http'),crypto=require('crypto');
const app=express(),srv=http.createServer(app),io=require('socket.io')(srv);
app.use(express.static(__dirname+'/public'));
const rooms=new Map(), JUMPS={4:14,9:31,21:42,28:84,51:67,71:91,80:99,17:7,54:34,62:19,64:60,87:24,93:73,95:75,98:79};
const clean=(s,n)=>String(s??'').trim().slice(0,n);
function view(r){return{game:r.game,chain:r.chain,stock:r.stock?.length,note:r.note,code:r.code,isPublic:r.isPublic,host:r.host,started:r.started,turn:r.turn,winner:r.winner,last:r.last,
  players:r.players.map(p=>({id:p.id,name:p.name,pos:p.pos,score:p.score||0,count:p.hand?.length||0,online:!!p.sid}))}}
const push=r=>r.players.forEach(p=>p.sid&&io.to(p.sid).emit('room',{...view(r),hand:p.hand||[],bal:baloot.view(r,r.players.indexOf(p))}));
const fits=(r,t)=>!r.chain.length?(!r.open||String(t)===String(r.open)):[r.chain[0][0],r.chain.at(-1)[1]].some(e=>t.includes(e));
const pips=p=>p.hand.reduce((n,t)=>n+t[0]+t[1],0);
function deal(r){
  const all=[];for(let a=0;a<7;a++)for(let b=a;b<7;b++)all.push([a,b]);
  for(let i=27;i>0;i--){const j=crypto.randomInt(i+1);[all[i],all[j]]=[all[j],all[i]]}
  r.players.forEach(p=>p.hand=all.splice(0,7));
  Object.assign(r,{stock:all,chain:[],open:null,turn:0,note:''});
  for(let d=6;d>=0;d--){const i=r.players.findIndex(p=>p.hand.some(t=>t[0]===d&&t[1]===d));if(i>=0){r.turn=i;r.open=[d,d];break}}
}
function endRound(r,w){
  r.started=false;
  if(!w){const low=[...r.players].sort((a,b)=>pips(a)-pips(b));if(pips(low[0])<pips(low[1]))w=low[0];else return r.note='قفلت اللعبة بتعادل'}
  const pts=r.players.reduce((n,p)=>n+(p===w?0:pips(p)),0);w.score=(w.score||0)+pts;
  r.note=`${w.name} كسب الجولة (+${pts})`;if(w.score>=101)r.winner=w.name;
}
function remove(r,p){
  const i=r.players.indexOf(p); if(i<0)return;
  r.players.splice(i,1); clearTimeout(p.timer);
  if(r.game==='baloot'){if(r.started)r.note='خرج لاعب، أُلغيت الجولة';r.started=false;r.b=null;r.players.forEach(x=>x.hand=null)}
  if(r.started&&p.hand)r.stock.push(...p.hand);
  p.hand=null;
  if(!r.players.length)return rooms.delete(r.code);
  if(i<r.turn)r.turn--; r.turn%=r.players.length;
  if(r.host===p.id)r.host=(r.players.find(x=>x.sid)||r.players[0]).id;
  if(r.started&&r.players.length<2)r.started=false;
  push(r);
}
io.on('connection',s=>{
  let room,me,lastMsg=0;
  const leave=()=>{if(room&&me){s.leave(room.code);remove(room,me)}room=me=null};
  function enter(r,name,key,cb){
    let p=r.players.find(x=>x.key===key);
    if(!p){
      if(r.started)return cb({error:'بدأت اللعبة في هذه الغرفة'});
      if(r.players.length>=4)return cb({error:'الغرفة ممتلئة'});
      p={id:crypto.randomUUID(),key,name,pos:0};r.players.push(p);
    }
    if(room&&room!==r)leave();
    clearTimeout(p.timer);p.sid=s.id;room=r;me=p;s.join(r.code);
    cb({you:p.id,code:r.code});push(r);
  }
  s.on('enter',(d,cb)=>{
    if(typeof cb!=='function'||!d)return;
    const name=clean(d.name,20),key=clean(d.key,64);
    if(!name||key.length<16)return cb({error:'اكتب اسمك أولاً'});
    let r;
    const game=['domino','baloot'].includes(d.game)?d.game:'snakes';
    if(d.mode==='join')r=rooms.get(clean(d.code,6).toUpperCase());
    if(d.mode==='random')r=[...rooms.values()].find(x=>x.isPublic&&x.game===game&&!x.started&&x.players.length<4);
    if(d.mode==='create'||(d.mode==='random'&&!r)){
      let code;do code=crypto.randomBytes(3).toString('hex').toUpperCase();while(rooms.has(code));
      r={code,game,isPublic:d.mode==='random'||!!d.isPublic,players:[],turn:0,started:false};rooms.set(code,r);r.host=null;
      enter(r,name,key,cb);r.host=me.id;return push(r);
    }
    if(!r)return cb({error:'لا توجد غرفة بهذا الرمز'});
    enter(r,name,key,cb);
  });
  s.on('start',()=>{
    if(!room||room.host!==me.id||room.started||room.players.length<(room.game==='baloot'?4:2))return;
    if(room.game==='baloot'){baloot.start(room);return push(room)}
    const over=room.winner;room.players.forEach(p=>{p.pos=0;if(over)p.score=0});Object.assign(room,{started:true,turn:0,winner:null,last:null});
    if(room.game==='domino')deal(room);push(room);
  });
  s.on('roll',()=>{
    if(!room?.started||room.game!=='snakes'||room.players[room.turn]!==me)return;
    const n=crypto.randomInt(1,7),to=me.pos+n;
    if(to<=100)me.pos=JUMPS[to]||to;
    room.last={name:me.name,n,jump:JUMPS[to]?(JUMPS[to]>to?'up':'down'):null};
    if(me.pos===100){room.winner=me.name;room.started=false}
    else if(n!==6)room.turn=(room.turn+1)%room.players.length;
    push(room);
  });
  const myTurn=()=>room?.started&&room.game==='domino'&&room.players[room.turn]===me;
  const next=()=>room.turn=(room.turn+1)%room.players.length;
  s.on('play',d=>{
    if(!myTurn()||!d)return;const t=me.hand[d.i],c=room.chain;if(!t||!fits(room,t))return;
    const [a,b]=t;
    if(!c.length)c.push([a,b]);
    else if(d.side==='L'){const e=c[0][0];if(a!==e&&b!==e)return;c.unshift(b===e?[a,b]:[b,a])}
    else{const e=c.at(-1)[1];if(a!==e&&b!==e)return;c.push(a===e?[a,b]:[b,a])}
    me.hand.splice(d.i,1);
    if(!me.hand.length)endRound(room,me);
    else if(!room.stock.length&&!room.players.some(p=>p.hand.some(x=>fits(room,x))))endRound(room);
    else next();
    push(room);
  });
  s.on('draw',()=>{
    if(!myTurn()||me.hand.some(t=>fits(room,t)))return;
    if(room.stock.length)me.hand.push(room.stock.pop());else next();
    if(!room.stock.length&&!room.players.some(p=>p.hand.some(x=>fits(room,x))))endRound(room);
    push(room);
  });
  const seat=()=>room?.game==='baloot'?room.players.indexOf(me):-1;
  s.on('bid',d=>{const i=seat();if(i>=0&&d){baloot.bid(room,i,d.choice,d.suit);push(room)}});
  s.on('card',n=>{const i=seat();if(i>=0){baloot.play(room,i,n);push(room)}});
  s.on('chat',t=>{
    t=clean(t,300);if(!room||!t||Date.now()-lastMsg<500)return;lastMsg=Date.now();
    io.to(room.code).emit('chat',{name:me.name,text:t});
  });
  s.on('kick',id=>{
    if(!room||room.host!==me.id||id===me.id)return;
    const p=room.players.find(x=>x.id===id);if(!p)return;
    const sk=io.sockets.sockets.get(p.sid);
    (room.banned??=new Set()).add(p.key);
    if(sk){sk.emit('kicked');sk.leave(room.code)}
    remove(room,p);
  });
  s.on('leave',leave);
  // a kicked or removed socket must not keep acting in the room
  s.use(([ev,d],next)=>{
    if(room&&!room.players.includes(me))room=me=null;
    if(ev==='enter'&&d?.mode==='join'&&rooms.get(clean(d.code,6).toUpperCase())?.banned?.has(d.key))d.code='';
    next();
  });
  s.on('disconnect',()=>{
    if(!room||me.sid!==s.id||!room.players.includes(me))return;
    const r=room,p=me;p.sid=null;
    if(r.host===p.id)r.host=(r.players.find(x=>x.sid)||p).id;
    p.timer=setTimeout(()=>remove(r,p),60000);push(r);
  });
});
srv.listen(process.env.PORT||3000,()=>console.log('http://localhost:'+(process.env.PORT||3000)));
