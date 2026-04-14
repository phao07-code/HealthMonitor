const express = require("express");
const aedes = require("aedes")();
const net = require("net");
const http = require("http");
const socketIo = require("socket.io");
const mqtt = require("mqtt");
const cors = require("cors"); // Thêm thư viện CORS
const { GoogleGenerativeAI } = require("@google/generative-ai"); // Thêm thư viện Gemini AI

// 1. Khởi tạo Gemini AI
// Trong thực tế bạn nên dùng process.env.GEMINI_API_KEY để bảo mật
const genAI = new GoogleGenerativeAI("AIzaSyBEpTjeFMzbPvngMPGSCgAtva4zAvb5juE");

const app = express();

// 2. Cấu hình Express cho phép React gọi API và đọc dữ liệu JSON
app.use(cors());
app.use(express.json());

const httpServer = http.createServer(app);
const io = socketIo(httpServer, { cors: { origin: "*" } });

const mqttBroker = net.createServer(aedes.handle);
mqttBroker.listen(1883, () => console.log("MQTT broker on port 1883"));

// status tracking
let lastEspSeen = 0; // timestamp ms of last message from ESP
let mqttClientConnected = false;
let brokerClients = 0;

const client = mqtt.connect("mqtt://localhost:1883");
client.on("connect", () => {
  mqttClientConnected = true;
  console.log("MQTT client connected");
  client.subscribe("sensor/heart_rate");
  client.subscribe("sensor/wave");
  client.subscribe("sensor/spo2");
  io.emit("status", getStatus());
});
client.on("close", () => {
  mqttClientConnected = false;
  io.emit("status", getStatus());
});
client.on("offline", () => {
  mqttClientConnected = false;
  io.emit("status", getStatus());
});

client.on("message", (topic, message) => {
  const data = message.toString();
  lastEspSeen = Date.now();
  console.log(`Received on ${topic}: ${data}`);
  if (topic === "sensor/heart_rate") {
    io.emit("heart_rate", { time: Date.now(), value: parseInt(data, 10) });
  } else if (topic === "sensor/spo2") {
    io.emit("spo2", parseInt(data, 10));
  } else if (topic === "sensor/wave") {
    try {
      const obj = JSON.parse(data);
      io.emit("wave", obj);
    } catch (e) {
      // fallback: emit raw string
      io.emit("wave", { raw: data });
    }
  }
  // emit status update when ESP sends data
  io.emit("status", getStatus());
});

// track connected clients on broker (for visibility)
aedes.on("client", function (clientObj) {
  brokerClients = Math.max(0, brokerClients + 1);
  io.emit("status", getStatus());
});
aedes.on("clientDisconnect", function (clientObj) {
  brokerClients = Math.max(0, brokerClients - 1);
  io.emit("status", getStatus());
});

function getStatus() {
  const now = Date.now();
  const espOnline = lastEspSeen && now - lastEspSeen < 8000; // consider ESP online if seen within 8s
  return {
    mqttClientConnected,
    brokerClients,
    lastEspSeen: lastEspSeen || null,
    espOnline,
  };
}

// periodic status broadcast
setInterval(() => io.emit("status", getStatus()), 2000);

// =========================================================
// 3. [MỚI] API GOOGLE GEMINI - TRỢ LÝ BÁC SĨ AI
// =========================================================
app.post("/api/ai-advice", async (req, res) => {
  try {
    const { heartRate, spo2 } = req.body;

    if (!heartRate || !spo2) {
      return res.status(400).json({ error: "Thiếu dữ liệu nhịp tim hoặc SpO2 để phân tích." });
    }

    console.log(`[AI] Yêu cầu tư vấn - HR: ${heartRate}, SpO2: ${spo2}%`);

    // Chọn model cực nhanh của Google
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

    // Dặn dò AI đóng vai bác sĩ và trả về văn bản thuần
    const prompt = `Bệnh nhân vừa đo được các chỉ số sinh tồn qua thiết bị giám sát:
    - Nhịp tim: ${heartRate} BPM
    - Nồng độ Oxy trong máu (SpO2): ${spo2}%
    
    Hãy đóng vai một bác sĩ tim mạch, đưa ra phân tích ngắn gọn và 1-2 lời khuyên y tế thân thiện bằng tiếng Việt.
    LƯU Ý QUAN TRỌNG: Trả về văn bản thuần túy, KHÔNG SỬ DỤNG markdown (không dùng **, *, # hay gạch đầu dòng).`;

    // Gọi AI và lấy kết quả
    const result = await model.generateContent(prompt);
    const response = await result.response;
    const aiText = response.text();

    // Gửi kết quả về cho React
    res.json({ advice: aiText });
  } catch (error) {
    console.error("[AI] Lỗi khi gọi Gemini:", error.message);
    res.status(500).json({ error: "Bác sĩ AI đang bận. Vui lòng thử lại sau." });
  }
});

// =========================================================

// Simple health route + status endpoint
app.get("/health", (req, res) => res.json({ status: "ok" }));
app.get("/status", (req, res) => res.json(getStatus()));

httpServer.listen(3001, () => console.log("HTTP/WebSocket server on port 3001"));