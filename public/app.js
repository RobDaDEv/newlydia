const $ = (s)=>document.querySelector(s);
const statusEl = $('#status'), startBtn = $('#startBtn'), stopBtn = $('#stopBtn'), muteBtn = $('#muteBtn');
const captionsEl = $('#captions'); const textInput = $('#textInput'); const sendBtn = $('#sendBtn');

const DEFAULT_AGENT_ID = "agent_9901k319scqeftdt2x9nb1ht8p6j";

let audioCtx, micStream, workletNode, micMuted=false;
let ws, playingQueue=[], isPlaying=false;

let renderer, scene, camera;
let bgTex, bgCanvas, bgCtx, bgCols, bgDrops;

const wave = document.getElementById('wave');
const waveCtx = wave.getContext('2d');

function setStatus(t){ statusEl.textContent = t; }
function addCaption(who, text){ if(!text) return; const d=document.createElement('div'); d.textContent=`${who}: ${text}`; captionsEl.appendChild(d); captionsEl.scrollTop=captionsEl.scrollHeight; }

const talkBtn = document.getElementById('talkBtn');
if(talkBtn){ talkBtn.addEventListener('click', e=>{ e.preventDefault(); document.getElementById('talk').scrollIntoView({behavior:'smooth'}); }); }

async function initAudio(){
  if(audioCtx) return;
  audioCtx = new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});
  try{ micStream = await navigator.mediaDevices.getUserMedia({audio:true}); }
  catch(e){ setStatus('Mic blocked. Enable permissions and reload.'); throw e; }
  const src = audioCtx.createMediaStreamSource(micStream);
  await audioCtx.audioWorklet.addModule('/mic-worklet.js');
  workletNode = new AudioWorkletNode(audioCtx,'mic-processor');
  src.connect(workletNode);
  workletNode.port.onmessage = (ev)=>{
    if(!ws || ws.readyState!==WebSocket.OPEN || micMuted) return;
    const ab = ev.data; const base64 = arrayBufferToBase64(ab);
    ws.send(JSON.stringify({ user_audio_chunk: base64 }));
  };
  setStatus('Microphone ready');
}

function arrayBufferToBase64(ab){ const b=new Uint8Array(ab); let s=''; for(let i=0;i<b.length;i++) s+=String.fromCharCode(b[i]); return btoa(s); }
function base64ToUint8(b64){ const bin=atob(b64); const out=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) out[i]=bin.charCodeAt(i); return out; }
function pcm16ToWav(pcmBytes, sr=16000){
  const buf=new ArrayBuffer(44+pcmBytes.length); const v=new DataView(buf);
  const w=(o,s)=>{ for(let i=0;i<s.length;i++) v.setUint8(o+i, s.charCodeAt(i)); };
  w(0,'RIFF'); v.setUint32(4,36+pcmBytes.length,true); w(8,'WAVE'); w(12,'fmt '); v.setUint32(16,16,true);
  v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,sr,true); v.setUint32(28,sr*2,true);
  v.setUint16(32,2,true); v.setUint16(34,16,true); w(36,'data'); v.setUint32(40, pcmBytes.length,true);
  new Uint8Array(buf,44).set(pcmBytes); return buf;
}
async function enqueueAndPlayWavBuffer(wav){
  const copy=wav.slice(0);
  const audioBuffer=await new Promise((res,rej)=>audioCtx.decodeAudioData(copy,res,rej));
  playingQueue.push(audioBuffer); if(!isPlaying) playNext();
}
function playNext(){
  if(!playingQueue.length){ isPlaying=false; return; }
  isPlaying=true;
  const buf=playingQueue.shift(); const src=audioCtx.createBufferSource(); src.buffer=buf;
  const analyser=audioCtx.createAnalyser(); analyser.fftSize=512;
  const data=new Uint8Array(analyser.frequencyBinCount);
  const gain=audioCtx.createGain(); gain.gain.value=1.0;
  src.connect(analyser); analyser.connect(gain); gain.connect(audioCtx.destination);

  const tick=()=>{
    analyser.getByteTimeDomainData(data);
    drawWave(data);
    if(isPlaying) requestAnimationFrame(tick);
  };
  tick();
  src.onended=()=>playNext();
  src.start();
}

function initThree(){
  const canvas=document.getElementById('canvas');
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false});
  resize();
  scene=new THREE.Scene();
  camera=new THREE.PerspectiveCamera(50, canvas.clientWidth/canvas.clientHeight, 0.1, 100); camera.position.set(0,0,3.1); scene.add(camera);

  // Matrix background only
  bgCanvas=document.createElement('canvas'); bgCanvas.width=1024; bgCanvas.height=1024; bgCtx=bgCanvas.getContext('2d');
  bgCols=Math.floor(bgCanvas.width/12); bgDrops=Array(bgCols).fill(0);
  bgTex=new THREE.CanvasTexture(bgCanvas); const bgMat=new THREE.MeshBasicMaterial({map:bgTex});
  const bgGeo=new THREE.PlaneGeometry(10,10); const bgMesh=new THREE.Mesh(bgGeo,bgMat); bgMesh.position.z=-1.5; scene.add(bgMesh);

  animate();
  window.addEventListener('resize', resize);
}

function resize(){
  const canvas=document.getElementById('canvas');
  const stage=document.querySelector('.stage');
  const rect=stage.getBoundingClientRect();
  canvas.width=rect.width; canvas.height=rect.height;
  if(renderer){ renderer.setSize(rect.width, rect.height, false); }
    // Set backing size for crisp lines based on CSS size
  const waveEl = document.getElementById('wave');
  if (waveEl){
    const r = waveEl.getBoundingClientRect();
    wave.width = Math.max(240, Math.floor(r.width));
    wave.height = Math.max(60, Math.floor(r.height));
  }
}


function drawMatrixBG(){
  const W=bgCanvas.width, H=bgCanvas.height;
  bgCtx.fillStyle='rgba(0,0,0,0.08)'; bgCtx.fillRect(0,0,W,H);
  bgCtx.fillStyle='#0f0'; bgCtx.font='bold 16px monospace';
  for(let i=0;i<bgDrops.length;i++){
    const t=String.fromCharCode(0x30A0+Math.random()*96);
    bgCtx.fillText(t, i*12, bgDrops[i]*16);
    if(bgDrops[i]*16>H && Math.random()>0.975) bgDrops[i]=0;
    bgDrops[i]++;
  }
  bgTex.needsUpdate=true;
}

function animate(){
  requestAnimationFrame(animate);
  drawMatrixBG();
  renderer.render(scene, camera);
}

function drawWave(byteTimeData){
  const W=wave.width, H=wave.height;
  waveCtx.clearRect(0,0,W,H);

  // Glow grid background
  waveCtx.fillStyle='rgba(0,20,0,0.3)';
  waveCtx.fillRect(0,0,W,H);
  waveCtx.strokeStyle='rgba(23,255,122,0.15)';
  waveCtx.lineWidth=1;
  for(let x=0; x<W; x+=20){ waveCtx.beginPath(); waveCtx.moveTo(x,0); waveCtx.lineTo(x,H); waveCtx.stroke(); }
  for(let y=0; y<H; y+=20){ waveCtx.beginPath(); waveCtx.moveTo(0,y); waveCtx.lineTo(W,y); waveCtx.stroke(); }

  // Neon waveform
  waveCtx.strokeStyle='#17ff7a';
  waveCtx.lineWidth=2;
  waveCtx.shadowColor='#17ff7a';
  waveCtx.shadowBlur=10;
  waveCtx.beginPath();
  const step = Math.max(1, Math.floor(byteTimeData.length / W));
  for(let x=0, i=0; x<W; x++, i+=step){
    const v=(byteTimeData[Math.min(i, byteTimeData.length-1)]-128)/128;
    const y=H/2 + v * (H/2 - 6);
    if(x===0) waveCtx.moveTo(x,y); else waveCtx.lineTo(x,y);
  }
  waveCtx.stroke();
}

// WebSocket
async function connect(agentId){
  setStatus('Requesting signed URL…');
  const r = await fetch(`/api/signed-url?agentId=${encodeURIComponent(agentId)}`);
  const j = await r.json();
  if(!r.ok){ setStatus('Failed: ' + (j.error||r.status)); return; }
  const signedUrl=j.signedUrl;
  setStatus('Connecting…');
  ws = new WebSocket(signedUrl);

  ws.onopen = ()=>{
    setStatus('Connected. Say something!');
    ws.send(JSON.stringify({
      type:"conversation_initiation_client_data",
      conversation_config_override:{ tts:{ audio_format:"pcm_16000" } }
    }));
  };
  ws.onmessage = async (evt)=>{
    let data; try{ data=JSON.parse(evt.data); }catch{ return; }
    if(data.type==='ping'){ ws.send(JSON.stringify({type:'pong', event_id:data.ping_event?.event_id})); return; }
    if(data.type==='user_transcript'){ addCaption('You', data.user_transcription_event?.user_transcript); return; }
    if(data.type==='agent_response'){ addCaption('Lydia', data.agent_response_event?.agent_response); return; }
    if(data.type==='audio'){
      const pcmBytes = base64ToUint8(data.audio_event.audio_base_64);
      const wav = pcm16ToWav(pcmBytes, 16000);
      await enqueueAndPlayWavBuffer(wav);
      return;
    }
  };
  ws.onclose = (ev)=>{ setStatus('Disconnected (code '+ev.code+')'); };
  ws.onerror = ()=>{ setStatus('WebSocket error'); };
}

// Controls
startBtn.onclick = async ()=>{
  try{
    await initAudio();
    await connect(DEFAULT_AGENT_ID);
    startBtn.disabled=true; stopBtn.disabled=false; muteBtn.disabled=false;
  }catch(e){ console.error(e); setStatus('Failed to start: '+e.message); }
};
stopBtn.onclick = ()=>{
  try{
    if(ws && ws.readyState===WebSocket.OPEN) ws.close();
    if(micStream) micStream.getTracks().forEach(t=>t.stop());
    startBtn.disabled=false; stopBtn.disabled=true; muteBtn.disabled=true;
    setStatus('Stopped');
  }catch(e){ console.error(e); }
};
muteBtn.onclick = ()=>{ micMuted=!micMuted; muteBtn.textContent = micMuted ? 'Unmute' : 'Mute'; setStatus(micMuted?'Mic muted':'Mic live'); };

const beepBtn = document.getElementById('beepBtn');
if(beepBtn){ beepBtn.onclick = async ()=>{
  if(!audioCtx) await initAudio();
  const o = audioCtx.createOscillator(); const g=audioCtx.createGain();
  g.gain.setValueAtTime(0.05, audioCtx.currentTime);
  o.connect(g).connect(audioCtx.destination); o.frequency.value=880; o.start(); o.stop(audioCtx.currentTime+0.25);
};}

function sendTextMessage(){
  const text=(textInput?.value||'').trim();
  if(!text || !ws || ws.readyState!==WebSocket.OPEN) return;
  ws.send(JSON.stringify({type:"input_text", text}));
  addCaption('You', text); textInput.value='';
}
if(sendBtn) sendBtn.onclick = sendTextMessage;
if(textInput){ textInput.addEventListener('keydown', e=>{ if(e.key==='Enter'){ e.preventDefault(); sendTextMessage(); } }); }

initThree();
setStatus('Press Start to talk to Lydia.');
