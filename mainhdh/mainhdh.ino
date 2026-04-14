/*
  ===============================
  SMART MEDICINE BOX - ESP32 FIRMWARE v4.2 (ĐỒNG BỘ TỨC THÌ)
  ===============================
  - LOGIC MỚI: Gửi Telegram ĐỒNG THỜI với lúc gửi Backend (Không cần chờ rút tay, không chờ ổn định).
  - HÀNG ĐỢI (QUEUE): Tách biệt Telegram và MQTT.
  - MUTEX TIMEOUT FIX: Tránh rớt mạng MQTT.
  - KHÔNG SPAM TELEGRAM: Chỉ gửi 1 lần đầu tiên của mỗi lượt chạm tay.
  ===============================
*/

#define BLYNK_TEMPLATE_ID "TMPLxxxx" // NHỚ THAY BẰNG ID BLYNK CỦA BẠN
#define BLYNK_TEMPLATE_NAME "DoNhip Tim"
#define BLYNK_AUTH_TOKEN "HlZaleOfFaxD_LIm9oCIeUih2w068uR_"
#define BLYNK_PRINT Serial

#include <SPI.h>
#include <MFRC522.h>
#include <ESP32Servo.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <EEPROM.h>
#include <ArduinoJson.h>
#include <NTPClient.h>
#include <WiFiUdp.h>
#include <Wire.h>
#include <UniversalTelegramBot.h>
#include <WiFiClientSecure.h>
#include "MAX30105.h"
#include "spo2_algorithm.h"
#include <BlynkSimpleEsp32.h>

// ============ CONFIGURATION ============
#define BOT_TOKEN "8687871989:AAEr_DXXGEDzztoOu0jaB1qfPcmMEJm4P9o"
#define MAX_RECIPIENTS 5
#define MAX_MEDICINES 10
#define MAX_REMINDERS 5
#define MAX30102_BUFFER 100
#define MAX_MSG_QUEUE 10 

// Pins
#define SS_PIN 5
#define RST_PIN 22
#define SCK_PIN 18
#define MISO_PIN 19
#define MOSI_PIN 23
#define SERVO_PIN 21
#define BUZZER_PIN 4
#define LED_PIN 13
#define BUTTON_PIN 14
#define SDA_PIN 25
#define SCL_PIN 26

#define EEPROM_SIZE 128
#define SSID_ADDR 0
#define PASS_ADDR 64

// ============ HARDWARE ============
MFRC522 rfid(SS_PIN, RST_PIN);
Servo servo;
MAX30105 sensor;
WiFiUDP ntpUDP;
NTPClient ntp(ntpUDP, "pool.ntp.org", 7 * 3600, 60000);
WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);
WiFiClientSecure telegramSecure;
UniversalTelegramBot bot(BOT_TOKEN, telegramSecure);

// ============ DATA STRUCTURES ============
struct Medicine {
  String id, name, uid, closeUid, expiry;
  int qty, servo, timeout, numReminders;
  String times[MAX_REMINDERS];
  bool taken; time_t lastTrigger;
};

struct ReminderState {
  bool active, missed, extendedBuzz; int medIdx;
  time_t start, end; unsigned long buzzStart;
};

struct SensorData {
  int hr, spo2; bool valid; unsigned long lastPub;
};

struct Recipient { String chatID; bool active; };

struct SystemStatus { 
  bool servoOpen, wifiConnected, mqttConnected;
  int totalAccess; String lastAccess; unsigned long uptime; 
};

// ============ GLOBAL VARIABLES ============
String deviceID = "ESP32 TuThuoc001";
String ssid = "phao";
String pass = "44444444";
const char* mqttServer = "172.20.10.5";
int mqttPort = 1883;

Medicine medicines[MAX_MEDICINES];
int medCount = 0;
ReminderState reminder = { false, false, false, -1, 0, 0, 0 };
SensorData sensorData = { 0, 0, false, 0 };
Recipient recipients[MAX_RECIPIENTS];
int recipientCount = 0;
SystemStatus sysStatus = { false, false, false, 0, "", 0 };

unsigned long servoTimeout = 10000;
bool lockRFID = false;
bool emergencyMode = false;
unsigned long lastServoTime = 0;
long lastTelegramID = 0;

uint32_t irBuffer[MAX30102_BUFFER];
uint32_t redBuffer[MAX30102_BUFFER];

// ============ MESSAGE QUEUE ============
String msgQueue[MAX_MSG_QUEUE];
int msgQueueCount = 0;
portMUX_TYPE queueSpinlock = portMUX_INITIALIZER_UNLOCKED;

// ============ FREERTOS MUTEXES ============
portMUX_TYPE sensorSpinlock = portMUX_INITIALIZER_UNLOCKED; 
SemaphoreHandle_t netMutex; 

TaskHandle_t SensorTaskHandle;
TaskHandle_t HardwareTaskHandle;
TaskHandle_t NetworkTaskHandle;
TaskHandle_t TelegramTaskHandle;

// ============ FUNCTION DECLARATIONS ============
void initHardware();
void connectWiFi();
void reconnectMQTT();
void mqttCallback(char* topic, byte* payload, unsigned int len);
void loadAllData();
void publishStatus();
void publishLog(String uid, String action, String details, bool success);
void publishSensor(int hr, int spo2);
void updateMedicineQty(String medID, int newQty);
void requestDataFromBackend(String command, String chatID);
void sendAll(String msg);
String getTimestamp();
time_t parseTime(String hm);
void beep(int ms);
String readEEPROM(int addr);
void writeEEPROM(int addr, String data);
// ============ TASK 1: SENSOR (CORE 0)=========
// =======================================================
void vSensorTask(void *pvParameters) {
  Serial.println("[LOG] 🚀 Sensor Task started on Core 0");

  static int sampleCount = 0;        // Di chuyển ra ngoài để dễ reset
  static bool fingerOn = false;
  static int lowIRCount = 0;

  for (;;) {
    sensor.check();

    while (sensor.available()) {
      uint32_t irValue = sensor.getIR();
      uint32_t redValue = sensor.getRed();

      // Sliding window buffer
      for (int i = 1; i < MAX30102_BUFFER; i++) {
        irBuffer[i-1] = irBuffer[i];
        redBuffer[i-1] = redBuffer[i];
      }
      irBuffer[MAX30102_BUFFER-1] = irValue;
      redBuffer[MAX30102_BUFFER-1] = redValue;

      sensor.nextSample();

      // ==================== LOGIC MỚI - ĐÃ TỐI ƯU ====================
      if (irValue < 20000) {                   
        portENTER_CRITICAL(&sensorSpinlock);
        sensorData.valid = false;
        sensorData.hr = 0;
        sensorData.spo2 = 0;
        portEXIT_CRITICAL(&sensorSpinlock);

        sampleCount = 0;                        // RESET counter khi rút tay
        // (Không clear buffer ở đây để tránh làm chậm quá trình ổn định khi chạm lại)
      } 
      else {
        sampleCount++;
        if (sampleCount >= 2) {
          sampleCount = 0;

          int32_t hr_val, spo2_val;
          int8_t hr_valid, spo2_valid;

          maxim_heart_rate_and_oxygen_saturation(
            irBuffer, MAX30102_BUFFER, redBuffer,
            &spo2_val, &spo2_valid,
            &hr_val, &hr_valid);

          if (hr_valid && spo2_valid && 
              hr_val >= 40 && hr_val <= 160 && 
              spo2_val >= 70 && spo2_val <= 100) {
            
            portENTER_CRITICAL(&sensorSpinlock);
            sensorData.hr = hr_val;
            sensorData.spo2 = spo2_val;
            sensorData.valid = true;
            portEXIT_CRITICAL(&sensorSpinlock);
          }
        }
      }
    }

    vTaskDelay(pdMS_TO_TICKS(10));   // Giữ nguyên để CPU không bị overload
  }
}
// =======================================================
// ============ TASK 2: HARDWARE (CORE 1) ================
// =======================================================
void vHardwareTask(void *pvParameters) {
  Serial.println("[LOG] ⚙️ Hardware Task started on Core 1");
  for (;;) {
    if (rfid.PICC_IsNewCardPresent() && rfid.PICC_ReadCardSerial()) {
      String uid = "";
      for (byte i = 0; i < rfid.uid.size; i++) {
        if (rfid.uid.uidByte[i] < 0x10) uid += "0";
        uid += String(rfid.uid.uidByte[i], HEX);
      }
      uid.toLowerCase();
      beep(100);
      Serial.println("[HARDWARE] 💳 Phát hiện thẻ RFID: " + uid);

      if (lockRFID && !reminder.active) {
        publishLog(uid, "rfid_locked", "RFID locked outside reminder", false);
      } else {
        bool found = false;
        for (int i = 0; i < medCount; i++) {
          if (medicines[i].uid == uid) {
            servo.write(0); sysStatus.servoOpen = true; digitalWrite(LED_PIN, HIGH);
            lastServoTime = millis(); sysStatus.lastAccess = getTimestamp(); sysStatus.totalAccess++;
            if (medicines[i].qty > 0) { medicines[i].qty--; updateMedicineQty(medicines[i].id, medicines[i].qty); }
            beep(100); publishStatus(); publishLog(uid, "open", "Opened: " + medicines[i].name, true);
            
            if (reminder.active && reminder.medIdx == i) {
              medicines[i].taken = true; reminder.active = false; reminder.missed = false; reminder.extendedBuzz = false;
              digitalWrite(BUZZER_PIN, LOW); digitalWrite(LED_PIN, LOW);
              
              String confirmMsg = "✅ 【 XÁC NHẬN ĐÃ MỞ TỦ LẤY  THUỐC 】\n💊 Bệnh nhân vừa uống: " + medicines[i].name + "\n⏱ Lúc: " + getTimestamp();
              sendAll(confirmMsg); 
            }
            found = true; break;
          }
          else if (medicines[i].closeUid.length() > 0 && medicines[i].closeUid == uid) {
            servo.write(85); sysStatus.servoOpen = false; digitalWrite(LED_PIN, LOW);
            beep(100); publishStatus(); publishLog(uid, "close", "Closed: " + medicines[i].name, true);
            found = true; break;
          }
        }
        if (!found) { beep(300); publishLog(uid, "invalid_card", "Unknown card", false); }
      }
      rfid.PICC_HaltA(); rfid.PCD_StopCrypto1();
    }

    static unsigned long lastBtn = 0;
    if (digitalRead(BUTTON_PIN) == LOW && millis() - lastBtn > 3000) {
      lastBtn = millis(); emergencyMode = !emergencyMode;
      if (emergencyMode && !sysStatus.servoOpen) {
        servo.write(0); sysStatus.servoOpen = true; digitalWrite(LED_PIN, HIGH);
        lastServoTime = millis(); beep(200); publishStatus(); publishLog("EMERGENCY", "open", "Emergency pressed", true);
        sendAll("🚨 EMERGENCY: Tủ bị mở bằng nút khẩn cấp!");
      } else if (!emergencyMode && sysStatus.servoOpen) {
        servo.write(85); sysStatus.servoOpen = false; digitalWrite(LED_PIN, LOW);
        beep(200); publishStatus(); publishLog("EMERGENCY", "close", "Emergency closed", true);
      }
    }

    if (sysStatus.servoOpen && !emergencyMode && (millis() - lastServoTime >= servoTimeout)) {
      servo.write(85); sysStatus.servoOpen = false; digitalWrite(LED_PIN, LOW);
      publishStatus(); publishLog("AUTO_CLOSE", "auto_close", "Servo auto-closed", true);
    }

    if (reminder.active || reminder.extendedBuzz) {
      static unsigned long lastToggle = 0;
      if (millis() - lastToggle >= 500) { lastToggle = millis(); digitalWrite(BUZZER_PIN, !digitalRead(BUZZER_PIN)); }
    } else {
      digitalWrite(BUZZER_PIN, LOW);
    }

    vTaskDelay(pdMS_TO_TICKS(50)); 
  }
}

// =======================================================
// ============ TASK 3: NETWORK (CORE 1)
// =======================================================
void vNetworkTask(void *pvParameters) {
  Serial.println("[LOG] 🌐 Network Task started on Core 1");
  unsigned long lastWiFiCheck = 0;
  unsigned long lastMQTT = 0;
  unsigned long lastNTP = 0;
  unsigned long lastStatusPublish = 0;
  
  static bool wasMeasuring = false; 
  static bool telegramSent = false;

  for (;;) {
    if (millis() - lastWiFiCheck > 30000) {
      lastWiFiCheck = millis();
      if (WiFi.status() != WL_CONNECTED) {
        sysStatus.wifiConnected = false; connectWiFi();
      } else if (!sysStatus.wifiConnected) {
        sysStatus.wifiConnected = true; ntp.begin();
      }
    }

    if (sysStatus.wifiConnected) {
      if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
        if (Blynk.connected()) Blynk.run();
        if (!mqtt.connected()) {
          if (millis() - lastMQTT > 5000) { lastMQTT = millis(); reconnectMQTT(); }
        } else {
          mqtt.loop();
          sysStatus.mqttConnected = true;
        }
        xSemaphoreGive(netMutex);
      }

      if (!ntp.isTimeSet()) { ntp.update(); } 
      else if (millis() - lastNTP > 300000) { ntp.update(); lastNTP = millis(); }

      if (millis() - lastStatusPublish > 30000) { lastStatusPublish = millis(); publishStatus(); }

      if (ntp.isTimeSet()) {
        time_t now = ntp.getEpochTime();
        if (reminder.active) {
          if (now >= reminder.end && !reminder.missed) {
            reminder.missed = true; reminder.extendedBuzz = true; reminder.buzzStart = millis();
            sendAll("❌ BỎ THUỐC!\n⚠️ Hãy uống thuốc ngay: " + medicines[reminder.medIdx].name);
            publishStatus(); publishLog("REMINDER", "missed", "Missed dose", false);
          }
          if (reminder.extendedBuzz && millis() >= reminder.buzzStart + 60000) {
            reminder.extendedBuzz = false; digitalWrite(BUZZER_PIN, LOW); digitalWrite(LED_PIN, LOW);
          }
        } else {
          for (int i = 0; i < medCount; i++) {
            if (medicines[i].taken) continue;
            for (int j = 0; j < medicines[i].numReminders; j++) {
              if (medicines[i].times[j].length() < 5) continue;
              time_t rt = parseTime(medicines[i].times[j]);
              if (now >= rt && now < rt + (medicines[i].timeout * 60)) {
                if (medicines[i].lastTrigger != rt) {
                  medicines[i].lastTrigger = rt;
                  reminder.active = true; reminder.missed = false; reminder.medIdx = i;
                  reminder.start = now; reminder.end = now + (medicines[i].timeout * 60); reminder.extendedBuzz = false;
                  digitalWrite(LED_PIN, HIGH);
                  sendAll("⏰ 【 NHẮC NHỞ UỐNG THUỐC 】\n💊 Tên thuốc: " + medicines[i].name);
                  publishStatus(); publishLog("REMINDER", "start", medicines[i].name, true);
                }
              }
            }
          }
        }
      }

      // =======================================================
      // LOGIC CẢM BIẾN (GỬI ĐỒNG THỜI MQTT VÀ TELEGRAM NGAY LẬP TỨC)
      // =======================================================
      portENTER_CRITICAL(&sensorSpinlock);
      bool isValid = sensorData.valid; int currentHR = sensorData.hr; int currentSpO2 = sensorData.spo2;
      portEXIT_CRITICAL(&sensorSpinlock);

      if (isValid) {
        if (!wasMeasuring) {
          wasMeasuring = true;
          telegramSent = false; // Bắt đầu lượt chạm tay mới, reset cờ Telegram
          Serial.println("[SENSOR] 🟢 Đã chạm tay. Hệ thống bắt đầu xử lý...");
        }

        // KHI TỚI CHU KỲ GỬI BACKEND (MỖI 3S) HOẶC NGAY LÚC VỪA CÓ SỐ NẾU lastPub ĐÃ TRÔI QUA LÂU
        if (millis() - sensorData.lastPub >= 3000) {
          sensorData.lastPub = millis();
          
          // 1. GỬI SANG BACKEND (MQTT)
          publishSensor(currentHR, currentSpO2);
          
          if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
            if (Blynk.connected()) {
              Blynk.virtualWrite(V0, currentHR); Blynk.virtualWrite(V1, currentSpO2);
            }
            xSemaphoreGive(netMutex);
          }

          // 2. ĐỒNG THỜI GỬI SANG TELEGRAM LẬP TỨC
          if (!telegramSent) {
            String msg = "🩺 【 KẾT QUẢ ĐO SỨC KHỎE 】\n";
            msg += "💓 Nhịp tim: " + String(currentHR) + " BPM\n";
            msg += "🩸 SpO2: " + String(currentSpO2) + "%\n";
            msg += "⏱ " + getTimestamp() + "\n";
            sendAll(msg); 
            
            telegramSent = true; // Chốt cờ: Đã gửi cho lượt chạm này, chống bão spam Telegram
            Serial.println("[NET] ✅ ĐÃ GỬI ĐỒNG THỜI SANG MQTT VÀ TELEGRAM!");
          } else {
            Serial.println("[NET] 🔄 Đã cập nhật nhịp tim mới lên Backend (MQTT).");
          }
        }
      } 
      else {
        // RÚT TAY RA
        if (wasMeasuring) {
          wasMeasuring = false;
          telegramSent = false;
          Serial.println("[SENSOR] 🔄 Đã rút tay. Hệ thống SẴN SÀNG cho lượt chạm tiếp theo.");
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(100)); 
  }
}

// =======================================================
// ============ TASK 4: TELEGRAM (XỬ LÝ HÀNG ĐỢI ĐỘC LẬP)
// =======================================================
void vTelegramTask(void *pvParameters) {
  Serial.println("[LOG] 🤖 Telegram Task started on Core 0");
  for (;;) {
    if (sysStatus.wifiConnected) {
      
      String msgToSend = "";
      portENTER_CRITICAL(&queueSpinlock);
      if (msgQueueCount > 0) {
        msgToSend = msgQueue[0];
        for (int i = 1; i < msgQueueCount; i++) msgQueue[i-1] = msgQueue[i]; 
        msgQueueCount--;
      }
      portEXIT_CRITICAL(&queueSpinlock);

      if (msgToSend != "") {
        for (int i = 0; i < recipientCount; i++) {
          if (recipients[i].active && recipients[i].chatID != "") {
            bot.sendMessage(recipients[i].chatID, msgToSend);
          }
        }
        Serial.println("[TELEGRAM] 📤 Đã giao thư thành công!");
      } 
      else {
        if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(200)) == pdTRUE) {
          int num = bot.getUpdates(lastTelegramID + 1);
          if (num > 0) {
            lastTelegramID = bot.messages[num - 1].update_id;
            for (int i = 0; i < num; i++) {
              String chat = bot.messages[i].chat_id; String text = bot.messages[i].text;
              if (text == "/status") bot.sendMessage(chat, "Trạng thái tủ: " + String(sysStatus.servoOpen ? "MỞ" : "ĐÓNG"));
              else if (text == "/open") { servo.write(0); sysStatus.servoOpen = true; lastServoTime = millis(); publishStatus(); bot.sendMessage(chat, "Đã mở tủ"); }
              else if (text == "/close") { servo.write(85); sysStatus.servoOpen = false; publishStatus(); bot.sendMessage(chat, "Đã đóng tủ"); }
              else if (text == "/medicines") { bot.sendMessage(chat, "Đang tải..."); requestDataFromBackend("medicines", chat); }
              else if (text == "/logs") { bot.sendMessage(chat, "Đang tải..."); requestDataFromBackend("logs", chat); }
              else if (text == "/sensor") { bot.sendMessage(chat, "Đang tải..."); requestDataFromBackend("sensor", chat); }
            }
          }
          xSemaphoreGive(netMutex);
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(500)); 
  }
}

// =======================================================
// ============ SETUP & MAIN LOOP ========================
// =======================================================
void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n╔════════════════════════════════════╗");
  Serial.println("║  Smart Medicine Box v4.2 PRO RTOS  ║");
  Serial.println("╚════════════════════════════════════╝\n");

  netMutex = xSemaphoreCreateMutex();

  EEPROM.begin(EEPROM_SIZE);
  initHardware();

  String savedSSID = readEEPROM(SSID_ADDR);
  String savedPass = readEEPROM(PASS_ADDR);
  if (savedSSID.length() > 0) { ssid = savedSSID; pass = savedPass; }

  connectWiFi();

  if (sysStatus.wifiConnected) {
    Blynk.config(BLYNK_AUTH_TOKEN);
    ntp.begin(); ntp.update();
    telegramSecure.setInsecure();
    mqtt.setServer(mqttServer, mqttPort);
    mqtt.setCallback(mqttCallback);
    mqtt.setBufferSize(2048);
    reconnectMQTT();
    delay(1000);
    loadAllData();
  }

  xTaskCreatePinnedToCore(vSensorTask, "SensorTask", 10240, NULL, 10, &SensorTaskHandle, 0); 
  xTaskCreatePinnedToCore(vTelegramTask, "TeleTask", 10240, NULL, 5, &TelegramTaskHandle, 0); 
  xTaskCreatePinnedToCore(vHardwareTask, "HardTask", 10240, NULL, 10, &HardwareTaskHandle, 1); 
  xTaskCreatePinnedToCore(vNetworkTask, "NetTask", 10240, NULL, 8, &NetworkTaskHandle, 1); 

  Serial.println("✅ Khởi động thành công - Logic Đồng Bộ Tức Thì Sẵn Sàng.");
  sysStatus.uptime = millis();
}

void loop() {
  vTaskDelete(NULL); 
}

// =======================================================
// ============ CÁC HÀM TIỆN ÍCH (HELPER) ================
// =======================================================

void sendAll(String msg) {
  if (!sysStatus.wifiConnected) return;
  portENTER_CRITICAL(&queueSpinlock);
  if (msgQueueCount < MAX_MSG_QUEUE) {
    msgQueue[msgQueueCount++] = msg;
  }
  portEXIT_CRITICAL(&queueSpinlock);
}

void requestDataFromBackend(String command, String chatID) {
  if (!mqtt.connected()) return;
  DynamicJsonDocument doc(256); doc["type"] = "telegram_request"; doc["deviceID"] = deviceID;
  doc["command"] = command; doc["chatID"] = chatID;
  String msg; serializeJson(doc, msg);
  if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
    mqtt.publish("smartmedbox/request", msg.c_str());
    xSemaphoreGive(netMutex);
  }
}

void loadAllData() {
  if (!mqtt.connected()) return;
  DynamicJsonDocument doc(128); doc["type"] = "load_all"; doc["deviceID"] = deviceID;
  String msg; serializeJson(doc, msg);
  if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
    mqtt.publish("smartmedbox/request", msg.c_str());
    xSemaphoreGive(netMutex);
  }
}

void publishStatus() {
  if (!mqtt.connected()) return;
  DynamicJsonDocument doc(512); doc["type"] = "status"; doc["deviceID"] = deviceID; 
  doc["servoOpen"] = sysStatus.servoOpen; doc["wifiConnected"] = sysStatus.wifiConnected; 
  doc["mqttConnected"] = sysStatus.mqttConnected; doc["lastAccess"] = sysStatus.lastAccess; 
  doc["totalAccess"] = sysStatus.totalAccess; doc["reminderActive"] = reminder.active; 
  doc["reminderMissed"] = reminder.missed; doc["uptime"] = millis() / 1000; doc["timestamp"] = getTimestamp();
  doc["ledOn"] = (digitalRead(LED_PIN) == HIGH); doc["buzzerOn"] = (digitalRead(BUZZER_PIN) == HIGH);
  String msg; serializeJson(doc, msg); 
  
  if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
    mqtt.publish("smartmedbox/status", msg.c_str());
    if (Blynk.connected()) Blynk.virtualWrite(V2, sysStatus.servoOpen ? 1 : 0);
    xSemaphoreGive(netMutex);
  }
}

void publishLog(String uid, String action, String details, bool success) {
  if (!mqtt.connected()) return;
  DynamicJsonDocument doc(512); doc["type"] = "log"; doc["deviceID"] = deviceID; 
  doc["timestamp"] = getTimestamp(); doc["cardUID"] = uid; doc["action"] = action; 
  doc["servo"] = "Servo1"; doc["details"] = details; doc["success"] = success;
  String msg; serializeJson(doc, msg); 
  if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
    mqtt.publish("smartmedbox/logs", msg.c_str());
    xSemaphoreGive(netMutex);
  }
}

void publishSensor(int hr, int spo2) {
  if (!mqtt.connected()) return;
  DynamicJsonDocument doc(256); doc["type"] = "sensor"; doc["deviceID"] = deviceID; 
  doc["heartRate"] = hr; doc["spo2"] = spo2; doc["timestamp"] = getTimestamp();
  String msg; serializeJson(doc, msg); 
  if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
    mqtt.publish("smartmedbox/sensors", msg.c_str());
    xSemaphoreGive(netMutex);
  }
}

void updateMedicineQty(String medID, int newQty) {
  if (!mqtt.connected()) return;
  DynamicJsonDocument doc(256); doc["type"] = "update_quantity"; 
  doc["medicineID"] = medID; doc["quantity"] = newQty;
  String msg; serializeJson(doc, msg); 
  if (xSemaphoreTake(netMutex, pdMS_TO_TICKS(3000)) == pdTRUE) {
    mqtt.publish("smartmedbox/medicine_update", msg.c_str());
    xSemaphoreGive(netMutex);
  }
}

void connectWiFi() {
  if (ssid.length() == 0) return;
  Serial.print("[NET] 📡 Đang kết nối WiFi: "); Serial.println(ssid);
  WiFi.mode(WIFI_STA); WiFi.begin(ssid.c_str(), pass.c_str());
  int tries = 0; while (WiFi.status() != WL_CONNECTED && tries < 20) { delay(500); Serial.print("."); tries++; }
  if (WiFi.status() == WL_CONNECTED) {
    sysStatus.wifiConnected = true; Serial.println("\n[NET] ✅ Đã kết nối WiFi!");
  } else {
    sysStatus.wifiConnected = false; Serial.println("\n[NET] ❌ Kết nối WiFi thất bại.");
  }
}

void reconnectMQTT() {
  if (!sysStatus.wifiConnected || mqtt.connected()) return;
  Serial.print("[NET] 📤 Đang kết nối MQTT Broker... ");
  String clientID = deviceID + String(random(0xffff), HEX);
  if (mqtt.connect(clientID.c_str())) {
    mqtt.subscribe("smartmedbox/commands"); mqtt.subscribe("smartmedbox/config"); mqtt.subscribe("smartmedbox/data");
    sysStatus.mqttConnected = true; 
    Serial.println("OK");
    publishStatus();
  } else { 
    sysStatus.mqttConnected = false; 
    Serial.println("FAILED");
  }
}

void mqttCallback(char* topic, byte* payload, unsigned int len) {
  String msg = ""; for (unsigned int i = 0; i < len; i++) msg += (char)payload[i];
  String topicStr(topic); if (topicStr.startsWith("$SYS/") || msg.length() == 0 || msg[0] != '{') return;
  DynamicJsonDocument doc(2048); if (deserializeJson(doc, msg)) return;
  String type = doc["type"] | "";
  
  if (type == "control") {
    String action = doc["action"] | "";
    if (action == "open" && !sysStatus.servoOpen) { servo.write(0); sysStatus.servoOpen = true; digitalWrite(LED_PIN, HIGH); lastServoTime = millis(); sysStatus.lastAccess = getTimestamp(); sysStatus.totalAccess++; beep(100); publishStatus(); publishLog("WEB", "open", "Web", true); Serial.println("[MQTT] Lệnh: Mở tủ"); } 
    else if (action == "close" && sysStatus.servoOpen) { servo.write(85); sysStatus.servoOpen = false; digitalWrite(LED_PIN, LOW); beep(100); publishStatus(); publishLog("WEB", "close", "Web", true); Serial.println("[MQTT] Lệnh: Đóng tủ");} 
    else if (action == "buzzer_on") { digitalWrite(BUZZER_PIN, HIGH); publishLog("WEB", "buzzer_on", "Web", true); } 
    else if (action == "buzzer_off") { digitalWrite(BUZZER_PIN, LOW); publishLog("WEB", "buzzer_off", "Web", true); }
  } else if (type == "config") {
    if (doc.containsKey("servoTimeout")) servoTimeout = doc["servoTimeout"];
    if (doc.containsKey("lockRFIDOutsideReminder")) lockRFID = doc["lockRFIDOutsideReminder"];
  } else if (type == "telegram_response") {
     String chatID = doc["chatID"] | ""; String content = doc["content"] | "";
     if (chatID != "" && content != "") bot.sendMessage(chatID, content);
  } else if (type == "load_medicines") {
    medCount = doc["count"] | 0; if (medCount > MAX_MEDICINES) medCount = MAX_MEDICINES;
    for (int i = 0; i < medCount; i++) {
      JsonObject m = doc["medicines"][i]; medicines[i].id = m["_id"] | ""; medicines[i].name = m["name"] | ""; medicines[i].uid = m["uid"] | ""; medicines[i].closeUid = m["closeUid"] | ""; medicines[i].qty = m["quantity"] | 0; medicines[i].timeout = m["reminderTimeout"] | 2; medicines[i].numReminders = m["numReminders"] | 0; medicines[i].taken = false;
      for (int j = 0; j < medicines[i].numReminders && j < MAX_REMINDERS; j++) { medicines[i].times[j] = m["reminderTimes"][j] | ""; medicines[i].times[j].trim(); }
    }
    Serial.println("[MQTT] Đã tải xong danh sách thuốc.");
  } else if (type == "load_recipients") {
    recipientCount = doc["count"] | 0; if (recipientCount > MAX_RECIPIENTS) recipientCount = MAX_RECIPIENTS;
    for (int i = 0; i < recipientCount; i++) { recipients[i].chatID = doc["recipients"][i]["chatID"].as<String>(); recipients[i].active = true; }
    Serial.println("[MQTT] Đã tải xong danh sách người nhận Telegram.");
  }
}

void initHardware() {
  SPI.begin(SCK_PIN, MISO_PIN, MOSI_PIN, SS_PIN); rfid.PCD_Init();
  pinMode(BUZZER_PIN, OUTPUT); pinMode(LED_PIN, OUTPUT); pinMode(BUTTON_PIN, INPUT_PULLUP);
  servo.attach(SERVO_PIN); servo.write(85);
  Wire.begin(SDA_PIN, SCL_PIN); Wire.setClock(400000);
  if (sensor.begin(Wire, I2C_SPEED_FAST)) {
    sensor.setup(60, 4, 2, 100, 411, 4096);
    Serial.println("[HARDWARE] Cảm biến MAX30102 OK.");
  } else {
    Serial.println("[HARDWARE] LỖI: Không tìm thấy MAX30102.");
  }
}

void beep(int ms) { digitalWrite(BUZZER_PIN, HIGH); delay(ms); digitalWrite(BUZZER_PIN, LOW); }

String getTimestamp() {
  if (!ntp.isTimeSet()) return "N/A";
  time_t t = ntp.getEpochTime(); struct tm* ti = localtime(&t);
  char buf[20]; sprintf(buf, "%04d-%02d-%02d %02d:%02d:%02d", ti->tm_year + 1900, ti->tm_mon + 1, ti->tm_mday, ti->tm_hour, ti->tm_min, ti->tm_sec);
  return String(buf);
}

time_t parseTime(String hm) {
  if (hm.length() < 5) return 0;
  time_t now = ntp.getEpochTime(); struct tm t = *localtime(&now);
  t.tm_hour = hm.substring(0, 2).toInt(); t.tm_min = hm.substring(3, 5).toInt(); t.tm_sec = 0;
  return mktime(&t);
}

String readEEPROM(int addr) { String result = ""; for (int i=addr; i<addr+60; i++) { char c = EEPROM.read(i); if(c==0 || c==255) break; result += c; } return result; }
void writeEEPROM(int addr, String data) { for (int i=0; i<60; i++) EEPROM.write(addr+i, (i < data.length()) ? data[i] : 0); EEPROM.commit(); }