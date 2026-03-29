import WebSocket, { WebSocketServer } from "ws";
import { randomUUID } from "crypto";
import { Game } from "./types";

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

// WebSocket server
const wss = new WebSocketServer({ port: PORT });

console.log(`WebSocket server running on ws://localhost:${PORT}`);
const users = new Map();
const gamesById = new Map<string, Game>();
const gamesByCode = new Map<string, string>();

let userIdCounter = 1;
type MyWebSocket = WebSocket & {
  user?: any;
  gameId?: string;
};

wss.on("connection", (ws: MyWebSocket) => {
  console.log("New client connected");
  ws.user = null;

  ws.on("message", (message: WebSocket.RawData) => {
    try {
      const data = message.toString();
      const parsed = JSON.parse(data);

      switch (parsed.type) {
        case "reg": {
          if (!parsed.data || !parsed.data.name || !parsed.data.password) {
            return;
          }
          const { name, password } = parsed.data;

          let user = users.get(name);

          if (!user) {
            user = {
              name,
              password,
              index: userIdCounter++,
            };

            users.set(name, user);
          } else {
            if (user.password !== password) {
            ws.send(
              JSON.stringify({
                type: "reg",
                data: {
                  name,
                  index: null,
                  error: true,
                  errorText: "Wrong password",
                },
                id: 0,
              }),
            );
            return;
            }
          }

          ws.user = user;

          ws.send(
            JSON.stringify({
              type: "reg",
              data: {
                name: user.name,
                index: user.index,
                error: false,
                errorText: "",
              },
              id: 0,
            }),
          );
          break;
        }
        case "create_game": {
          if (
            !parsed.data?.questions ||
            !Array.isArray(parsed.data.questions)
          ) {
            ws.send(
              JSON.stringify({
                type: "error",
                data: "Invalid questions",
                id: 0,
              }),
            );
            return;
          }

          for (const q of parsed.data.questions) {
            if (
              typeof q.text !== "string" ||
              !Array.isArray(q.options) ||
              q.options.length !== 4 ||
              typeof q.correctIndex !== "number" ||
              typeof q.timeLimitSec !== "number"
            ) {
              ws.send(
                JSON.stringify({
                  type: "error",
                  data: "Invalid question format",
                  id: 0,
                }),
              );
              return;
            }
          }
          const gameId = randomUUID().toString();
          const code = randomUUID().toString().slice(0, 6).toUpperCase();

          const game: Game = {
            id: gameId,
            code,
            hostId: ws.user.index,
            questions: parsed.data.questions,
            players: [{ name: ws.user.name, index: ws.user.index, score: 0 }],
            currentQuestion: -1,
            status: "waiting",
            playerAnswers: new Map<
              string,
              { answerIndex: number; timestamp: number }
            >(),
          };

          gamesById.set(gameId, game);
          gamesByCode.set(code, gameId);

          ws.send(
            JSON.stringify({
              type: "game_created",
              data: {
                gameId: game.id,
                code: game.code,
              },
              id: 0,
            }),
          );

          ws.send(
            JSON.stringify({
              type: "update_players",
              data: game.players,
              id: 0,
            }),
          );
          break;
        }
        case "join_game": {
          if (!ws.user) {
            ws.send(
              JSON.stringify({
                type: "error",
                data: "You must register first",
                id: 0,
              }),
            );
            return;
          }

          const code = parsed.data?.code?.toUpperCase();
          if (!code) {
            ws.send(
              JSON.stringify({
                type: "error",
                data: "Missed code.",
                id: 0,
              }),
            );
            return;
          }

          const gameId = gamesByCode.get(code);
          if (!gameId) {
            ws.send(
              JSON.stringify({
                type: "error",
                data: "The code doesn't exist.",
                id: 0,
              }),
            );
            return;
          }

          const game = gamesById.get(gameId);
          if (!game) return;

          if (game.status !== "waiting") {
            ws.send(
              JSON.stringify({
                type: "error",
                data: "The game was already started",
                id: 0,
              }),
            );
            return;
          }

          ws.gameId = gameId;

          const player = { name: ws.user.name, index: ws.user.index, score: 0 };

          if (!game.players.some((p) => p.index === player.index)) {
            game.players.push(player);
          }

          for (const client of wss.clients) {
            const c = client as MyWebSocket;
            if (c.gameId === gameId) {
              c.send(
                JSON.stringify({
                  type: "player_joined",
                  data: {
                    playerName: player.name,
                    playerCount: game.players.length,
                  },
                  id: 0,
                }),
              );

              c.send(
                JSON.stringify({
                  type: "update_players",
                  data: game.players,
                  id: 0,
                }),
              );
            }
          }

          ws.send(
            JSON.stringify({
              type: "game_joined",
              data: { gameId },
              id: 0,
            }),
          );

          break;
        }
        case "start_game": {
          const gameId = parsed.data?.gameId;
          if (!gameId) {
            ws.send(
              JSON.stringify({ type: "error", data: "Invalid gameId", id: 0 }),
            );
            return;
          }

          const game = gamesById.get(gameId);
          if (!game) return;

          if (ws.user.index !== game.hostId) {
            ws.send(
              JSON.stringify({
                type: "error",
                data: "Only host can start the game",
                id: 0,
              }),
            );
            return;
          }

          if (game.status !== "waiting") {
            ws.send(
              JSON.stringify({
                type: "error",
                data: "Game already started",
                id: 0,
              }),
            );
            return;
          }

          game.status = "in_progress";
          game.currentQuestion = 0;

            for (const client of wss.clients) {
              const c = client as MyWebSocket;
              if (c.gameId === gameId) {
              const question = game.questions[game.currentQuestion];
                c.send(
                  JSON.stringify({
                    type: "question",
                    data: {
                      questionNumber: game.currentQuestion + 1,
                      totalQuestions: game.questions.length,
                      text: question.text,
                      options: question.options,
                      timeLimitSec: question.timeLimitSec,
                    },
                    id: 0,
                  }),
                );
              }
            }

          break;
        }

        case "answer": {
          if (!ws.gameId || !ws.user) return;
          const game = gamesById.get(ws.gameId);
          if (!game || game.status !== "in_progress") return;

          const answerIndex = parsed.data?.answerIndex;
          if (typeof answerIndex !== "number") return;

          game.playerAnswers.set(ws.user.index.toString(), {
            answerIndex,
            timestamp: Date.now(),
          });
          ws.send(JSON.stringify({ type: "answer_accepted", data: {}, id: 0 }));
          break;
        }
      }
    } catch (err) {
      console.log("Invalid JSON");
    }
  });

  ws.on("close", () => {
    console.log("Client disconnected");
  });
});
