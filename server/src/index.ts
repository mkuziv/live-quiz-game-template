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
type MyWebSocket = WebSocket & { user?: any };

wss.on("connection", (ws: MyWebSocket) => {
  console.log("New client connected");
  ws.user = null;

  ws.on("message", (message: WebSocket.RawData) => {
    try {
      const data = message.toString();
      const parsed = JSON.parse(data);

      console.log("Received:", parsed);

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
          const code = randomUUID().toString().slice(0, 6);

          const game: Game = {
            id: gameId,
            code,
            hostId: ws.user.index,
            questions: parsed.data.questions,
            players: [],
            currentQuestion: -1,
            status: "waiting",
            playerAnswers: new Map<
              string,
              { answerIndex: number; timestamp: number }
            >(),
          };

          gamesById.set(gameId, game);
          gamesByCode.set(code, gameId);
          console.log("create_game", game);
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
          break;
        }
        case "join_game":
          console.log("join_game");
          break;
        case "start_game":
          console.log("start_game");
          break;
        case "answer":
          console.log("answer");
          break;
      }
    } catch (err) {
      console.log("Invalid JSON");
    }
  });

  ws.on("close", () => {
    console.log("Client disconnected");
  });
});
