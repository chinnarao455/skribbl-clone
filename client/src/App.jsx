import React, { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import CanvasBoard from "./components/CanvasBoard.jsx";

const SOCKET_URL = import.meta.env.VITE_SERVER_URL || (import.meta.env.DEV ? `${window.location.protocol}//${window.location.hostname}:4000` : window.location.origin);
const AVATARS = ["🧑","👩","👨","🧙","🦊","🐼","🐸","🐯","🐵","🐱"];
const socket = io(SOCKET_URL, { autoConnect: false, reconnection: true, reconnectionAttempts: 10, timeout: 10000 });

function App() {
  const [screen, setScreen] = useState("home");
  const [name, setName] = useState(localStorage.getItem("skribbl-name") || "");
  const [avatar, setAvatar] = useState("🧑");
  const [settings, setSettings] = useState({ maxPlayers: 8, rounds: 3, drawTime: 80, wordCount: 3, hints: 2, wordMode: "normal", isPrivate: false, categories: ["Animals","Objects","Food","Nature","Actions"] });
  const [roomId, setRoomId] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [room, setRoom] = useState(null);
  const [me, setMe] = useState(null);
  const [error, setError] = useState("");
  const [chat, setChat] = useState([]);
  const [message, setMessage] = useState("");
  const [guess, setGuess] = useState("");
  const [tool, setTool] = useState("pen");
  const [color, setColor] = useState("#222222");
  const [size, setSize] = useState(5);
  const [wordChoices, setWordChoices] = useState([]);
  const [word, setWord] = useState("");
  const [hint, setHint] = useState("");
  const [remaining, setRemaining] = useState(null);
  const [roundEnd, setRoundEnd] = useState(null);
  const [gameOver, setGameOver] = useState(null);
  const [customWords, setCustomWords] = useState("");
  const [replay, setReplay] = useState(false);
  const [replayStrokes, setReplayStrokes] = useState([]);
  const chatEnd = useRef(null);
  const isDrawer = room?.drawer?.id === socket.id;
  const phase = room?.phase || "lobby";
  const myPlayer = room?.players?.find(p => p.id === socket.id);
  const canDraw = phase === "drawing" && isDrawer && !replay;

  useEffect(() => {
    socket.connect();
    const onState = state => {
      setScreen(state.phase === "lobby" ? "lobby" : "game");
      setRoom(state); setRoomId(state.roomId); setMe(state.players?.find(p => p.id === socket.id) || null);
      setHint(state.hint || "");
      if (state.remaining != null) setRemaining(state.remaining);
      if (state.word !== undefined) setWord(state.word || "");
      setWordChoices(state.wordOptions || []);
      if (state.phase === "lobby") { setRoundEnd(null); setGameOver(null); }
    };
    const onErr = e => setError(e.message || "Something went wrong.");
    const onConnectError = e => setError(`Cannot connect to game server at ${SOCKET_URL}. Check that the server is running on port 4000. (${e.message})`);
    const onConnect = () => setError("");
    const onPlayers = data => setRoom(r => r ? { ...r, players: data.players, leaderboard: data.leaderboard } : r);
    const onJoined = () => { setScreen("lobby"); setError(""); };
    const onChat = item => setChat(c => [...c.slice(-99), { ...item, id: Date.now()+Math.random() }]);
    const onRound = data => {
      setRoundEnd(null); setGameOver(null); setWordChoices(data.wordOptions || []);
      setWord(""); setRemaining(data.drawTime || room?.settings?.drawTime || 80); setHint("");
      setReplay(false); setReplayStrokes([]);
    };
    const onWord = data => { setHint(data.hint || ""); };
    const onHint = data => setHint(data.hint);
    const onEnd = data => { setRoundEnd(data); setWord(data.word); };
    const onOver = data => { setGameOver(data); setScreen("game"); };
    const onDraw = data => {
      setRoom(r => {
        if (!r) return r;
        let strokes = [...(r.strokes || [])];
        if (data.action === "start") strokes.push(data.stroke);
        if (data.action === "move") strokes = strokes.map(s => s.id === data.strokeId ? { ...s, points: [...s.points, data.point] } : s);
        return { ...r, strokes };
      });
    };
    const onCanvas = data => setRoom(r => r ? { ...r, strokes: data.strokes || [] } : r);
    const onGuess = data => { if (data.correct) setChat(c => [...c, { system: true, text: `${data.playerName} scored ${data.points} points!`, id: Date.now() }]); };
    const onKick = data => { setError(data.message); leaveLocal(); };
    socket.on("connect", onConnect); socket.on("connect_error", onConnectError); socket.on("joined_room", onJoined);
    socket.on("room_state", onState); socket.on("players_update", onPlayers);
    socket.on("app_error", onErr); socket.on("chat_message", onChat); socket.on("round_start", onRound);
    socket.on("word_chosen", onWord); socket.on("hint_update", onHint); socket.on("round_end", onEnd);
    socket.on("game_over", onOver); socket.on("draw_data", onDraw); socket.on("canvas_state", onCanvas); socket.on("guess_result", onGuess); socket.on("kicked", onKick);
    return () => {
      socket.off("connect", onConnect); socket.off("connect_error", onConnectError); socket.off("joined_room", onJoined);
      socket.off("room_state", onState); socket.off("players_update", onPlayers); socket.off("app_error", onErr); socket.off("chat_message", onChat);
      socket.off("round_start", onRound); socket.off("word_chosen", onWord); socket.off("hint_update", onHint);
      socket.off("round_end", onEnd); socket.off("game_over", onOver); socket.off("draw_data", onDraw);
      socket.off("canvas_state", onCanvas); socket.off("guess_result", onGuess); socket.off("kicked", onKick);
      socket.disconnect();
    };
  }, []);

  useEffect(() => {
    if (remaining == null || phase !== "drawing") return;
    const timer = setInterval(() => setRemaining(v => Math.max(0, (v ?? 0)-1)), 1000);
    return () => clearInterval(timer);
  }, [phase, room?.round, remaining == null]);

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [chat]);

  function leaveLocal() {
    setRoom(null); setMe(null); setScreen("home"); setRoomId(""); setChat([]); setWord(""); setWordChoices([]);
  }
  function leaveRoom() {
    if (socket.connected && room) socket.emit("leave_room");
    leaveLocal();
  }
  function enterName() {
    if (!name.trim()) return setError("Please enter your player name.");
    localStorage.setItem("skribbl-name", name.trim()); setError(""); return true;
  }
  function createRoom(e) {
    e?.preventDefault(); if (!enterName()) return;
    if (!socket.connected) return setError("Connecting to the game server. Please wait a moment and try again.");
    socket.once("room_created", data => { setRoomId(data.roomId); setInviteCode(data.inviteCode); setScreen("lobby"); setError(""); });
    socket.emit("create_room", { hostName: name, settings: { ...settings, avatar } });
  }
  function joinRoom(e, spectator = false) {
    e?.preventDefault(); if (!enterName()) return;
    if (!socket.connected) return setError("Connecting to the game server. Please wait a moment and try again.");
    setError("");
    socket.emit("join_room", { roomId: roomId.trim().toUpperCase(), playerName: name, avatar, inviteCode: inviteCode || roomId.trim().toUpperCase(), spectator });
  }
  function sendChat(e) {
    e.preventDefault(); if (!message.trim()) return;
    socket.emit("chat", { text: message }); setMessage("");
  }
  function sendGuess(e) {
    e.preventDefault(); if (!guess.trim()) return;
    socket.emit("guess", { text: guess }); setGuess("");
  }
  function drawStart(p) { if (socket.connected) socket.emit("draw_start", { ...p, color, size, tool }); }
  function copyInvite() {
    const url = `${window.location.origin}/?room=${roomId}&invite=${inviteCode}`;
    navigator.clipboard?.writeText(url).then(() => setError("Invite link copied!")).catch(() => setError(url));
  }
  function openReplay() {
    const strokes = room?.strokes || []; setReplayStrokes(strokes); setReplay(true);
    let i = 0; setReplayStrokes([]);
    const interval = setInterval(() => {
      i++; setReplayStrokes(strokes.slice(0, i));
      if (i >= strokes.length) clearInterval(interval);
    }, 450);
  }
  const colors = ["#222222","#e53935","#fb8c00","#fdd835","#43a047","#00acc1","#1e88e5","#3949ab","#8e24aa","#ec407a","#ffffff"];
  const players = room?.players || [];
  const drawerName = room?.drawer?.name || "Waiting";
  const leaderboard = room?.leaderboard || [...players].sort((a,b) => b.score-a.score);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("room")) { setRoomId(params.get("room")); setInviteCode(params.get("invite") || ""); setScreen("join"); }
  }, []);

  return <div className="app-shell">
    <header className="topbar"><button className="brand" onClick={() => { leaveRoom(); setError(""); }}>🎨 <span>Skribbl<span className="brand-accent">Party</span></span></button><div className="top-actions"><span className="online-dot"/> Live multiplayer <span className="top-divider">|</span><span className="muted">Draw • Guess • Win</span></div></header>
    {error && <div className="toast" onClick={() => setError("")}>{error} <b>×</b></div>}
    {screen === "home" && <main className="home">
      <div className="hero"><div className="hero-pill">✦ REAL-TIME MULTIPLAYER</div><h1>Draw it. Guess it.<br/><span>Own the leaderboard.</span></h1><p>Grab your friends and turn questionable drawings into legendary guesses.</p>
        <div className="name-card"><label>Your nickname</label><div className="name-row"><input value={name} onChange={e=>setName(e.target.value)} maxLength="18" placeholder="Enter your name" onKeyDown={e=>e.key==="Enter"&&setScreen("create")}/><select value={avatar} onChange={e=>setAvatar(e.target.value)}>{AVATARS.map(a=><option key={a}>{a}</option>)}</select></div>
          <div className="home-buttons"><button className="primary" onClick={()=>{if(enterName())setScreen("create")}}>＋ Create a room</button><button className="secondary" onClick={()=>{if(enterName())setScreen("join")}}>Join with code</button></div>
        </div>
      </div>
      <div className="feature-row"><div><b>🎨 Live canvas</b><span>Every stroke, instantly synced</span></div><div><b>⚡ Fast rounds</b><span>Beat the clock and score big</span></div><div><b>🏆 Friendly rivalry</b><span>Climb the leaderboard</span></div></div>
    </main>}
    {screen === "create" && <main className="panel-page"><section className="panel"><button className="back" onClick={()=>setScreen("home")}>← Back</button><h2>Create your room</h2><p className="muted">Set the rules. Invite your crew.</p>
      <form onSubmit={createRoom} className="settings-grid">
        <label>Max players <select value={settings.maxPlayers} onChange={e=>setSettings({...settings,maxPlayers:+e.target.value})}>{[2,4,6,8,10,12,16,20].map(n=><option key={n}>{n}</option>)}</select></label>
        <label>Rounds <select value={settings.rounds} onChange={e=>setSettings({...settings,rounds:+e.target.value})}>{[2,3,4,5,6,7,8,9,10].map(n=><option key={n}>{n}</option>)}</select></label>
        <label>Draw time <select value={settings.drawTime} onChange={e=>setSettings({...settings,drawTime:+e.target.value})}>{[15,30,45,60,80,100,120,180,240].map(n=><option key={n} value={n}>{n} seconds</option>)}</select></label>
        <label>Word choices <select value={settings.wordCount} onChange={e=>setSettings({...settings,wordCount:+e.target.value})}>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label>
        <label>Hints <select value={settings.hints} onChange={e=>setSettings({...settings,hints:+e.target.value})}>{[0,1,2,3,4,5].map(n=><option key={n}>{n===0?"Disabled":n}</option>)}</select></label>
        <label>Word mode <select value={settings.wordMode} onChange={e=>setSettings({...settings,wordMode:e.target.value})}><option value="normal">Normal</option><option value="hidden">Hidden</option><option value="combination">Combination</option></select></label>
        <label className="check-label"><input type="checkbox" checked={settings.isPrivate} onChange={e=>setSettings({...settings,isPrivate:e.target.checked})}/> Private room (invite only)</label>
        <div className="full"><label>Word categories</label><div className="chips">{["Animals","Objects","Food","Nature","Actions"].map(c=><button type="button" className={settings.categories.includes(c)?"chip selected":"chip"} onClick={()=>setSettings(s=>({...s,categories:s.categories.includes(c)?s.categories.filter(x=>x!==c):[...s.categories,c]}))} key={c}>{c}</button>)}</div></div>
        <button className="primary full" type="submit">Create room →</button>
      </form>
    </section></main>}
    {screen === "join" && <main className="panel-page"><section className="panel"><button className="back" onClick={()=>setScreen("home")}>← Back</button><h2>Join a room</h2><p className="muted">Enter the room code shared by your friend.</p><form onSubmit={e=>joinRoom(e)}><label>Room code<input value={roomId} onChange={e=>setRoomId(e.target.value.toUpperCase())} placeholder="e.g. 4K8P2Q" required/></label><label>Invite code <span className="muted">(private rooms)</span><input value={inviteCode} onChange={e=>setInviteCode(e.target.value.toUpperCase())} placeholder="Invite code or room code"/></label><button className="primary full">Join room →</button><button type="button" className="secondary full" onClick={e=>joinRoom(e,true)}>Join as spectator</button></form></section></main>}
    {(screen === "lobby" || screen === "game") && room && <main className="game-layout">
      <section className="game-main">
        <div className="room-bar"><div><span className="eyebrow">ROOM CODE</span><b>{roomId}</b></div><button className="secondary small" onClick={copyInvite}>🔗 Copy invite</button><button className="ghost small" onClick={leaveRoom}>Leave</button></div>
        {phase === "lobby" ? <div className="lobby-card"><div className="section-heading"><div><span className="eyebrow">THE HANGOUT</span><h2>Waiting for players</h2></div><span className="count-pill">{players.length}/{room.settings.maxPlayers} players</span></div>
          <div className="player-grid">{players.map(p=><div className="player-tile" key={p.id}><span className="avatar">{p.avatar}</span><b>{p.name}{p.id===room.hostId?" 👑":""}</b><small>{p.isSpectator?"Spectator":p.ready?"Ready":"Not ready"}</small>{p.id===socket.id?"":room.hostId===socket.id?<button className="tiny-danger" onClick={()=>socket.emit("kick_player",{playerId:p.id})}>Kick</button>:null}</div>)}</div>
          <div className="lobby-footer"><p className="muted">Ready up and wait for the host to start.</p><button className={myPlayer?.ready?"secondary":"primary"} onClick={()=>socket.emit("set_ready",{ready:!myPlayer?.ready})}>{myPlayer?.ready?"✓ Ready":"I'm ready"}</button>{room.hostId===socket.id&&<button className="primary" onClick={()=>socket.emit("start_game")}>Start game →</button>}</div>
          {room.hostId===socket.id&&<div className="custom-words"><label>Custom words <span className="muted">(comma separated)</span></label><div className="inline-form"><input value={customWords} onChange={e=>setCustomWords(e.target.value)} placeholder="rocket, keyboard, beach..."/><button className="secondary" onClick={()=>socket.emit("custom_words",{words:customWords.split(",")})}>Save words</button></div></div>}
          <p className="room-settings-summary">⚙ {room.settings.rounds} rounds · {room.settings.drawTime}s draw time · {room.settings.wordCount} word choices · {room.settings.hints} hints</p>
        </div> : <div className="play-area">
          <div className="game-status"><div><span className="eyebrow">ROUND {room.round} / {room.totalRounds}</span><b>{isDrawer?"Your turn to draw":`${drawerName} is drawing`}</b></div><div className="timer">{remaining ?? room.settings.drawTime}s</div></div>
          <div className="word-banner">{isDrawer ? word ? <>Your word: <strong>{word}</strong></> : "Choose a word to draw" : <>Guess the word: <strong>{hint || "_ _ _ _ _"}</strong></>}</div>
          {wordChoices.length>0&&isDrawer&&phase==="choosing"&&<div className="word-choices">{wordChoices.map(w=><button key={w} onClick={()=>{setWord(w);setWordChoices([]);socket.emit("word_chosen",{word:w})}}>{w}</button>)}</div>}
          <div className="canvas-wrap"><CanvasBoard strokes={replay?replayStrokes:(room.strokes||[])} disabled={!canDraw} onStart={drawStart} onMove={p=>{if(socket.connected)socket.emit("draw_move",p)}} onEnd={()=>{if(socket.connected)socket.emit("draw_end")}}/>{replay&&<button className="replay-close" onClick={()=>setReplay(false)}>Close replay</button>}</div>
          {canDraw&&<div className="toolbar"><div className="tool-buttons"><button className={tool==="pen"?"tool active":"tool"} onClick={()=>setTool("pen")}>✎ Pen</button><button className={tool==="eraser"?"tool active":"tool"} onClick={()=>setTool("eraser")}>▱ Eraser</button><button className="tool" onClick={()=>socket.emit("draw_undo")}>↶ Undo</button><button className="tool" onClick={()=>socket.emit("canvas_clear")}>⌫ Clear</button></div><div className="colors">{colors.map(c=><button key={c} title={c} className={color===c?"color-dot chosen":"color-dot"} style={{background:c}} onClick={()=>{setColor(c);setTool("pen")}}/>)}</div><label className="brush-size">Size <input type="range" min="2" max="24" value={size} onChange={e=>setSize(+e.target.value)}/></label></div>}
          {phase==="round_end"&&roundEnd&&<div className="round-overlay"><div className="overlay-card"><span className="eyebrow">ROUND COMPLETE</span><h2>The word was <span>{roundEnd.word}</span></h2><p>Get ready for the next drawer…</p><div className="mini-scores">{roundEnd.scores?.slice(0,5).map(p=><span key={p.id}>{p.avatar} {p.name}: <b>{p.score}</b></span>)}</div></div></div>}
          {phase==="game_over"&&gameOver&&<div className="round-overlay"><div className="overlay-card"><span className="eyebrow">GAME OVER</span><h2>🏆 {gameOver.winner?.name||"No winner"} wins!</h2><div className="mini-scores">{gameOver.leaderboard?.map((p,i)=><span key={p.id}>#{i+1} {p.avatar} {p.name}: <b>{p.score}</b></span>)}</div><button className="primary" onClick={leaveRoom}>Back to home</button></div></div>}
        </div>}
      </section>
      <aside className="sidebar">
        <div className="side-card"><div className="side-title"><h3>🏆 Leaderboard</h3><span className="eyebrow">SCORES</span></div>{leaderboard.map((p,i)=><div className="score-row" key={p.id}><span className="rank">{i+1}</span><span>{p.avatar}</span><b>{p.name}</b><strong>{p.score}</strong>{room.hostId!==socket.id&&p.id!==socket.id&&<button title="Vote to kick" className="vote-btn" onClick={()=>socket.emit("vote_kick",{playerId:p.id})}>⚑</button>}</div>)}</div>
        <div className="side-card chat-card"><div className="side-title"><h3>💬 Chat</h3><span className="eyebrow">LIVE</span></div><div className="chat-messages">{chat.map(m=><div key={m.id} className={m.system?"chat-system":"chat-line"}>{m.system?<em>{m.text}</em>:<><b>{m.playerName||"Player"}:</b> {m.text}</>}</div>)}<div ref={chatEnd}/></div>
          {phase==="drawing"&&!isDrawer&&!myPlayer?.isSpectator?<form className="chat-form" onSubmit={sendGuess}><input value={guess} onChange={e=>setGuess(e.target.value)} placeholder="Type your guess…" maxLength="100"/><button className="primary">Guess</button></form>:<form className="chat-form" onSubmit={sendChat}><input value={message} onChange={e=>setMessage(e.target.value)} placeholder="Send a message…" maxLength="180"/><button className="primary">Send</button></form>}
        </div>
        {phase==="round_end"&&<button className="secondary full" onClick={openReplay}>▶ Replay last drawing</button>}
        <div className="side-tip">💡 <span>Tip: Think outside the box. The simplest doodles can be the hardest to guess!</span></div>
      </aside>
    </main>}
    <footer className="footer">Skribbl Party <span>•</span> Made for creative minds</footer>
  </div>;
}
export default App;
