# Skribbl.io Clone

A real-time multiplayer drawing and guessing game built with React, Vite, Express and Socket.IO.

## Features

### Core
- Create rooms with configurable player limit, rounds, drawing time, word-choice count and hints.
- Join by room code or invite URL; private rooms require their invite code.
- Lobby player list, ready status and host-only game start.
- Rotating drawer turns, server-authoritative word selection and round timer.
- Real-time canvas strokes, brush colors/sizes, eraser, undo and clear.
- Guess checking on the server, correct-guess scoring, chat and leaderboard.
- Round-end reveal and game-end winner screen.

### Additional
- Letter hints at configured intervals.
- Word categories and normal/hidden/combination word modes (combination mode generates two-word prompts).
- Custom host word list.
- Player avatars, spectator mode, host kick/ban and votekick.
- Last-round drawing replay.
- Reconnection-friendly room state snapshot.
- Explicit Leave action removes the player from the server room and transfers host ownership when needed.

## Requirements
- Node.js 18+ (Node 20 LTS recommended)
- npm

## Run locally

Open a terminal in the project root:

```bash
npm run install:all
npm run dev
```

Open the Vite URL shown in the terminal (normally http://localhost:5173).
The API and Socket.IO server runs on http://localhost:4000.

For two or more players, open the frontend URL in separate browser tabs/windows.

## Production build

```bash
npm run build
npm start
```

The Express server serves `client/dist` if it exists. Set `PORT` if your hosting platform requires a custom port.

## Deploy to Render
1. Push this folder to a GitHub repository.
2. Create a Render **Web Service** from the repository.
3. Build command: `npm run install:all && npm run build`
4. Start command: `npm start`
5. Environment: `NODE_ENV=production`
6. Render serves the built React app and Socket.IO from the same service, so WebSockets use the same origin.
7. Add your deployed URL to this README after deployment.

> A public live URL cannot be created from this local ZIP. Deploy it to your own Render/Railway account to obtain one.

## Architecture

- `client/src/App.jsx`: screens, lobby, game controls and socket event handling.
- `client/src/components/CanvasBoard.jsx`: pointer-to-canvas drawing, stroke rendering and replay.
- `server/src/index.js`: Express static hosting and Socket.IO event transport.
- `server/src/game/Room.js`: room, player, round, scoring and moderation logic.
- The server owns room membership, drawer identity, word validation, scoring and timers.
- The drawer sends stroke events; the server validates drawer permissions and broadcasts them to all room members.
- Guess messages are checked after trimming and case normalization. The exact word is required to score; partial guesses remain chat messages.
- Socket.IO rooms isolate broadcasts between game rooms.

## Event flow
1. `create_room` / `join_room` -> `room_state` and lobby updates.
2. Host `start_game` -> `round_start` with word choices sent only to drawer.
3. Drawer `word_chosen` -> server starts the round timer and broadcasts `game_state`.
4. `draw_start`, `draw_move`, `draw_end`, `draw_undo`, `canvas_clear` -> `draw_data` / `canvas_state`.
5. `guess` -> `guess_result`, `chat_message`, score update.
6. Timer expiry or all eligible guesses -> `round_end`; final round -> `game_over`.

## Notes
- Room state is in memory. Restarting the server clears active rooms.
- This starter is suitable for local demonstration and deployment testing. For a commercial service, add persistent storage, rate limiting, authentication, abuse reporting workflows and horizontal Socket.IO scaling with a shared adapter.


## Windows quick start
1. Install Node.js 20 LTS (or newer supported LTS) and restart PowerShell.
2. Extract this ZIP completely. Open the folder that contains the root `package.json`.
3. Run `npm run install:all` once and wait for it to finish. This installs `concurrently`, the React/Vite dependencies, and the Socket.IO server dependencies. If installation is interrupted, run `npm install`, `npm install --prefix client`, and `npm install --prefix server` separately.
4. Run `npm run dev`. Keep this terminal open.
5. Open `http://localhost:5173` in two separate browser tabs to test multiplayer.

You can alternatively double-click `INSTALL-AND-START.bat` from the extracted project folder. The first install requires an internet connection. Do not run `npm run dev` before dependency installation completes.

## Troubleshooting
- If the health URL `http://localhost:4000/api/health` does not show `{\"ok\":true,...}`, the backend is not running.
- If the frontend reports a Socket.IO connection error, confirm both client and server terminals are running and that port 4000 is not blocked or already used by another process.
- Create a room in one tab, join its room code from a second tab, then start the game. Only the drawer can draw; the other player guesses in chat.
- This ZIP is a local project source package. Server JavaScript syntax and the Room combination-mode smoke test were checked while preparing this revision. A full browser-based two-player test could not be completed in this environment. Runtime behavior depends on the user's Node/npm environment; no software can be guaranteed error-free on every computer.
