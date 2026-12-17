const WORDS = {
  Animals: ["elephant", "giraffe", "penguin", "butterfly", "kangaroo", "dolphin", "turtle", "octopus", "panda", "crocodile"],
  Objects: ["umbrella", "bicycle", "lighthouse", "backpack", "toothbrush", "telephone", "airplane", "camera", "guitar", "clock"],
  Food: ["pizza", "watermelon", "sandwich", "pancakes", "ice cream", "hamburger", "pineapple", "popcorn", "carrot", "donut"],
  Nature: ["volcano", "rainbow", "mountain", "waterfall", "sunflower", "lightning", "desert", "ocean", "forest", "moon"],
  Actions: ["swimming", "dancing", "sleeping", "skateboarding", "painting", "cooking", "running", "fishing", "singing", "reading"]
};

const id = () => Math.random().toString(36).slice(2, 9).toUpperCase();
const pick = (arr, n) => [...arr].sort(() => Math.random() - .5).slice(0, n);

export class Player {
  constructor(socketId, name, avatar) {
    this.id = socketId;
    this.name = String(name || "Player").trim().slice(0, 18) || "Player";
    this.avatar = avatar || "🧑";
    this.score = 0;
    this.ready = false;
    this.guessed = false;
    this.connected = true;
    this.isSpectator = false;
  }
}

export class Game {
  constructor(room) {
    this.room = room;
    this.phase = "lobby";
    this.round = 0;
    this.drawerIndex = -1;
    this.word = "";
    this.wordOptions = [];
    this.startedAt = null;
    this.timer = null;
    this.hintTimer = null;
    this.hintsShown = 0;
    this.strokes = [];
    this.guessedPlayers = new Set();
  }
  get players() { return [...this.room.players.values()].filter(p => !p.isSpectator); }
  get drawer() { return this.players[this.drawerIndex] || null; }
  get eligibleGuessers() { return this.players.filter(p => p.id !== this.drawer?.id); }
}

export class Room {
  constructor(hostSocketId, hostName, settings = {}) {
    this.id = id();
    this.inviteCode = id();
    this.isPrivate = !!settings.isPrivate;
    this.hostId = hostSocketId;
    this.banned = new Set();
    this.votes = new Map();
    this.customWords = [];
    this.settings = {
      maxPlayers: clamp(settings.maxPlayers, 2, 20, 8),
      rounds: clamp(settings.rounds, 2, 10, 3),
      drawTime: clamp(settings.drawTime, 15, 240, 80),
      wordCount: clamp(settings.wordCount, 1, 5, 3),
      hints: clamp(settings.hints, 0, 5, 2),
      wordMode: ["normal", "hidden", "combination"].includes(settings.wordMode) ? settings.wordMode : "normal",
      categories: Array.isArray(settings.categories) && settings.categories.length ? settings.categories : Object.keys(WORDS)
    };
    this.players = new Map();
    this.game = new Game(this);
    this.addPlayer(hostSocketId, hostName, settings.avatar);
  }
  addPlayer(socketId, name, avatar) {
    if (this.banned.has(socketId)) throw new Error("You are banned from this room.");
    if (this.players.size >= this.settings.maxPlayers) throw new Error("Room is full.");
    const player = new Player(socketId, name, avatar);
    this.players.set(socketId, player);
    return player;
  }
  publicPlayers() {
    return [...this.players.values()].map(({ id, name, avatar, score, ready, isSpectator, connected }) =>
      ({ id, name, avatar, score, ready, isSpectator, connected }));
  }
  leaderboard() {
    return this.publicPlayers().filter(p => !p.isSpectator).sort((a,b) => b.score - a.score);
  }
  getWords() {
    const pool = this.settings.categories.flatMap(c => WORDS[c] || []);
    return [...new Set([...pool, ...this.customWords])];
  }
  nextRound() {
    const players = this.game.players;
    if (players.length < 2) return false;
    this.game.round += 1;
    if (this.game.round > this.settings.rounds * players.length) return false;
    this.game.drawerIndex = (this.game.drawerIndex + 1) % players.length;
    this.game.phase = "choosing";
    this.game.word = "";
    this.game.hintsShown = 0;
    this.game.guessedPlayers.clear();
    this.game.strokes = [];
    players.forEach(p => p.guessed = false);
    const words = this.getWords();
    const source = words.length ? words : ["house", "tree", "car"];
    if (this.settings.wordMode === "combination" && source.length >= 2) {
      const combinations = [];
      for (let i = 0; i < source.length; i++) {
        for (let j = i + 1; j < source.length; j++) combinations.push(`${source[i]} ${source[j]}`);
      }
      this.game.wordOptions = pick(combinations, Math.min(this.settings.wordCount, combinations.length));
    } else {
      this.game.wordOptions = pick(source, Math.min(this.settings.wordCount, source.length));
    }
    return true;
  }
  safeState(forPlayerId) {
    const g = this.game;
    const drawer = g.drawer;
    const isDrawer = drawer?.id === forPlayerId;
    return {
      roomId: this.id, inviteCode: this.inviteCode, isPrivate: this.isPrivate,
      hostId: this.hostId, settings: this.settings, players: this.publicPlayers(),
      phase: g.phase, round: g.round, totalRounds: this.settings.rounds * Math.max(2, g.players.length),
      drawer: drawer ? { id: drawer.id, name: drawer.name } : null,
      word: isDrawer ? g.word : undefined,
      wordOptions: isDrawer && g.phase === "choosing" ? g.wordOptions : undefined,
      hint: g.phase === "drawing" ? this.hint() : "",
      remaining: g.startedAt ? Math.max(0, this.settings.drawTime - Math.floor((Date.now()-g.startedAt)/1000)) : null,
      strokes: g.strokes, leaderboard: this.leaderboard()
    };
  }
  hint() {
    if (!this.game.word) return "";
    if (this.settings.wordMode === "hidden") return "_ ".repeat(this.game.word.length).trim();
    const chars = this.game.word.split("");
    const reveal = Math.min(chars.length, this.game.hintsShown);
    const indexes = pick(chars.map((c,i) => i).filter(i => chars[i] !== " "), reveal);
    return chars.map((c,i) => c === " " ? "  " : indexes.includes(i) ? c : "_").join(" ");
  }
}
function clamp(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
