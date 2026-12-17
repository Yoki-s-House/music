'use strict';
const $ = id => document.getElementById(id);
const names = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const flats = ['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
const pitchName = n => n === null ? '休' : names[n % 12] + (Math.floor(n / 12) - 1);
const lengths = [32,16,8,4,2];
const labels = ['全','二分','四分','八分','十六分'];
const instruments = {piano:'钢琴', guitar:'吉他', organ:'管风琴'};
const patterns = {block:'柱式长音',quarter:'每拍和弦',eighth:'八分重复',arp:'分解和弦',strum:'吉他扫弦'};
const qualities = {
  major: {label:'大三', suffix:'', steps:[0,4,7]},
  minor: {label:'小三', suffix:'m', steps:[0,3,7]},
  dim: {label:'减三', suffix:'dim', steps:[0,3,6]},
  aug: {label:'增三', suffix:'aug', steps:[0,4,8]}
};
const storageKey = 'music-atelier-v2';
const sample = [[60,4],[64,4],[67,8],[69,6],[67,2],[64,8],[62,4],[65,4],[69,8],[67,12],[null,4],
  [64,4],[67,4],[72,8],[71,4],[69,4],[67,8],[62,4],[64,4],[60,16],[null,8]];
const chord = (root,quality='major',beats=4) => ({root,quality,beats,inversion:0,octave:0});
let state = {
  title:'风吹过窗台', bpm:96, meter:'4/4', instrument:'piano', accompaniment:'guitar',
  pattern:'arp', volume:75, shift:0, loop:false, click:false,
  notes:sample.map(([pitch,ticks]) => ({pitch,ticks})),
  chords:[chord(0),chord(5,'major',2),chord(7,'major',2),chord(9,'minor'),chord(7,'major',1),chord(0,'major',3)]
};
let lane = 'notes', selected = -1, draft=chord(0);
let octave=4, base=8, dotted=false, ticks=0, pixels=0, unit=0;
const offsets={notes:[],chords:[]};
const totals={notes:0,chords:0};
const items = () => state[lane];
const undoStack = [];
const duration = () => base * (dotted ? 1.5 : 1);
const beatsPerBar = () => state.meter === '6/8' ? 3 : Number(state.meter[0]);
const shifted = pitch => pitch === null ? null : pitch + state.shift;
const press = (element, flag) => element.setAttribute('aria-pressed', String(flag));
const chordName = c => names[(c.root+state.shift+12)%12]+qualities[c.quality].suffix;
function voicing(c) {
  const pitches = qualities[c.quality].steps.map(n => shifted(48+c.root+n+c.octave*12));
  for (let i=0;i<c.inversion;i++) pitches.push(pitches.shift()+12);
  return pitches;
}
function toast(message) {
  $('toast').textContent=message;
  clearTimeout(toast.timer);
  toast.timer=setTimeout(()=>$('toast').textContent='',2500);
}
function save() {
  try {
    localStorage.setItem(storageKey,JSON.stringify(state));
    $('saved').textContent='已保存到本机';
  } catch { $('saved').textContent='本机存储不可用'; }
}
function validNote(n) {
  return n && (n.pitch===null || (Number.isInteger(n.pitch) && n.pitch>=36 && n.pitch<=96))
    && (n.ticks===20 || lengths.some(v=>n.ticks===v || n.ticks===1.5*v));
}
function validChord(c) {
  return c && Number.isInteger(c.root) && c.root>=0 && c.root<12 && Object.keys(qualities).includes(c.quality)
    && [1,2,3,4,6,8].includes(c.beats) && [0,1,2].includes(c.inversion) && [-1,0,1].includes(c.octave);
}
function load() {
  try {
    let s=JSON.parse(localStorage.getItem(storageKey));
    if (!s) {
      const old=JSON.parse(localStorage.getItem('chord-atelier-v1'));
      const melody=JSON.parse(localStorage.getItem('melody-atelier-v1'));
      if (!old && !melody) return;
      const meter=old ? (old.meter===6?'6/8':old.meter+'/4') : melody.meter;
      s={...state, ...melody, meter, chords:old?.sequence || [], notes:melody?.notes || []};
      if (old) Object.assign(s,{title:old.title, bpm:old.bpm, volume:old.volume, pattern:old.pattern,
        accompaniment:old.instrument, click:old.metronome, loop:old.loop});

      toast('已载入旧版编排');
    }
    if (!Array.isArray(s.notes) || !Array.isArray(s.chords) || !s.notes.every(validNote) ||
        !s.chords.every(validChord) || s.notes.length>256 || s.chords.length>128) throw Error();
    if (!['2/4','3/4','4/4','6/8'].includes(s.meter)) s.meter='4/4';
    for (const key of ['instrument','accompaniment']) if (!Object.keys(instruments).includes(s[key])) s[key]='piano';
    if (!Object.keys(patterns).includes(s.pattern)) s.pattern='block';
    s.title=String(s.title||'').slice(0,50);
    s.bpm=Math.min(240,Math.max(40,Math.round(Number(s.bpm)||96)));
    s.volume=Math.min(100,Math.max(0,Number(s.volume)||0));
    if (!Number.isInteger(s.shift) || Math.abs(s.shift)>12) s.shift=0;
    state=s;
    if (!state.notes.length && state.chords.length) lane='chords';
  } catch { toast('存档读取失败，当前显示示例'); }
}
function edit(change) {
  stop();
  undoStack.push({lane,previous:items().slice()});
  if (undoStack.length>40) undoStack.shift();
  change();
  render();
  save();
}
function select(track,index=-1) {
  lane=track;
  selected=index;
  const item=items()[index];
  if (lane==='chords') {
    if (item) {
      draft={...item};
      preview(voicing(item),state.accompaniment);
    } else draft.beats=beatsPerBar();
  } else if (item) {
    dotted=!lengths.includes(item.ticks) && item.ticks!==20;
    base=item.ticks/(dotted?1.5:1);
    if (item.pitch!==null) octave=Math.min(6,Math.floor(item.pitch/12)-1);
    preview([item.pitch],state.instrument);
  }
  render();
}
function enter(item) {
  if (selected<0 && items().length>=(lane==='notes'?256:128)) return toast('本轨已满');
  edit(()=>{
    if (selected<0) items().push(item);
    else items()[selected]=item;
  });
  if (selected<0) $('viewport').scrollLeft=Math.max(0,totals[lane]*unit-$('viewport').clientWidth);
  if (lane==='notes') preview([item.pitch],state.instrument);
  else preview(voicing(item),state.accompaniment);
}
function setDuration(value,dot) {
  base=value;
  dotted=dot;
  if (selected<0) return renderKeys();
  const item=items()[selected];
  if (item.ticks!==duration()) edit(()=>items()[selected]={...item,ticks:duration()});
}
function move(from,to) {
  if (from===to || to<0 || to>=items().length) return;
  edit(()=>{
    const [item]=items().splice(from,1);
    items().splice(to,0,item);
    selected=to;
  });
  select(lane,to);
}

function renderKeys() {
  $('octave').textContent = 'C' + octave + ' – C' + (octave+1);
  $('down').disabled = octave <= 2;
  $('up').disabled = octave >= 6;
  $('mode').textContent = selected < 0 ? '录入音符' : '修改第 ' + (selected+1) + ' 音';
  $('hint').textContent = selected < 0 ? '先选时值，再点琴键或休止。点上方音符可修改，左右滑动查看整段。' :
    '点琴键替换音高，点时值修改长度。选「续写」回到末尾。';
  const keys = [];
  let white = 0;
  for (let step=0; step<=12; step++) {
    const pitch = 12*(octave+1)+step;
    const key = document.createElement('button');
    key.className = 'key';
    key.textContent = pitchName(pitch);
    key.dataset.pitch = pitch;
    if (key.textContent.includes('♯')) {
      key.classList.add('black');
      key.style.left = 'calc(' + white*12.5 + '% - ' + 'var(--half,4%))';
    } else white++;
    key.onclick = () => enter({pitch,ticks:duration()});
    keys.push(key);
  }
  $('keyboard').replaceChildren(...keys);
  lightKey(state.notes[selected]?.pitch);
  [...$('lengths').children].forEach((button,i) => press(button,base===lengths[i]));
  press($('dot'),dotted);
  $('dot').disabled=base===20;
}
function lightKey(pitch) {
  for (const key of $('keyboard').children) key.classList.toggle('active', Number(key.dataset.pitch) === pitch);
}
function renderChord() {
  const tones=voicing(draft);
  $('chordName').textContent=chordName(draft);
  $('voicing').textContent=tones.map(pitchName).join(' · ');
  $('inversion').value=draft.inversion;
  $('register').value=draft.octave;
  $('beats').value=draft.beats;
  $('applyChord').textContent=selected<0?'＋ 加入和弦':'替换所选和弦';
  $('chordHint').textContent=selected<0?'选根音和类型，试听后加入和弦。点击上方和弦块可以修改。':'已选第 '+(selected+1)+' 个和弦。调整后点击替换，或选「续写」在末尾添加。';
  [...$('roots').children].forEach((button,i)=>press(button,i===draft.root));
  for (const button of $('qualities').children) press(button,button.value===draft.quality);
  const start=Math.floor(tones[0]/12)*12;
  const keys=[];
  for (let n=start;n<start+24;n++) {
    const key=document.createElement('button');
    key.className=names[n%12].includes('♯')?'sharp':'';
    if (tones.includes(n)) key.classList.add('lit');
    key.setAttribute('aria-label',pitchName(n));
    key.onclick=()=>preview([n],state.accompaniment);
    keys.push(key);
  }
  $('diagram').replaceChildren(...keys);
}
function addBlock(track,item,index) {
  const isChord=track==='chords';
  const length=isChord?item.beats*8:item.ticks;
  const label=isChord?chordName(item):pitchName(shifted(item.pitch));
  const button=document.createElement('button');
  button.className=isChord?'harmony':'event';
  if (track===lane && selected===index) button.classList.add('chosen');
  if (item.pitch===null) button.classList.add('rest');
  button.style.left=offsets[track][index]*unit+'px';
  if (!isChord && length*unit<32) button.classList.add('compact');
  button.style.width=length*unit+'px';
  const name=document.createElement('b');
  name.textContent=label;
  if (!isChord) {
    const relative=(item.pitch-range.low)/(range.high-range.low);
    name.style.top=(item.pitch===null?62:90-relative*82)+'px';
  }
  const beats=document.createElement('span');
  beats.textContent=length/8+(isChord?' 拍':'');
  button.append(name,beats);
  button.title=label+' · '+length/8+' 拍';
  button.onclick=()=>select(track,lane===track && index===selected?-1:index);
  button.draggable=true;
  button.ondragstart=e=>e.dataTransfer.setData('application/x-atelier-'+track,String(index));
  button.ondragover=e=>e.preventDefault();
  button.ondrop=e=>{
    e.preventDefault();
    const source=e.dataTransfer.getData('application/x-atelier-'+track);
    if (/^\d+$/.test(source) && Number(source)<state[track].length) {
      lane=track;
      move(Number(source),index);
    }
  };
  $('roll').append(button);
}
const range={};
function render() {
  const view=$('viewport'), roll=$('roll');
  const previous=view.scrollLeft;
  for (const track of ['chords','notes']) {
    totals[track]=0;
    offsets[track]=state[track].map(item=>{
      const at=totals[track];
      totals[track]+=track==='notes'?item.ticks:item.beats*8;
      return at;
    });
  }
  ticks=Math.max(totals.notes,totals.chords);
  const shortest=Math.min(6,...state.notes.map(n=>n.ticks));
  unit=Math.max(24/shortest,Math.min(20,view.clientWidth/Math.min(128,ticks||32)));
  pixels=ticks*unit;
  roll.style.width=pixels+'px';
  roll.replaceChildren();
  if (!ticks) roll.innerHTML='<div class="empty">选择下方轨道，开始编排</div>';
  const barTicks=beatsPerBar()*8;
  for (let t=0;t<ticks;t+=barTicks) {
    const bar=document.createElement('div');
    bar.className='bar';
    bar.style.left=t*unit+'px';
    bar.textContent=t/barTicks+1;
    roll.append(bar);
  }
  const pitches=state.notes.filter(n=>n.pitch!==null).map(n=>n.pitch);
  range.low=Math.min(...pitches,60);
  range.high=Math.max(...pitches,72);
  for (const track of ['chords','notes']) state[track].forEach((item,i)=>addBlock(track,item,i));
  roll.insertAdjacentHTML('beforeend','<div hidden id="cursor"></div>');
  view.scrollLeft=previous;
  if (selected>=0 && !playing) {
    const x=offsets[lane][selected]*unit;
    if (x<view.scrollLeft || x+32>view.scrollLeft+view.clientWidth) view.scrollLeft=x-view.clientWidth/3;
  }
  const melody=lane==='notes';
  const count=items().length;
  $('stats').textContent=ticks/8+' 拍 · '+(ticks/8*60/state.bpm).toFixed(1)+' 秒';
  $('selection').textContent=selected<0?count+(melody?' 个音':' 个和弦'):(selected+1)+' / '+count;
  $('clear').textContent=melody?'清空旋律':'清空和弦';
  $('left').disabled=selected<=0;
  $('right').disabled=selected<0 || selected===count-1;
  $('remove').disabled=$('append').disabled=selected<0;
  $('copy').disabled=selected<0 || count>=(melody?256:128);
  $('undo').disabled=!undoStack.length;
  $('clear').disabled=!count;
  press($('melodyTab'),melody);
  press($('chordTab'),!melody);
  $('noteEditor').hidden=!melody;
  $('chordEditor').hidden=melody;
  if (melody) renderKeys();
  else renderChord();
}
let timer, playing=false, paused=0, start=0, attempt=0;
const secondsPerTick=()=>60/state.bpm/8;
async function preview(pitches,instrument) {
  if (playing) return;
  const isNote=lane==='notes';
  const token=++attempt;
  try {
    await readyAudio();
    if (token!==attempt) return;
    silence();
    if (isNote) lightKey(pitches[0]);
    for (const n of pitches) {
      if (n!==null) note(isNote?shifted(n):n,audio.currentTime,.55,instrument,pitches.length===1?1:.62);
    }
  } catch (error) { toast(error.message); }
}
function makeEvents(listen) {
  const events=[];
  if (listen!=='chords') state.notes.forEach(({pitch,ticks:len},i)=>{
    if (pitch!==null) events.push({tick:offsets.notes[i],len:len*.95,pitch:shifted(pitch),instrument:state.instrument,velocity:1});
  });
  if (listen!=='notes') state.chords.forEach((c,i)=>{
    const pitches=voicing(c);
    const length=c.beats*8;
    const step={block:length,quarter:8,arp:4,eighth:4,strum:8}[state.pattern];
    for (let t=0;t<length;t+=step) {
      const group=state.pattern==='arp'?[pitches[t/step%3]]:pitches;
      group.forEach((pitch,j)=>{
        const delay=state.pattern==='strum' ? j*.026/secondsPerTick() : 0;
        events.push({tick:offsets.chords[i]+t+delay,len:step*.9-delay,pitch,
          instrument:state.accompaniment,velocity:group.length === 1 ? 0.72 : 0.48});
      });
    }
  });
  if (state.click) {
    for (let t=0;t<ticks;t+=state.meter==='6/8'?4:8)
      events.push({tick:t,accent:t%(8*beatsPerBar())===0});
  }
  return events.sort((a,b)=>a.tick-b.tick);
}
function pause() {
  attempt++;
  if (playing) paused=Math.max(0,(audio.currentTime-start)/secondsPerTick())%ticks;
  playing=false;
  clearInterval(timer);
  silence();
  $('play').textContent=paused?'▶ 继续':'▶ 播放';
}
function stop() {
  pause();
  paused=0;
  $('play').textContent='▶ 播放';
  $('cursor').hidden=true;
  document.querySelectorAll('.current').forEach(el=>el.classList.remove('current'));
  lightKey(lane==='notes'?state.notes[selected]?.pitch:null);
}
function drawPosition(t) {
  const x=t*unit, view=$('viewport');
  $('cursor').hidden=false;
  $('cursor').style.left=x+'px';
  if (x<view.scrollLeft || x>view.scrollLeft+view.clientWidth-16) view.scrollLeft=Math.max(0,x-20);
  for (const track of ['notes','chords']) {
    const selector=track==='notes'?'.event':'.harmony';
    const current=document.querySelector(selector+'.current');
    let index=0;
    while (offsets[track][index+1]<=t) index++;
    const active=t<totals[track]?document.querySelectorAll(selector)[index]:null;
    if (current!==active) {
      current?.classList.remove('current');
      active?.classList.add('current');
      if (track==='notes') lightKey(active?state.notes[index].pitch:null);
    }
  }
}
async function play() {
  if (playing) return pause();
  if (!ticks) return toast('请先加入和弦或旋律');
  const listen=$('listen').value;
  if (listen!=='both' && !state[listen].length) return toast('所选轨道为空，请切换试听轨道');
  const token=++attempt;
  try { await readyAudio(); } catch (error) { return toast(error.message); }
  if (token!==attempt) return;
  silence();
  const sec=secondsPerTick(), events=makeEvents(listen);
  start=audio.currentTime+.04-paused*sec;
  playing=true;
  $('play').textContent='Ⅱ 暂停';
  let next=0,cycle=0;
  while (next<events.length && events[next].tick<paused) {
    const e=events[next++];
    if (e.len && e.tick+e.len>paused)
      note(e.pitch,start+paused*sec,(e.tick+e.len-paused)*sec,e.instrument,e.velocity);
  }
  function update() {
    const now=audio.currentTime;
    const absolute=Math.max(0,(now-start)/sec);
    if (!state.loop && absolute>=ticks) return stop();
    while (events.length) {
      if (next===events.length) {
        if (!state.loop) break;
        cycle++;
        next=0;
      }
      const e=events[next];
      const time=start+(cycle*ticks+e.tick)*sec;
      if (time>now+.12) break;
      if (time>=now-.04) {
        if (e.len) note(e.pitch,time,e.len*sec,e.instrument,e.velocity);
        else clickSound(time,e.accent);
      }
      next++;
    }
    drawPosition(absolute%ticks);
  }
  timer=setInterval(update,25);
  update();
}

function scoreRows() {
  const times=[...new Set([...offsets.notes,...offsets.chords])].sort((a,b)=>a-b);
  return times.map(t=>{
    const ni=offsets.notes.indexOf(t), ci=offsets.chords.indexOf(t);
    const n=state.notes[ni], c=state.chords[ci];
    const bar=beatsPerBar()*8;
    return [
      Math.floor(t/bar)+1,1+(t%bar)/(state.meter==='6/8'?4:8),
      c?chordName(c):'', c?voicing(c).map(pitchName).join('  '):'',c?c.beats:'',
      n?pitchName(shifted(n.pitch)):'',n?n.ticks/8:''
    ];
  });
}
function pdfPage(rows,page,pages) {
  const canvas=document.createElement('canvas');
  canvas.width=1240;
  canvas.height=1754;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';
  ctx.fillRect(0,0,1240,1754);
  ctx.fillStyle='#175848';
  ctx.font='bold 44px sans-serif';
  ctx.fillText(state.title || '未命名编曲',70,100,1100);
  ctx.font='24px sans-serif';
  const meta=[state.meter,state.bpm+' BPM','移调 '+state.shift+' 半音','和弦 '+instruments[state.accompaniment]+' / '+patterns[state.pattern],'旋律 '+instruments[state.instrument]];
  ctx.fillText(meta.join('    ·    '),70,160,1100);
  function drawRow(values,y) {
    const positions=[82,194,340,497,786,949,1080];
    values.forEach((v,i)=>ctx.fillText(String(v),positions[i],y, (positions[i+1]||1176)-positions[i]-8));
  }
  ctx.fillRect(70,198,1100,56);
  ctx.fillStyle='white';
  drawRow(['小节','起拍','和弦','构成音','时值','旋律','时值'],235);
  rows.forEach((row,i)=>{
    const y=254+i*44;
    ctx.fillStyle=i%2?'#fff':'#eef4ef';
    ctx.fillRect(70,y,1100,44);
    ctx.fillStyle='#183e35';
    drawRow(row,y+31);
  });
  ctx.font='21px sans-serif';
  ctx.fillText('时值以四分音符为 1 拍。起拍按拍号分母计算，空栏表示该轨在此处没有新音。',70,1622);
  ctx.fillText('编曲工坊    /    MUSIC ATELIER',70,1690);
  ctx.fillText((page+1)+' / '+pages,1070,1690);
  return canvas;
}
async function exportScore(mode) {
  if (!ticks) return toast('请先写入音符');
  $('pdf').disabled = $('share').disabled = true;
  try {
    const rows=scoreRows();
    const pages=Math.ceil(rows.length/30);
    const pdf=buildPdf(Array.from({length:pages},(_,i)=>pdfPage(rows.slice(i*30,i*30+30),i,pages)));
    const filename = (state.title.trim() || '双轨编排').replace(/[<>:"/\\|?*]/g,'_')+'.pdf';
    if (AndroidHost.available()) {
      await AndroidHost.exportPdf(new File([pdf],filename,{type:'application/pdf'}),mode);
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(pdf);
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }
  } catch (error) { toast('导出失败，'+error.message); }
  finally { $('pdf').disabled = $('share').disabled = false; }
}
function init() {
  load();
  for (const id of ['instrument','accompaniment','pattern']) {
    const options=id==='pattern'?patterns:instruments;
    for (const [value,label] of Object.entries(options)) $(id).add(new Option(label,value));
  }
  for (const beats of [1,2,3,4,6,8]) $('beats').add(new Option(beats+' 拍',beats));
  draft.beats=beatsPerBar();
  names.forEach((name,i)=>{
    const button=document.createElement('button');
    button.textContent=name===flats[i]?name:name+' / '+flats[i];
    button.onclick=()=>{ draft.root=i; renderChord(); preview(voicing(draft),state.accompaniment); };
    $('roots').append(button);
  });
  for (const [id,q] of Object.entries(qualities)) {
    const button=document.createElement('button');
    button.textContent=q.label+'和弦';
    button.value=id;
    button.onclick=()=>{ draft.quality=id; renderChord(); preview(voicing(draft),state.accompaniment); };
    $('qualities').append(button);
  }
  for (const id of ['inversion','register','beats']) {
    $(id).onchange=()=>{
      draft[id==='register'?'octave':id]=Number($(id).value);
      renderChord();
    };
  }
  $('preview').onclick=()=>preview(voicing(draft),state.accompaniment);
  $('applyChord').onclick=()=>enter({...draft});
  $('melodyTab').onclick=()=>select('notes');
  $('chordTab').onclick=()=>select('chords');
  $('listen').onchange=()=>{
    const resume=playing;
    pause();
    if (resume) play();
  };
  for (let i=-12;i<=12;i++) $('shift').add(new Option((i>0?'+':'')+i,i));
  for (const id of ['title','bpm','meter','instrument','accompaniment','pattern','volume','shift']) $(id).value = state[id];
  $('title').oninput = () => { state.title = $('title').value; save(); };
  $('volume').oninput = () => {
    state.volume = Number($('volume').value);
    if (master) master.gain.value = state.volume*.0065;
    save();
  };
  for (const id of ['bpm','meter','instrument','accompaniment','pattern','shift']) {
    $(id).onchange = () => {
      const resume = playing;
      pause();
      const value = $(id).value;
      if (id==='bpm') {
        state.bpm = Math.max(40,Math.min(240,Math.round(Number(value)||state.bpm)));
        $('bpm').value = state.bpm;
      } else state[id] = id==='shift'?Number(value):value;
      if (id==='meter' && selected<0) draft.beats=beatsPerBar();
      render();
      save();
      if (resume) play();
    };
  }
  for (const id of ['loop','click']) {
    press($(id),state[id]);
    $(id).onclick = () => {
      const resume = playing;
      pause();
      state[id] = !state[id];
      press($(id),state[id]);
      save();
      if (resume) play();
    };
  }
  labels.forEach((label,i) => {
    const button = document.createElement('button');
    button.textContent = label;
    button.title = label+'音符';
    button.onclick = () => setDuration(lengths[i],dotted);
    $('lengths').append(button);
  });
  $('dot').onclick = () => setDuration(base,!dotted);
  $('rest').onclick = () => enter({pitch:null,ticks:duration()});
  $('down').onclick = () => { octave--; renderKeys(); };
  $('up').onclick = () => { octave++; renderKeys(); };
  $('append').onclick = () => {
    select(lane);
    $('viewport').scrollLeft=totals[lane]*unit-$('viewport').clientWidth;
  };
  $('left').onclick = () => move(selected,selected-1);
  $('right').onclick = () => move(selected,selected+1);
  $('copy').onclick = () => edit(() => {
    items().splice(selected+1,0,{...items()[selected]});
    selected++;
  });
  $('remove').onclick = () => edit(() => { items().splice(selected,1); selected=-1; });
  $('clear').onclick = () => edit(() => { state[lane]=[]; selected=-1; });
  $('undo').onclick = () => {
    stop();
    selected=-1;
    const last=undoStack.pop();
    lane=last.lane;
    state[lane]=last.previous;
    render();
    save();
  };
  $('play').onclick = play;
  $('stop').onclick = () => { stop(); $('viewport').scrollLeft=0; };
  $('pdf').onclick = () => exportScore('save');
  $('share').hidden = !AndroidHost.available();
  $('share').onclick = () => exportScore('share');
  document.addEventListener('keydown',e => {
    if (e.code==='Space' && !e.repeat && !e.target.matches('input,select,button')) {
      e.preventDefault();
      play();
    }
  });
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) pause(); });
  window.addEventListener('resize',render);
  render();
  if (!$('toast').textContent.includes('失败')) save();
}
init();
