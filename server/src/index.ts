import WebSocket, { WebSocketServer } from "ws";
import { randomUUID } from "crypto";
import { Game } from "./types";

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

const wss = new WebSocketServer({ port: PORT });

console.log(`WebSocket server running on ws://localhost:${PORT}`);
const users = new Map<string, any>();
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
          if (!parsed.data || !parsed.data.name || !parsed.data.password)
            return;

          const { name, password } = parsed.data;
          let user = users.get(name);

          if (!user) {
            user = { name, password, index: userIdCounter++ };
            users.set(name, user);
          } else if (user.password !== password) {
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
          if (!parsed.data?.questions || !Array.isArray(parsed.data.questions))
            return;

          for (const q of parsed.data.questions) {
            if (
              typeof q.text !== "string" ||
              !Array.isArray(q.options) ||
              q.options.length !== 4 ||
              typeof q.correctIndex !== "number" ||
              typeof q.timeLimitSec !== "number"
            )
              return;
          }

          const gameId = randomUUID();
          const code = randomUUID().slice(0, 6).toUpperCase();

          const game: Game = {
            id: gameId,
            code,
            hostId: ws.user.index,
            questions: parsed.data.questions,
            players: [{ name: ws.user.name, index: ws.user.index, score: 0 }],
            currentQuestion: -1,
            status: "waiting",
            playerAnswers: new Map(),
          };

          gamesById.set(gameId, game);
          gamesByCode.set(code, gameId);

          ws.send(
            JSON.stringify({
              type: "game_created",
              data: { gameId, code },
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
          if (!ws.user) return;
          const code = parsed.data?.code?.toUpperCase();
          const gameId = gamesByCode.get(code);
          if (!gameId) return;

          const game = gamesById.get(gameId);
          if (!game || game.status !== "waiting") return;

          ws.gameId = gameId;
          const player = { name: ws.user.name, index: ws.user.index, score: 0 };

          if (!game.players.some((p) => p.index === player.index))
            game.players.push(player);

          broadcast(gameId, {
            type: "player_joined",
            data: { playerName: player.name, playerCount: game.players.length },
          });
          broadcast(gameId, { type: "update_players", data: game.players });
          ws.send(
            JSON.stringify({ type: "game_joined", data: { gameId }, id: 0 }),
          );
          break;
        }

        case "start_game": {
          const gameId = parsed.data?.gameId;
          if (!gameId) return;
          const game = gamesById.get(gameId);
          if (
            !game ||
            ws.user.index !== game.hostId ||
            game.status !== "waiting"
          )
            return;

          game.status = "in_progress";
          game.currentQuestion = 0;

          const sendQuestion = () => {
            if (game.currentQuestion >= game.questions.length) {
              game.status = "finished";
              broadcast(gameId, { type: "game_finished", data: game.players });
              return;
            }

            const question = game.questions[game.currentQuestion];
            game.playerAnswers.clear();

            broadcast(gameId, {
              type: "question",
              data: {
                questionNumber: game.currentQuestion + 1,
                totalQuestions: game.questions.length,
                text: question.text,
                options: question.options,
                timeLimitSec: question.timeLimitSec,
              },
            });

            setTimeout(() => {
              const results = game.players.map((player) => {
                const ans = game.playerAnswers.get(player.index.toString());
                const correct = ans?.answerIndex === question.correctIndex;
                if (correct) player.score += 1;
                return {
                  playerIndex: player.index,
                  playerName: player.name,
                  answerIndex: ans?.answerIndex ?? null,
                  correct,
                };
              });

              broadcast(gameId, {
                type: "question_result",
                data: { correctIndex: question.correctIndex, results },
              });

              game.currentQuestion += 1;
              sendQuestion();
            }, question.timeLimitSec * 1000);
          };

          sendQuestion();
          break;
        }

        case "answer": {
          const gameId = ws.gameId || "";
          const game = gamesById.get(gameId);
          if (!game || game.status !== "in_progress") return;

          const answerIndex = parsed.data?.answerIndex;
          if (typeof answerIndex !== "number") return;

          game.playerAnswers.set(ws.user.index.toString(), {
            answerIndex,
            timestamp: Date.now(),
          });

          ws.send(JSON.stringify({ type: "answer_accepted", id: 0 }));
          break;
        }
      }
    } catch {
      console.log("Invalid JSON");
    }
  });

  ws.on("close", () => console.log("Client disconnected"));
});


function broadcast(gameId: string, message: any) {
  for (const client of wss.clients) {
    const c = client as MyWebSocket;
    if (c.gameId === gameId) c.send(JSON.stringify({ ...message, id: 0 }));
  }
}
