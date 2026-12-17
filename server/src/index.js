import express from "express";
import http from "http";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { Server } from "socket.io";
import { Room } from "./game/Room.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json());
app.get("/api/health", (_, res) => res.json({ ok: true, service: "skribbl-clone" }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true, methods: ["GET", "POST"] } });
const rooms = new Map();
const socketRoom = new Map();

const roomOf = socket => rooms.get(socketRoom.get(socket.id));
const emitState = room => {
  for (const p of room.players.values()) io.to(p.id).emit("room_state", room.safeState(p.id));
};
const broadcastLobby = room => {
  io.to(room.id).emit("players_update", { players: room.publicPlayers(), leaderboard: room.leaderboard() });
  emitState(room);
};
const errorTo = (socket, message) => socket.emit("app_error", { message });
const stopTimers = game => { clearInterval(game.timer); clearInterval(game.hintTimer); game.timer = null; game.hintTimer = null; };

function endRound(room) {
  const g = room.game;
  if (!["drawing", "choosing"].includes(g.phase)) return;
  stopTimers(g);
  g.phase = "round_end";
  io.to(room.id).emit("round_end", {
    word: g.word || "No word selected", scores: room.leaderboard(),
    nextDrawer: room.publicPlayers().find(p => p.id === room.game.players[(room.game.drawerIndex + 1) % room.game.players.length]?.id)?.name
  });
  emitState(room);
  setTimeout(() => {
    if (!rooms.has(room.id) || room.game.phase !== "round_end") return;
    if (!room.nextRound()) {
      room.game.phase = "game_over";
      const leaderboard = room.leaderboard();
      io.to(room.id).emit("game_over", { winner: leaderboard[0] || null, leaderboard });
      emitState(room);
      return;
    }
    const drawer = room.game.drawer;
    io.to(room.id).emit("round_start", {
      drawer: { id: drawer.id, name: drawer.name }, round: room.game.round,
      wordOptions: undefined, drawTime: room.settings.drawTime
    });
    io.to(drawer.id).emit("round_start", {
      drawer: { id: drawer.id, name: drawer.name }, round: room.game.round,
      wordOptions: room.game.wordOptions, drawTime: room.settings.drawTime
    });
    emitState(room);
  }, 3500);
}
function startDrawing(room, word) {
  const g = room.game;
  if (g.phase !== "choosing" || !g.wordOptions.includes(word)) return false;
  g.word = word;
  g.phase = "drawing";
  g.startedAt = Date.now();
  io.to(room.id).emit("word_chosen", { drawerId: g.drawer.id, hint: room.hint() });
  emitState(room);
  g.timer = setTimeout(() => endRound(room), room.settings.drawTime * 1000);
  if (room.settings.hints > 0) {
    const interval = Math.max(10000, room.settings.drawTime * 1000 / (room.settings.hints + 1));
    g.hintTimer = setInterval(() => {
      if (g.phase !== "drawing") return;
      g.hintsShown++;
      io.to(room.id).emit("hint_update", { hint: room.hint() });
      if (g.hintsShown >= room.settings.hints) clearInterval(g.hintTimer);
    }, interval);
  }
  return true;
}
function startGame(room) {
  if (room.players.size < 2) throw new Error("At least two players are required.");
  room.players.forEach(p => { if (!p.isSpectator) p.score = 0; });
  room.game.round = 0;
  room.game.drawerIndex = -1;
  if (!room.nextRound()) throw new Error("Unable to start game.");
  const drawer = room.game.drawer;
  io.to(room.id).emit("round_start", { drawer: { id: drawer.id, name: drawer.name }, round: room.game.round, drawTime: room.settings.drawTime });
  io.to(drawer.id).emit("round_start", { drawer: { id: drawer.id, name: drawer.name }, round: room.game.round, wordOptions: room.game.wordOptions, drawTime: room.settings.drawTime });
  emitState(room);
}
io.on("connection", socket => {
  socket.on("create_room", ({ hostName, settings }) => {
    try {
      const room = new Room(socket.id, hostName, settings || {});
      rooms.set(room.id, room); socket.join(room.id); socketRoom.set(socket.id, room.id);
      socket.emit("room_created", { roomId: room.id, inviteCode: room.inviteCode });
      broadcastLobby(room);
    } catch (e) { errorTo(socket, e.message); }
  });
  socket.on("join_room", ({ roomId, playerName, avatar, spectator = false, inviteCode }) => {
    try {
      const room = rooms.get(String(roomId || "").toUpperCase());
      if (!room) throw new Error("Room not found. Check the room code.");
      if (room.isPrivate && inviteCode !== room.inviteCode && inviteCode !== room.id) throw new Error("This is a private room. Use its invite link.");
      if (room.game.phase !== "lobby" && !spectator) throw new Error("Game already started. Join as spectator instead.");
      if (room.players.size >= room.settings.maxPlayers && !spectator) throw new Error("Room is full.");
      const player = room.addPlayer(socket.id, playerName, avatar);
      player.isSpectator = !!spectator;
      socket.join(room.id); socketRoom.set(socket.id, room.id);
      socket.emit("joined_room", { roomId: room.id });
      socket.emit("chat_message", { system: true, text: `${player.name} joined the room.` });
      broadcastLobby(room);
    } catch (e) { errorTo(socket, e.message); }
  });
  socket.on("leave_room", () => {
    const room = roomOf(socket);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (player) {
      const wasDrawer = room.game.drawer?.id === socket.id;
      room.players.delete(socket.id);
      socketRoom.delete(socket.id);
      socket.leave(room.id);
      if (room.hostId === socket.id) room.hostId = [...room.players.keys()][0] || null;
      io.to(room.id).emit("chat_message", { system: true, text: `${player.name} left the room.` });
      if (!room.players.size) {
        stopTimers(room.game);
        rooms.delete(room.id);
      } else {
        broadcastLobby(room);
        if (room.game.phase === "drawing" && wasDrawer) endRound(room);
      }
    }
  });
  socket.on("set_ready", ({ ready }) => {
    const room = roomOf(socket); const p = room?.players.get(socket.id);
    if (!p || room.game.phase !== "lobby" || p.isSpectator) return;
    p.ready = !!ready; broadcastLobby(room);
  });
  socket.on("start_game", () => {
    const room = roomOf(socket);
    if (!room || room.hostId !== socket.id) return errorTo(socket, "Only the host can start the game.");
    try { startGame(room); } catch (e) { errorTo(socket, e.message); }
  });
  socket.on("word_chosen", ({ word }) => {
    const room = roomOf(socket);
    if (!room || room.game.drawer?.id !== socket.id) return;
    if (!startDrawing(room, String(word || ""))) errorTo(socket, "Invalid word selection.");
  });
  socket.on("draw_start", data => {
    const room = roomOf(socket); if (!room || room.game.phase !== "drawing" || room.game.drawer?.id !== socket.id) return;
    const stroke = { id: `${Date.now()}-${Math.random()}`, color: data.color, size: data.size, tool: data.tool || "pen", points: [{ x: data.x, y: data.y }] };
    room.game.strokes.push(stroke); io.to(room.id).emit("draw_data", { action: "start", stroke });
  });
  socket.on("draw_move", data => {
    const room = roomOf(socket); if (!room || room.game.phase !== "drawing" || room.game.drawer?.id !== socket.id) return;
    const stroke = room.game.strokes.at(-1); if (!stroke) return;
    stroke.points.push({ x: data.x, y: data.y });
    io.to(room.id).emit("draw_data", { action: "move", strokeId: stroke.id, point: { x: data.x, y: data.y } });
  });
  socket.on("draw_end", () => {
    const room = roomOf(socket); if (room && room.game.drawer?.id === socket.id) io.to(room.id).emit("draw_data", { action: "end" });
  });
  socket.on("draw_undo", () => {
    const room = roomOf(socket); if (!room || room.game.drawer?.id !== socket.id || room.game.phase !== "drawing") return;
    room.game.strokes.pop(); io.to(room.id).emit("canvas_state", { strokes: room.game.strokes });
  });
  socket.on("canvas_clear", () => {
    const room = roomOf(socket); if (!room || room.game.drawer?.id !== socket.id || room.game.phase !== "drawing") return;
    room.game.strokes = []; io.to(room.id).emit("canvas_state", { strokes: [] });
  });
  socket.on("guess", ({ text }) => {
    const room = roomOf(socket); const p = room?.players.get(socket.id);
    if (!room || !p || room.game.phase !== "drawing" || p.isSpectator || p.id === room.game.drawer?.id || p.guessed) return;
    const guess = String(text || "").trim().slice(0, 100);
    if (!guess) return;
    const correct = guess.toLocaleLowerCase() === room.game.word.toLocaleLowerCase();
    if (correct) {
      p.guessed = true; room.game.guessedPlayers.add(p.id);
      const elapsed = Math.floor((Date.now() - room.game.startedAt) / 1000);
      const points = Math.max(50, 100 + (room.settings.drawTime - elapsed));
      p.score += points;
      const drawer = room.game.drawer; if (drawer) drawer.score += 25;
      io.to(room.id).emit("guess_result", { correct: true, playerId: p.id, playerName: p.name, points });
      io.to(room.id).emit("chat_message", { system: true, text: `${p.name} guessed the word!` });
      broadcastLobby(room);
      if (room.game.guessedPlayers.size >= room.game.eligibleGuessers.length) endRound(room);
    } else {
      socket.emit("guess_result", { correct: false, playerId: p.id });
      io.to(room.id).emit("chat_message", { playerId: p.id, playerName: p.name, text: guess });
    }
  });
  socket.on("chat", ({ text }) => {
    const room = roomOf(socket); const p = room?.players.get(socket.id);
    const msg = String(text || "").trim().slice(0, 180);
    if (!room || !p || !msg || room.game.phase === "drawing" && p.id === room.game.drawer?.id) return;
    io.to(room.id).emit("chat_message", { playerId: p.id, playerName: p.name, text: msg });
  });
  socket.on("custom_words", ({ words }) => {
    const room = roomOf(socket);
    if (!room || room.hostId !== socket.id || room.game.phase !== "lobby") return;
    room.customWords = (Array.isArray(words) ? words : []).map(w => String(w).trim().toLowerCase()).filter(w => w.length > 1 && w.length < 30).slice(0, 100);
    socket.emit("custom_words_saved", { count: room.customWords.length });
  });
  socket.on("kick_player", ({ playerId }) => {
    const room = roomOf(socket);
    if (!room || room.hostId !== socket.id || playerId === socket.id) return;
    const target = room.players.get(playerId); if (!target) return;
    room.banned.add(playerId); io.to(playerId).emit("kicked", { message: "You were removed by the host." });
    io.sockets.sockets.get(playerId)?.leave(room.id); room.players.delete(playerId); socketRoom.delete(playerId);
    broadcastLobby(room);
  });
  socket.on("vote_kick", ({ playerId }) => {
    const room = roomOf(socket); if (!room || !room.players.has(playerId) || playerId === socket.id) return;
    const votes = room.votes.get(playerId) || new Set(); votes.add(socket.id); room.votes.set(playerId, votes);
    const active = [...room.players.values()].filter(p => !p.isSpectator).length;
    if (votes.size >= Math.ceil(active * .6)) {
      room.banned.add(playerId); io.to(playerId).emit("kicked", { message: "You were removed by vote." });
      io.sockets.sockets.get(playerId)?.leave(room.id); room.players.delete(playerId); socketRoom.delete(playerId);
      broadcastLobby(room);
    } else io.to(room.id).emit("chat_message", { system: true, text: `Vote to remove received (${votes.size}/${Math.ceil(active*.6)}).` });
  });
  socket.on("disconnect", () => {
    const room = roomOf(socket); if (!room) return;
    const player = room.players.get(socket.id);
    if (player) {
      room.players.delete(socket.id);
      if (room.hostId === socket.id) room.hostId = room.players.keys().next().value || null;
      socketRoom.delete(socket.id);
      if (!room.players.size) { stopTimers(room.game); rooms.delete(room.id); }
      else {
        io.to(room.id).emit("chat_message", { system: true, text: `${player.name} left the room.` });
        broadcastLobby(room);
        if (room.game.phase === "drawing" && room.game.drawer?.id === socket.id) endRound(room);
      }
    }
  });
});

const clientDist = path.resolve(__dirname, "../../client/dist");
app.use(express.static(clientDist));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(clientDist, "index.html"), err => { if (err) res.status(404).send("Build the client with npm run build."); });
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => console.log(`Skribbl server listening on ${PORT}`));
