// ============================================================
// SMARTSTORES UNIVERSAL ESP32 NODE v3.1 (HIVEMQ CLOUD TLS)
// Existing hardware + dynamic metadata + standardized MQTT
// ============================================================

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <ESP32Servo.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <RTClib.h>
#include "HX711.h"
#include <math.h>

// ============================================================
// 1. WIFI CONFIG
// ============================================================
const char* WIFI_SSID     = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";
const int   WIFI_CHANNEL  = 6;

// ============================================================
// 2. HIVEMQ CLOUD
// ============================================================
const char* MQTT_HOST     = "cc50de8191cd476db9c89ddc0ae6bfc7.s1.eu.hivemq.cloud";
const int   MQTT_PORT     = 8883;

const char* MQTT_USERNAME = "admin";
const char* MQTT_PASSWORD = "12345678";

// ============================================================
// 3. DEVICE IDENTITY & TOPICS
// ============================================================
const char* DEVICE_ID   = "ESP32_STORE_01";
const char* DEVICE_NAME = "SmartStores Environment Node";

#define ROOT_TOPIC_STR "smartstore01"
const char* ROOT_TOPIC = ROOT_TOPIC_STR;

const char* TOPIC_STATUS    = ROOT_TOPIC_STR "/status";
const char* TOPIC_TELEMETRY = ROOT_TOPIC_STR "/telemetry";
const char* TOPIC_COMMAND   = ROOT_TOPIC_STR "/command";
const char* TOPIC_ACK       = ROOT_TOPIC_STR "/ack";
const char* TOPIC_EVENT     = ROOT_TOPIC_STR "/event";
const char* TOPIC_RULES     = ROOT_TOPIC_STR "/rules";
const char* TOPIC_ALERT     = ROOT_TOPIC_STR "/alert";
const char* TOPIC_SYNC_REQ  = ROOT_TOPIC_STR "/sync-request";

// ===================== CHÂN GPIO =====================
#define DHT_PIN        15
#define DHT_TYPE       DHT22
#define PIR_PIN        13
#define GAS_PIN        34
#define SOUND_PIN      35
#define LDR_PIN        32
#define FLAME_PIN      33
#define NTC_FRIDGE_PIN 36  // VP (ADC1)
#define POWER_PIN      39  // VN (ADC1)
#define TRIG_PIN       14
#define ECHO_PIN       27
#define HX711_DT       16
#define HX711_SCK      17
#define SERVO_PIN      18
#define BUZZER_PIN     19
#define LED_LIGHT      23
#define LED_FAN        25
#define LED_SPRINKLER  26
#define RELAY_COOLER   2
#define BTN_EMERGENCY  4
#define VAULT_SW_PIN   5

WiFiClientSecure espClient;
PubSubClient mqtt(espClient);
DHT dht(DHT_PIN, DHT_TYPE);
Servo doorServo;
LiquidCrystal_I2C lcd(0x27, 16, 2);
RTC_DS1307 rtc;
HX711 shelfScale;

// ===================== 6 THIẾT BỊ ĐỘC LẬP (AUTO / MANUAL RIÊNG) =====================
struct DeviceState { bool isAuto; bool isOn; };

DeviceState devDoor      = { true, false };
DeviceState devFan       = { true, false };
DeviceState devLight     = { true, false };
DeviceState devSprinkler = { true, false };
DeviceState devAlarm     = { true, false };
DeviceState devCooler    = { true, false };

// ===================== NGƯỠNG TỰ ĐỘNG HÓA =====================
float maxTemp           = 28.0;
float maxHumidity       = 75.0;
float maxFridgeTemp     = 8.0;
int   maxPowerWatts     = 3500;
float minShelfWeightKg  = 1.0;
int   maxSmoke          = 60;
int   maxFlame          = 70;
int   maxSound          = 80;
int   minLight          = 40;
int   minShelfStock     = 20;
bool  securityNightMode = false;

// ===================== TRẠNG THÁI CẢM BIẾN (MẶC ĐỊNH ĐỌC THẬT TRÊN WOKWI) =====================
bool  autoDemoMode      = false; // FALSE = đọc trực tiếp cảm biến thật trên Wokwi
bool  demoFireActive    = false;
unsigned long demoTick  = 0;
unsigned long demoMotionEndTime = 0;
unsigned long demoRestockAtTime = 0;

int   visitorCount      = 0;
bool  lastPirState      = false;
bool  emergencyLatched  = false;
bool  dhtOk             = true;
bool  ultrasonicOk      = true;
bool  rtcOk             = false;
bool  isFireDanger      = false;

float lastValidTemp     = 26.5;
float lastValidHum      = 60.0;
float fridgeTemp        = 4.5;
int   powerWatts        = 1200;
float shelfWeightKg     = 3.20;
bool  vaultOpen         = false;
int   smokeLevel        = 0;
int   flameLevel        = 0;
int   soundDb           = 45;
int   lightLevel        = 65;
int   shelfStock        = 75;
bool  motion            = false;
char  rtcTimeStr[12]    = "00:00:00";

// Bộ nhớ snapshot để phát hiện thay đổi tức thời -> đẩy lên Frontend ngay lập tức
float prevTemp          = -999;
float prevHum           = -999;
float prevFridge        = -999;
int   prevPower         = -999;
float prevWeight        = -999;
int   prevSmoke         = -999;
int   prevFlame         = -999;
int   prevSound         = -999;
int   prevLight         = -999;
int   prevShelf         = -999;
int   prevVisitors      = -1;
bool  prevMotion        = false;
bool  prevVault         = false;
bool  prevFire          = false;
bool  prevAutoDemo      = false;
bool  stateDirty        = true;

int   lastServoAngle    = -1;
bool  alarmBeepState    = false;
bool  wifiWasConnected  = false;
String serialInputBuf   = "";

unsigned long lastMotionTime        = 0;
unsigned long lastVisitorCountTime  = 0;
unsigned long lastPublishTime       = 0;
unsigned long lastLcdUpdateTime     = 0;
unsigned long lastDhtReadTime       = 0;
unsigned long lastSensorReadTime    = 0;
unsigned long lastDemoUpdateTime    = 0;
unsigned long lastAlertTime         = 0;
unsigned long lastCriticalAlertTime = 0;
unsigned long lastBuzzerToggleTime  = 0;
unsigned long lastWifiRetryTime     = 0;
unsigned long lastMqttRetryTime     = 0;

// ===================== TIỆN ÍCH LOG & MQTT =====================
void updateRtcString() {
  if (rtcOk) {
    DateTime now = rtc.now();
    snprintf(rtcTimeStr, sizeof(rtcTimeStr), "%02d:%02d:%02d", now.hour(), now.minute(), now.second());
  } else {
    unsigned long s = millis() / 1000;
    snprintf(rtcTimeStr, sizeof(rtcTimeStr), "%02lu:%02lu:%02lu", (s / 3600) % 24, (s / 60) % 60, s % 60);
  }
}

void logMsg(const char* tag, const char* detail) {
  updateRtcString();
  Serial.printf("[%s][%-5s] %s\n", rtcTimeStr, tag, detail);
}

void publishAlert(const char* type, const char* severity, const char* msg) {
  unsigned long now = millis();
  bool isCritical = (strcmp(severity, "CRITICAL") == 0);
  if (isCritical) {
    if (lastCriticalAlertTime != 0 && (now - lastCriticalAlertTime < 5000)) return;
    lastCriticalAlertTime = now;
  } else {
    if (lastAlertTime != 0 && (now - lastAlertTime < 8000)) return;
    lastAlertTime = now;
  }

  logMsg("ALERT", msg);
  if (!mqtt.connected()) return;

  StaticJsonDocument<320> doc;
  doc["nodeId"]    = DEVICE_ID;
  doc["alertType"] = type;
  doc["severity"]  = severity;
  doc["message"]   = msg;
  char buf[320];
  serializeJson(doc, buf);
  mqtt.publish(TOPIC_ALERT, buf);
}

void publishAutoEvent(const char* deviceCode, bool newState, const char* reason) {
  stateDirty = true;
  char line[128];
  snprintf(line, sizeof(line), "%s -> %s (%s)", deviceCode, newState ? "ON" : "OFF", reason);
  logMsg("AUTO", line);

  if (!mqtt.connected()) return;
  StaticJsonDocument<256> doc;
  doc["nodeId"]     = DEVICE_ID;
  doc["deviceCode"] = deviceCode;
  doc["isOn"]       = newState;
  doc["mode"]       = "AUTO";
  doc["source"]     = "ESP32_AUTO";
  doc["reason"]     = reason;
  char buf[256];
  serializeJson(doc, buf);
  mqtt.publish(TOPIC_EVENT, buf);
}

void publishAck(const char* commandId, const char* deviceCode, const char* status,
                const char* mode, bool isOn, const char* note) {
  char line[128];
  snprintf(line, sizeof(line), "ACK %s [%s] %s/%s -> %s", commandId, deviceCode, mode, isOn ? "ON" : "OFF", status);
  logMsg("CMD", line);

  if (!mqtt.connected()) return;
  StaticJsonDocument<384> doc;
  doc["nodeId"]     = DEVICE_ID;
  doc["commandId"]  = commandId;
  doc["deviceCode"] = deviceCode;
  doc["ackStatus"]  = status;
  doc["mode"]       = mode;
  doc["isOn"]       = isOn;
  doc["note"]       = note;
  char buf[384];
  serializeJson(doc, buf);
  mqtt.publish(TOPIC_ACK, buf);
}

DeviceState* getDevicePtr(const String& code) {
  if (code == "door")      return &devDoor;
  if (code == "fan")       return &devFan;
  if (code == "light")     return &devLight;
  if (code == "sprinkler") return &devSprinkler;
  if (code == "alarm")     return &devAlarm;
  if (code == "cooler")    return &devCooler;
  return nullptr;
}

void applyOutputs() {
  digitalWrite(LED_LIGHT,     devLight.isOn ? HIGH : LOW);
  digitalWrite(LED_FAN,       devFan.isOn ? HIGH : LOW);
  digitalWrite(LED_SPRINKLER, devSprinkler.isOn ? HIGH : LOW);
  digitalWrite(RELAY_COOLER,  devCooler.isOn ? HIGH : LOW);

  int targetAngle = devDoor.isOn ? 90 : 0;
  if (targetAngle != lastServoAngle) {
    doorServo.write(targetAngle);
    lastServoAngle = targetAngle;
  }

  if (devAlarm.isOn) {
    if (millis() - lastBuzzerToggleTime >= 500) {
      lastBuzzerToggleTime = millis();
      alarmBeepState = !alarmBeepState;
      if (alarmBeepState) tone(BUZZER_PIN, 1800);
      else noTone(BUZZER_PIN);
    }
  } else if (alarmBeepState) {
    noTone(BUZZER_PIN);
    alarmBeepState = false;
  }
}

void printLcdLine(uint8_t row, const char* text) {
  char buf[17];
  snprintf(buf, sizeof(buf), "%-16.16s", text);
  lcd.setCursor(0, row);
  lcd.print(buf);
}

void updateLcd() {
  if (isFireDanger) {
    printLcdLine(0, "!! FIRE ALERT !!");
    printLcdLine(1, "SPRINKLER ACTIVE");
  } else if (securityNightMode) {
    printLcdLine(0, "NIGHT SECURITY");
    printLcdLine(1, devAlarm.isOn ? "INTRUDER ALERT!" : "ARMED & LOCKED");
  } else {
    char row0[24], row1[24];
    snprintf(row0, sizeof(row0), "T:%.1f F:%.1f %s", lastValidTemp, fridgeTemp, autoDemoMode ? "SIM" : "PHY");
    snprintf(row1, sizeof(row1), "%dW %.1fkg K:%d", powerWatts, shelfWeightKg, visitorCount);
    printLcdLine(0, row0);
    printLcdLine(1, row1);
  }
}

void snapshotSensors() {
  prevTemp     = lastValidTemp;
  prevHum      = lastValidHum;
  prevFridge   = fridgeTemp;
  prevPower    = powerWatts;
  prevWeight   = shelfWeightKg;
  prevSmoke    = smokeLevel;
  prevFlame    = flameLevel;
  prevSound    = soundDb;
  prevLight    = lightLevel;
  prevShelf    = shelfStock;
  prevVisitors = visitorCount;
  prevMotion   = motion;
  prevVault    = vaultOpen;
  prevFire     = isFireDanger;
  prevAutoDemo = autoDemoMode;
  stateDirty   = false;
}

bool hasSignificantChange() {
  if (stateDirty) return true;
  if (fabs(lastValidTemp - prevTemp) >= 0.3) return true;
  if (fabs(lastValidHum - prevHum) >= 1.5) return true;
  if (fabs(fridgeTemp - prevFridge) >= 0.4) return true;
  if (abs(powerWatts - prevPower) >= 80) return true;
  if (fabs(shelfWeightKg - prevWeight) >= 0.08) return true;
  if (abs(smokeLevel - prevSmoke) >= 2) return true;
  if (abs(flameLevel - prevFlame) >= 2) return true;
  if (abs(soundDb - prevSound) >= 3) return true;
  if (abs(lightLevel - prevLight) >= 3) return true;
  if (abs(shelfStock - prevShelf) >= 3) return true;
  if (visitorCount != prevVisitors) return true;
  if (motion != prevMotion) return true;
  if (vaultOpen != prevVault) return true;
  if (isFireDanger != prevFire) return true;
  if (autoDemoMode != prevAutoDemo) return true;
  return false;
}

void publishTelemetryNow(bool printLog = false) {
  updateRtcString();
  snapshotSensors();
  lastPublishTime = millis();

  if (printLog) {
    Serial.printf("[%s][%s  ] T:%.1fC H:%.0f%% TuMat:%.1fC Dien:%dW Can:%.2fkg Ke:%d%% Kh:%d L:%d%% S:%d%% F:%d%% | %s\n",
                  rtcTimeStr, autoDemoMode ? "SIM" : "PHY", lastValidTemp, lastValidHum, fridgeTemp,
                  powerWatts, shelfWeightKg, shelfStock, visitorCount, lightLevel, smokeLevel, flameLevel,
                  mqtt.connected() ? "HIVEMQ:ON" : "HIVEMQ:OFF");
  }

  if (!mqtt.connected()) return;

  StaticJsonDocument<1024> doc;
  doc["nodeId"]            = DEVICE_ID;
  doc["deviceId"]          = DEVICE_ID;
  doc["deviceName"]        = DEVICE_NAME;
  doc["rtcTime"]           = rtcTimeStr;
  doc["autoDemoMode"]      = autoDemoMode;
  doc["sensorMode"]        = autoDemoMode ? "DEMO" : "REAL";
  doc["temperature"]       = round(lastValidTemp * 10) / 10.0;
  doc["humidity"]          = round(lastValidHum * 10) / 10.0;
  doc["fridgeTemp"]        = round(fridgeTemp * 10) / 10.0;
  doc["powerWatts"]        = powerWatts;
  doc["shelfWeightKg"]     = round(shelfWeightKg * 100) / 100.0;
  doc["vaultOpen"]         = vaultOpen;
  doc["smokeLevel"]        = smokeLevel;
  doc["flameLevel"]        = flameLevel;
  doc["soundLevel"]        = soundDb;
  doc["lightLevel"]        = lightLevel;
  doc["shelfStockPercent"] = shelfStock;
  doc["visitorCount"]      = visitorCount;
  doc["motionDetected"]    = motion;
  doc["securityNightMode"] = securityNightMode;
  doc["isFireDanger"]      = isFireDanger;

  JsonObject health = doc.createNestedObject("sensorHealth");
  health["dhtOk"]        = dhtOk;
  health["ultrasonicOk"] = ultrasonicOk;
  health["rtcOk"]        = rtcOk;

  JsonObject devs = doc.createNestedObject("devices");
  devs["door"]["mode"]      = devDoor.isAuto ? "AUTO" : "MANUAL";      devs["door"]["isOn"]      = devDoor.isOn;
  devs["fan"]["mode"]       = devFan.isAuto ? "AUTO" : "MANUAL";       devs["fan"]["isOn"]       = devFan.isOn;
  devs["light"]["mode"]     = devLight.isAuto ? "AUTO" : "MANUAL";     devs["light"]["isOn"]     = devLight.isOn;
  devs["sprinkler"]["mode"] = devSprinkler.isAuto ? "AUTO" : "MANUAL"; devs["sprinkler"]["isOn"] = devSprinkler.isOn;
  devs["alarm"]["mode"]     = devAlarm.isAuto ? "AUTO" : "MANUAL";     devs["alarm"]["isOn"]     = devAlarm.isOn;
  devs["cooler"]["mode"]    = devCooler.isAuto ? "AUTO" : "MANUAL";    devs["cooler"]["isOn"]    = devCooler.isOn;

  char payload[1024];
  serializeJson(doc, payload);
  mqtt.publish(TOPIC_TELEMETRY, payload);
}

// ===================== ĐỌC CẢM BIẾN VẬT LÝ TRÊN WOKWI =====================
int readShelfStockPercent() {
  digitalWrite(TRIG_PIN, LOW);  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long duration = pulseIn(ECHO_PIN, HIGH, 20000);
  if (duration == 0) { ultrasonicOk = false; return 0; }
  ultrasonicOk = true;
  float dist = duration * 0.0343 / 2.0;
  return constrain(map((int)constrain(dist, 5, 38), 5, 38, 100, 0), 0, 100);
}

void readPhysicalWokwiSensors() {
  unsigned long now = millis();

  // DHT22 đọc mỗi 1.5 giây
  if (now - lastDhtReadTime >= 1500) {
    lastDhtReadTime = now;
    float rt = dht.readTemperature();
    float rh = dht.readHumidity();
    if (isnan(rt) || isnan(rh)) {
      if (dhtOk) {
        dhtOk = false;
        stateDirty = true;
        publishAlert("SENSOR_FAULT", "WARNING", "Cam bien DHT22 mat tin hieu! Hay chuyen Quat sang MANUAL.");
      }
    } else {
      dhtOk = true;
      lastValidTemp = rt;
      lastValidHum  = rh;
    }
  }

  // Các cảm biến còn lại đọc mỗi 250ms để phản hồi mượt khi kéo trên Wokwi
  if (now - lastSensorReadTime >= 250) {
    lastSensorReadTime = now;

    motion     = (digitalRead(PIR_PIN) == HIGH);
    vaultOpen  = (digitalRead(VAULT_SW_PIN) == HIGH);
    smokeLevel = map(analogRead(GAS_PIN), 0, 4095, 0, 100);
    flameLevel = map(analogRead(FLAME_PIN), 0, 4095, 0, 100);
    soundDb    = map(analogRead(SOUND_PIN), 0, 4095, 35, 110);
    lightLevel = map(4095 - analogRead(LDR_PIN), 0, 4095, 0, 100);
    powerWatts = map(analogRead(POWER_PIN), 0, 4095, 300, 4500);
    shelfStock = readShelfStockPercent();

    // Cảm biến nhiệt độ NTC tủ mát (Beta = 3950, 12-bit ADC ESP32)
    int rawNtc = analogRead(NTC_FRIDGE_PIN);
    if (rawNtc > 5 && rawNtc < 4090) {
      fridgeTemp = 1.0 / (log(1.0 / (4095.0 / rawNtc - 1.0)) / 3950.0 + 1.0 / 298.15) - 273.15;
    }

    // Cân điện tử HX711 5kg
    if (shelfScale.is_ready()) {
      shelfWeightKg = max(0.0f, shelfScale.get_units(1));
    }

    // Đếm khách vào cửa hàng (chống lặp 4 giây)
    if (motion && !lastPirState && !securityNightMode && (now - lastVisitorCountTime > 4000)) {
      visitorCount++;
      lastVisitorCountTime = now;
      stateDirty = true;
    }
    if (motion) lastMotionTime = now;
    lastPirState = motion;
  }
}

void updateAutoDemoSensors() {
  unsigned long now = millis();
  demoTick++;

  dhtOk = true;
  float waveT = 27.4 + sin(demoTick * 0.25) * 3.1 + random(-2, 3) * 0.1;
  lastValidTemp = constrain(lastValidTemp * 0.65 + (waveT + (devFan.isOn ? -1.4 : 0.4)) * 0.35, 22.5, 33.5);
  lastValidHum  = constrain(66.0 + cos(demoTick * 0.20) * 11.5 + random(-2, 3), 48.0, 82.0);

  float fridgeWave = 6.2 + sin(demoTick * 0.22) * 3.1 + (devCooler.isOn ? -1.8 : 0.7);
  fridgeTemp = constrain(fridgeTemp * 0.6 + fridgeWave * 0.4, 2.0, 11.5);

  int activeLoad = 650
    + (devFan.isOn ? 1150 : 0)
    + (devCooler.isOn ? 950 : 0)
    + (devLight.isOn ? 420 : 0)
    + (devSprinkler.isOn ? 600 : 0)
    + random(-80, 140);
  powerWatts = constrain(activeLoad, 450, 4200);
  lightLevel = constrain((int)(52 + sin(demoTick * 0.18) * 34 + random(-3, 4)), 12, 95);

  if (demoFireActive) {
    smokeLevel = random(78, 95);
    flameLevel = random(80, 96);
  } else {
    smokeLevel = random(7, 19);
    flameLevel = random(2, 11);
  }

  vaultOpen = (digitalRead(VAULT_SW_PIN) == HIGH);

  if (!securityNightMode && demoMotionEndTime == 0 && (demoTick % 4 == 0) && random(0, 100) < 75) {
    motion = true;
    visitorCount++;
    lastMotionTime = now;
    demoMotionEndTime = now + 3500;
    shelfStock = max(8, shelfStock - (int)random(7, 15));
    shelfWeightKg = max(0.35f, shelfWeightKg - (random(25, 65) / 100.0f));
    ultrasonicOk = true;
  }
  if (demoMotionEndTime != 0 && now >= demoMotionEndTime) {
    motion = false;
    demoMotionEndTime = 0;
  }
  if ((shelfStock <= minShelfStock || shelfWeightKg <= minShelfWeightKg) && demoRestockAtTime == 0) {
    demoRestockAtTime = now + 16000;
  }
  if (demoRestockAtTime != 0 && now >= demoRestockAtTime) {
    shelfStock = 94;
    shelfWeightKg = 4.65;
    demoRestockAtTime = 0;
  }
  soundDb = motion ? random(64, 87) : random(42, 57);
}

// ===================== ĐÁNH GIÁ LOGIC TỰ ĐỘNG HÓA ĐỘC LẬP 6 THIẾT BỊ =====================
void evaluateAutomation(bool emitAlerts = true) {
  unsigned long now = millis();
  isFireDanger = (smokeLevel >= maxSmoke) || (flameLevel >= maxFlame) || (dhtOk && lastValidTemp >= 55.0) || emergencyLatched;

  // 1. Relay Máy nén Tủ mát (24/7 theo NTC)
  if (devCooler.isAuto) {
    if (!devCooler.isOn && fridgeTemp >= maxFridgeTemp) {
      devCooler.isOn = true;
      publishAutoEvent("cooler", true, "Tu mat tang nhiet -> bat may nen lam lanh");
    } else if (devCooler.isOn && fridgeTemp <= maxFridgeTemp - 2.0) {
      devCooler.isOn = false;
      publishAutoEvent("cooler", false, "Tu mat dat chuan lanh -> tat may nen");
    }
  }
  if (emitAlerts && fridgeTemp >= maxFridgeTemp + 2.0) {
    publishAlert("COLD_CHAIN", "WARNING", "CANH BAO KHO LANH! Nhiet do tu mat vuot nguong bao quan.");
  }
  if (emitAlerts && powerWatts >= maxPowerWatts) {
    publishAlert("OVERLOAD", "CRITICAL", "QUA TAI DIEN NANG! Cong suat vuot nguong an toan.");
  }

  // 2. Cụm PCCC & An ninh & Môi trường (chỉ tác động lên thiết bị đang ở chế độ AUTO)
  if (isFireDanger) {
    if (emitAlerts) publishAlert("FIRE", "CRITICAL", "PHAT HIEN CHAY/KHOI! Kich hoat Sprinkler & mo cua thoat hiem.");
    if (devSprinkler.isAuto && !devSprinkler.isOn) { devSprinkler.isOn = true; publishAutoEvent("sprinkler", true, "PCCC khan cap"); }
    if (devAlarm.isAuto && !devAlarm.isOn)         { devAlarm.isOn = true;     publishAutoEvent("alarm", true, "Bao dong PCCC"); }
    if (devDoor.isAuto && !devDoor.isOn)           { devDoor.isOn = true;      publishAutoEvent("door", true, "Mo cua thoat hiem"); }
    if (devLight.isAuto && !devLight.isOn)         { devLight.isOn = true;     publishAutoEvent("light", true, "Den thoat hiem"); }
  } else {
    if (devSprinkler.isAuto && devSprinkler.isOn) {
      devSprinkler.isOn = false;
      publishAutoEvent("sprinkler", false, "Chi so khoi/lua da an toan");
    }

    if (securityNightMode) {
      if (devDoor.isAuto && devDoor.isOn) { devDoor.isOn = false; publishAutoEvent("door", false, "Khoa cua ban dem"); }
      if (devFan.isAuto && devFan.isOn)   { devFan.isOn = false;  publishAutoEvent("fan", false, "Tat dieu hoa ban dem"); }

      bool breach = motion || soundDb >= 65 || vaultOpen;
      if (devAlarm.isAuto && devAlarm.isOn != breach) {
        devAlarm.isOn = breach;
        publishAutoEvent("alarm", breach, vaultOpen ? "Ket thu ngan bi mo ban dem!" : (breach ? "Phat hien dot nhap ban dem" : "An toan ban dem"));
      }
      if (emitAlerts && breach) {
        publishAlert(vaultOpen ? "VAULT_BREACH" : "INTRUSION", "CRITICAL",
                     vaultOpen ? "CANH BAO KET THU NGAN BI MO TRAI PHEP!" : "CANH BAO DOT NHAP BAN DEM!");
      }
      if (devLight.isAuto && devLight.isOn != breach) {
        devLight.isOn = breach;
        publishAutoEvent("light", breach, breach ? "Bat den canh bao trom" : "Tat den ban dem");
      }
    } else {
      if (devAlarm.isAuto && devAlarm.isOn) {
        devAlarm.isOn = false;
        publishAutoEvent("alarm", false, "Tro ve trang thai an toan");
      }

      // Cửa kéo tự động (PIR)
      if (devDoor.isAuto) {
        if (motion && !devDoor.isOn) {
          devDoor.isOn = true;
          publishAutoEvent("door", true, "Phat hien khach -> mo cua keo");
        } else if (!motion && devDoor.isOn && (now - lastMotionTime > 4000)) {
          devDoor.isOn = false;
          publishAutoEvent("door", false, "Khong con khach -> tu dong cua");
        }
      }

      // Quạt / Điều hòa (DHT22 - có hysteresis 1.5 độ C)
      if (devFan.isAuto && dhtOk) {
        if (!devFan.isOn && (lastValidTemp >= maxTemp || lastValidHum >= maxHumidity)) {
          devFan.isOn = true;
          publishAutoEvent("fan", true, "Nhiet do / Do am vuot nguong");
        } else if (devFan.isOn && (lastValidTemp <= maxTemp - 1.5 && lastValidHum < maxHumidity - 4.0)) {
          devFan.isOn = false;
          publishAutoEvent("fan", false, "Nhiet do / Do am da on dinh");
        }
      }

      // Đèn cửa hàng (LDR)
      if (devLight.isAuto) {
        if (!devLight.isOn && lightLevel <= minLight) {
          devLight.isOn = true;
          publishAutoEvent("light", true, "Anh sang thap -> tu bat den");
        } else if (devLight.isOn && lightLevel >= minLight + 8) {
          devLight.isOn = false;
          publishAutoEvent("light", false, "Du anh sang tu nhien -> tat den");
        }
      }

      if (emitAlerts && soundDb >= maxSound) {
        publishAlert("NOISE", "WARNING", "Do on trong cua hang vuot nguong cho phep!");
      }
      if (emitAlerts && (shelfStock <= minShelfStock || shelfWeightKg <= minShelfWeightKg)) {
        publishAlert("LOW_STOCK", "WARNING", "Ke hang sap het (sieu am / can dien tu)!");
      }
    }
  }
}

// ===================== XỬ LÝ LỆNH TỪ BACKEND / FRONTEND (ĐỒNG BỘ TỨC THỜI) =====================
void mqttCallback(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<1024> doc;
  if (deserializeJson(doc, payload, length)) return;

  String t = String(topic);
  const char* cmdId = doc["commandId"] | "EXTERNAL_CMD";

  if (t == TOPIC_COMMAND) {
    String action = doc["action"] | "CONTROL_DEVICE";

    if (action == "SET_SENSOR_MODE") {
      autoDemoMode = doc["autoDemoMode"] | false;
      demoFireActive = false;
      if (!autoDemoMode) {
        lastDhtReadTime = 0;
        lastSensorReadTime = 0;
        readPhysicalWokwiSensors();
      }
      evaluateAutomation(false);
      applyOutputs();
      updateLcd();
      publishAck(cmdId, "system", "EXECUTED", autoDemoMode ? "DEMO" : "REAL", autoDemoMode,
                 autoDemoMode ? "Da bat che do Auto-Demo (SIM)" : "Da chuyen sang doc cam bien that Wokwi (PHY)");
      publishTelemetryNow(true);
      return;
    }

    if (action == "RESET_EMERGENCY") {
      emergencyLatched = false;
      demoFireActive = false;
      devSprinkler.isOn = false;
      devAlarm.isOn = false;

      bool stillHotPhysically = (!autoDemoMode) &&
                                (smokeLevel >= maxSmoke || flameLevel >= maxFlame || (dhtOk && lastValidTemp >= 55.0));
      if (stillHotPhysically) {
        devSprinkler.isAuto = false;
        devAlarm.isAuto = false;
      }
      evaluateAutomation(false);
      applyOutputs();
      updateLcd();
      publishAck(cmdId, "emergency", "EXECUTED", stillHotPhysically ? "MANUAL" : "AUTO", false,
                 stillHotPhysically ? "Da tat khan cap (hay ha MQ-2/Flame/DHT tren Wokwi roi bat lai AUTO)" : "Da tat khan cap PCCC");
      publishTelemetryNow(true);
      return;
    }

    if (action == "BULK_MODE") {
      String mode = doc["mode"] | "AUTO";
      bool toAuto = (mode == "AUTO");
      devDoor.isAuto = devFan.isAuto = devLight.isAuto = devSprinkler.isAuto = devAlarm.isAuto = devCooler.isAuto = toAuto;
      if (toAuto) evaluateAutomation(false);
      applyOutputs();
      updateLcd();
      publishAck(cmdId, "all", "EXECUTED", mode.c_str(), false, "Da doi che do toan bo 6 thiet bi");
      publishTelemetryNow(true);
      return;
    }

    if (action == "SYNC_STATE") {
      JsonObject devs = doc["devices"];
      const char* keys[6] = { "door", "fan", "light", "sprinkler", "alarm", "cooler" };
      for (int i = 0; i < 6; i++) {
        if (devs.containsKey(keys[i])) {
          DeviceState* ptr = getDevicePtr(keys[i]);
          String m = devs[keys[i]]["mode"] | "AUTO";
          ptr->isAuto = (m == "AUTO");
          if (!ptr->isAuto) ptr->isOn = devs[keys[i]]["isOn"] | false;
        }
      }
      evaluateAutomation(false);
      applyOutputs();
      updateLcd();
      logMsg("SYNC", "Da dong bo 6 thiet bi tu Backend -> Wokwi");
      publishTelemetryNow(true);
      return;
    }

    // Điều khiển đích danh 1 thiết bị (đổi AUTO/MANUAL hoặc Bật/Tắt)
    String code = doc["deviceCode"] | "";
    DeviceState* dev = getDevicePtr(code);
    if (!dev) {
      publishAck(cmdId, code.c_str(), "REJECTED", "UNKNOWN", false, "Ma thiet bi khong ton tai");
      return;
    }

    if (doc.containsKey("mode")) {
      dev->isAuto = (doc["mode"].as<String>() == "AUTO");
    }

    if (doc.containsKey("isOn")) {
      bool requestedOn = doc["isOn"];
      if (dev->isAuto && (doc["forceManual"] | true)) {
        dev->isAuto = false;
      }
      if (!dev->isAuto) {
        dev->isOn = requestedOn;
      } else {
        publishAck(cmdId, code.c_str(), "REJECTED", "AUTO", dev->isOn, "Thiet bi dang o che do AUTO");
        return;
      }
    } else if (dev->isAuto) {
      evaluateAutomation(false);
    }

    applyOutputs();
    updateLcd();
    publishAck(cmdId, code.c_str(), "EXECUTED", dev->isAuto ? "AUTO" : "MANUAL", dev->isOn, "Thuc thi & dong bo thanh cong");
    publishTelemetryNow(true);
  }

  if (t == TOPIC_RULES) {
    if (doc.containsKey("maxTemp"))           maxTemp = doc["maxTemp"];
    if (doc.containsKey("maxHumidity"))       maxHumidity = doc["maxHumidity"];
    if (doc.containsKey("maxFridgeTemp"))     maxFridgeTemp = doc["maxFridgeTemp"];
    if (doc.containsKey("maxPowerWatts"))     maxPowerWatts = doc["maxPowerWatts"];
    if (doc.containsKey("minShelfWeightKg"))  minShelfWeightKg = doc["minShelfWeightKg"];
    if (doc.containsKey("maxSmoke"))          maxSmoke = doc["maxSmoke"];
    if (doc.containsKey("maxFlame"))          maxFlame = doc["maxFlame"];
    if (doc.containsKey("maxSound"))          maxSound = doc["maxSound"];
    if (doc.containsKey("minLight"))          minLight = doc["minLight"];
    if (doc.containsKey("minShelfStock"))     minShelfStock = doc["minShelfStock"];
    if (doc.containsKey("securityNightMode")) securityNightMode = doc["securityNightMode"];

    evaluateAutomation(false);
    applyOutputs();
    updateLcd();
    publishAck(cmdId, "rules", "EXECUTED", "AUTO", securityNightMode, "Da ap dung nguong moi len Wokwi");
    publishTelemetryNow(true);
  }
}

void maintainNetwork() {
  if (WiFi.status() != WL_CONNECTED) {
    wifiWasConnected = false;
    if (millis() - lastWifiRetryTime >= 15000) {
      lastWifiRetryTime = millis();
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD, WIFI_CHANNEL);
    }
    return;
  }
  if (!wifiWasConnected) {
    wifiWasConnected = true;
    logMsg("NET", "WiFi Wokwi-GUEST da ket noi!");
  }

  if (!mqtt.connected()) {
    if (millis() - lastMqttRetryTime >= 4000) {
      lastMqttRetryTime = millis();
      String cid = String(DEVICE_ID) + "-" + String((uint32_t)esp_random(), HEX);

      char lwt[160];
      snprintf(lwt, sizeof(lwt),
               "{\"nodeId\":\"%s\",\"deviceId\":\"%s\",\"deviceName\":\"%s\",\"online\":false}",
               DEVICE_ID, DEVICE_ID, DEVICE_NAME);

      if (mqtt.connect(cid.c_str(), MQTT_USERNAME, MQTT_PASSWORD, TOPIC_STATUS, 1, true, lwt)) {
        logMsg("NET", "HiveMQ Cloud TLS ket noi THANH CONG!");

        char onlineMsg[160];
        snprintf(onlineMsg, sizeof(onlineMsg),
                 "{\"nodeId\":\"%s\",\"deviceId\":\"%s\",\"deviceName\":\"%s\",\"online\":true}",
                 DEVICE_ID, DEVICE_ID, DEVICE_NAME);
        mqtt.publish(TOPIC_STATUS, onlineMsg, true);

        mqtt.subscribe(TOPIC_COMMAND);
        mqtt.subscribe(TOPIC_RULES);

        char syncMsg[96];
        snprintf(syncMsg, sizeof(syncMsg), "{\"nodeId\":\"%s\",\"deviceId\":\"%s\"}", DEVICE_ID, DEVICE_ID);
        mqtt.publish(TOPIC_SYNC_REQ, syncMsg);
        stateDirty = true;
      } else {
        char err[80];
        snprintf(err, sizeof(err), "HiveMQ ket noi that bai, rc=%d. Thu lai sau 4s...", mqtt.state());
        logMsg("NET", err);
      }
    }
  } else {
    mqtt.loop();
  }
}

void setup() {
  Serial.begin(115200);
  randomSeed(esp_random());

  pinMode(PIR_PIN, INPUT);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(LED_LIGHT, OUTPUT);
  pinMode(LED_FAN, OUTPUT);
  pinMode(LED_SPRINKLER, OUTPUT);
  pinMode(RELAY_COOLER, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(BTN_EMERGENCY, INPUT_PULLUP);
  pinMode(VAULT_SW_PIN, INPUT_PULLUP);

  dht.begin();
  Wire.begin(21, 22);
  rtcOk = rtc.begin();
  if (rtcOk && !rtc.isrunning()) rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));

  shelfScale.begin(HX711_DT, HX711_SCK);
  shelfScale.set_scale(420.0);

  ESP32PWM::allocateTimer(0);
  doorServo.setPeriodHertz(50);
  doorServo.attach(SERVO_PIN, 500, 2400);
  doorServo.write(0);
  lastServoAngle = 0;

  lcd.init();
  lcd.backlight();
  printLcdLine(0, "SMART STORE V3.1");
  printLcdLine(1, "HIVEMQ CLOUD TLS");

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, WIFI_CHANNEL);
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 8000) delay(250);
  lastWifiRetryTime = millis();

  // Cấu hình TLS cho HiveMQ Cloud (cổng 8883)
  espClient.setInsecure();
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1536);
  mqtt.setKeepAlive(30);
  mqtt.setCallback(mqttCallback);

  // Đọc cảm biến thật lần đầu ngay khi khởi động
  readPhysicalWokwiSensors();
  logMsg("SYS", "San sang! HiveMQ TLS (8883) | Topic goc: smartstore01 | Che do: PHY. Go 'demo on' neu muon chay ao.");
}

void loop() {
  maintainNetwork();

  unsigned long now = millis();

  // Lệnh nhanh trên Serial Monitor
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') {
      serialInputBuf.trim();
      serialInputBuf.toLowerCase();
      if (serialInputBuf == "demo on")  { autoDemoMode = true;  stateDirty = true; logMsg("SYS", "Che do AUTO-DEMO (SIM)"); }
      if (serialInputBuf == "demo off") { autoDemoMode = false; stateDirty = true; logMsg("SYS", "Che do CAM BIEN THAT (PHY)"); }
      if (serialInputBuf == "fire")     { demoFireActive = true; emergencyLatched = true; stateDirty = true; }
      if (serialInputBuf == "normal")   { demoFireActive = false; emergencyLatched = false; stateDirty = true; }
      serialInputBuf = "";
    } else if (c != '\r') {
      serialInputBuf += c;
    }
  }

  // Nút nhấn khẩn cấp vật lý (INPUT_PULLUP -> nhấn là LOW)
  if (digitalRead(BTN_EMERGENCY) == LOW && !emergencyLatched) {
    emergencyLatched = true;
    stateDirty = true;
    logMsg("ALERT", "Nut nhan khan cap vat ly da duoc kich hoat!");
  }

  // Đọc cảm biến thật hoặc chạy Auto-Demo
  if (autoDemoMode) {
    if (now - lastDemoUpdateTime >= 2000) {
      lastDemoUpdateTime = now;
      updateAutoDemoSensors();
    }
  } else {
    readPhysicalWokwiSensors();
  }

  // Đánh giá logic tự động hóa & điều khiển phần cứng
  evaluateAutomation(true);
  applyOutputs();

  // Cập nhật LCD định kỳ mỗi 500ms
  if (now - lastLcdUpdateTime >= 500) {
    lastLcdUpdateTime = now;
    updateLcd();
  }

  // Đẩy telemetry lên HiveMQ ngay khi có thay đổi lớn (giới hạn 500ms) hoặc định kỳ mỗi 5 giây
  if (hasSignificantChange() && (now - lastPublishTime >= 500)) {
    publishTelemetryNow(false);
  } else if (now - lastPublishTime >= 5000) {
    publishTelemetryNow(true);
  }
}