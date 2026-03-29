import WebSocket, { WebSocketServer } from "ws";

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

// WebSocket server
const wss = new WebSocketServer({ port: PORT });

console.log(`WebSocket server running on ws://localhost:${PORT}`);
const users = new Map();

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
        case "reg":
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
        case "create_game":
          console.log("create_game");
          break;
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
