const express=require('express'),http=require('http'),crypto=require('crypto');
const app=express(),srv=http.createServer(app),io=require('socket.io')(srv);
app.use(express.static(__dirname+'/public'));
const rooms=new Map(), JUMPS={4:14,9:31,21:42,28:84,51:67,71:91,80:99,17:7,54:34,62:19,64:60,87:24,93:73,95:75,98:79};
const clean=(s,n)=>String(s??'').trim().slice(0,n);
function view(r){return{code:r.code,isPublic:r.isPublic,host:r.host,started:r.started,turn:r.turn,winner:r.winner,last:r.last,
  players:r.players.map(p=>({id:p.id,name:p.name,pos:p.pos,online:!!p.sid}))}}
const push=r=>io.to(r.code).emit('room',view(r));
function remove(r,p){
  const i=r.players.indexOf(p); if(i<0)return;
  r.players.splice(i,1); clearTimeout(p.timer);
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
    if(d.mode==='join')r=rooms.get(clean(d.code,6).toUpperCase());
    if(d.mode==='random')r=[...rooms.values()].find(x=>x.isPublic&&!x.started&&x.players.length<4);
    if(d.mode==='create'||(d.mode==='random'&&!r)){
      let code;do code=crypto.randomBytes(3).toString('hex').toUpperCase();while(rooms.has(code));
      r={code,isPublic:d.mode==='random'||!!d.isPublic,players:[],turn:0,started:false};rooms.set(code,r);r.host=null;
      enter(r,name,key,cb);r.host=me.id;return push(r);
    }
    if(!r)return cb({error:'لا توجد غرفة بهذا الرمز'});
    enter(r,name,key,cb);
  });
  s.on('start',()=>{
    if(!room||room.host!==me.id||room.started||room.players.length<2)return;
    room.players.forEach(p=>p.pos=0);Object.assign(room,{started:true,turn:0,winner:null,last:null});push(room);
  });
  s.on('roll',()=>{
    if(!room?.started||room.players[room.turn]!==me)return;
    const n=crypto.randomInt(1,7),to=me.pos+n;
    if(to<=100)me.pos=JUMPS[to]||to;
    room.last={name:me.name,n,jump:JUMPS[to]?(JUMPS[to]>to?'up':'down'):null};
    if(me.pos===100){room.winner=me.name;room.started=false}
    else if(n!==6)room.turn=(room.turn+1)%room.players.length;
    push(room);
  });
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
