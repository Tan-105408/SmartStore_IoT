IF NOT EXISTS (SELECT * FROM sys.databases WHERE name = 'SmartStoreIoT_V2')
BEGIN
    CREATE DATABASE SmartStoreIoT_V2;
END
GO

USE SmartStoreIoT_V2;
GO

-- 1. Quản lý từng thiết bị độc lập (Mode AUTO/MANUAL riêng biệt)
IF OBJECT_ID('dbo.Devices', 'U') IS NULL
CREATE TABLE dbo.Devices (
    DeviceCode NVARCHAR(30) PRIMARY KEY,     -- door, fan, light, sprinkler, alarm
    DeviceName NVARCHAR(100) NOT NULL,
    Mode NVARCHAR(10) NOT NULL DEFAULT 'AUTO', -- 'AUTO' | 'MANUAL'
    IsOn BIT NOT NULL DEFAULT 0,
    LastSource NVARCHAR(30) NOT NULL DEFAULT 'SYSTEM', -- WEB_MANUAL, ESP32_AUTO, HIVEMQ_EXTERNAL, EMERGENCY
    UpdatedAt DATETIME2 DEFAULT GETDATE()
);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Devices)
INSERT INTO dbo.Devices (DeviceCode, DeviceName, Mode, IsOn, LastSource) VALUES
('door',      N'Cửa kéo tự động (Servo)',       'AUTO', 0, 'SYSTEM'),
('fan',       N'Điều hòa / Quạt làm mát',       'AUTO', 0, 'SYSTEM'),
('light',     N'Hệ thống Đèn cửa hàng',         'AUTO', 0, 'SYSTEM'),
('sprinkler', N'Hệ thống Phun nước PCCC',       'AUTO', 0, 'SYSTEM'),
('alarm',     N'Còi báo động & Chống trộm',     'AUTO', 0, 'SYSTEM');
GO

-- 2. Nhật ký lệnh điều khiển & Tự động hóa (Audit + ACK Latency)
IF OBJECT_ID('dbo.CommandLogs', 'U') IS NULL
CREATE TABLE dbo.CommandLogs (
    Id INT IDENTITY(1,1) PRIMARY KEY,
    CommandId NVARCHAR(64) NOT NULL,
    DeviceCode NVARCHAR(30) NOT NULL,
    ActionType NVARCHAR(30) NOT NULL,        -- SET_STATE, SET_MODE, AUTO_TRIGGER, UPDATE_RULES, RESET_EMERGENCY
    ModeApplied NVARCHAR(10) NULL,
    StateApplied BIT NULL,
    Source NVARCHAR(30) NOT NULL,            -- WEB_MANUAL, ESP32_AUTO, HIVEMQ_EXTERNAL, SYSTEM_SYNC
    Reason NVARCHAR(255) NULL,
    AckStatus NVARCHAR(20) NOT NULL DEFAULT 'PENDING', -- PENDING, EXECUTED, TIMEOUT, REJECTED
    LatencyMs INT NULL,
    CreatedAt DATETIME2 DEFAULT GETDATE(),
    AckedAt DATETIME2 NULL
);
GO

-- 3. Lịch sử dữ liệu cảm biến kèm cờ sức khỏe cảm biến
IF OBJECT_ID('dbo.SensorLogs', 'U') IS NULL
CREATE TABLE dbo.SensorLogs (
    Id INT IDENTITY(1,1) PRIMARY KEY,
    Temperature FLOAT NOT NULL,
    Humidity FLOAT NOT NULL,
    SmokeLevel INT NOT NULL,
    FlameLevel INT NOT NULL,
    SoundLevel INT NOT NULL,
    LightLevel INT NOT NULL,
    ShelfStockPercent INT NOT NULL,
    VisitorCount INT NOT NULL,
    MotionDetected BIT NOT NULL,
    DhtOk BIT NOT NULL DEFAULT 1,
    UltrasonicOk BIT NOT NULL DEFAULT 1,
    CreatedAt DATETIME2 DEFAULT GETDATE()
);
GO

-- 4. Cấu hình ngưỡng tự động hóa & chế độ ban đêm
IF OBJECT_ID('dbo.AutomationRules', 'U') IS NULL
CREATE TABLE dbo.AutomationRules (
    Id INT PRIMARY KEY DEFAULT 1,
    MaxTemp FLOAT NOT NULL DEFAULT 28.0,
    MaxHumidity FLOAT NOT NULL DEFAULT 75.0,
    MaxSmoke INT NOT NULL DEFAULT 60,
    MaxFlame INT NOT NULL DEFAULT 70,
    MaxSound INT NOT NULL DEFAULT 80,
    MinLight INT NOT NULL DEFAULT 40,
    MinShelfStock INT NOT NULL DEFAULT 20,
    SecurityNightMode BIT NOT NULL DEFAULT 0,
    UpdatedAt DATETIME2 DEFAULT GETDATE()
);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.AutomationRules WHERE Id = 1)
INSERT INTO dbo.AutomationRules (Id) VALUES (1);
GO

-- 5. Bảng cảnh báo (có trạng thái đã xử lý)
IF OBJECT_ID('dbo.Alerts', 'U') IS NULL
CREATE TABLE dbo.Alerts (
    Id INT IDENTITY(1,1) PRIMARY KEY,
    AlertType NVARCHAR(40) NOT NULL,   -- FIRE, INTRUSION, LOW_STOCK, NOISE, SENSOR_FAULT
    Severity NVARCHAR(20) NOT NULL,    -- CRITICAL, WARNING, INFO
    Message NVARCHAR(300) NOT NULL,
    IsResolved BIT NOT NULL DEFAULT 0,
    ResolvedAt DATETIME2 NULL,
    CreatedAt DATETIME2 DEFAULT GETDATE()
);
GO

-- 6. Trạng thái kết nối thiết bị ESP32 (LWT)
IF OBJECT_ID('dbo.SystemNodes', 'U') IS NULL
CREATE TABLE dbo.SystemNodes (
    NodeId NVARCHAR(50) PRIMARY KEY,
    IsOnline BIT NOT NULL DEFAULT 0,
    LastSeen DATETIME2 DEFAULT GETDATE()
);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.SystemNodes WHERE NodeId = 'ESP32-STORE-01')
INSERT INTO dbo.SystemNodes (NodeId, IsOnline) VALUES ('ESP32-STORE-01', 0);
GO
USE SmartStoreIoT_V2;
GO

-- 1. Thêm thiết bị điều khiển thứ 6: Relay Tủ mát / Kho lạnh
IF NOT EXISTS (SELECT 1 FROM dbo.Devices WHERE DeviceCode = 'cooler')
INSERT INTO dbo.Devices (DeviceCode, DeviceName, Mode, IsOn, LastSource)
VALUES ('cooler', N'Relay Máy nén Tủ mát / Kho lạnh', 'AUTO', 0, 'SYSTEM');
GO

-- 2. Thêm cột cảm biến mới vào SensorLogs
IF COL_LENGTH('dbo.SensorLogs', 'FridgeTemp') IS NULL
    ALTER TABLE dbo.SensorLogs ADD FridgeTemp FLOAT NOT NULL DEFAULT 4.5;
IF COL_LENGTH('dbo.SensorLogs', 'PowerWatts') IS NULL
    ALTER TABLE dbo.SensorLogs ADD PowerWatts INT NOT NULL DEFAULT 1200;
IF COL_LENGTH('dbo.SensorLogs', 'ShelfWeightKg') IS NULL
    ALTER TABLE dbo.SensorLogs ADD ShelfWeightKg FLOAT NOT NULL DEFAULT 3.2;
IF COL_LENGTH('dbo.SensorLogs', 'VaultOpen') IS NULL
    ALTER TABLE dbo.SensorLogs ADD VaultOpen BIT NOT NULL DEFAULT 0;
IF COL_LENGTH('dbo.SensorLogs', 'RtcTime') IS NULL
    ALTER TABLE dbo.SensorLogs ADD RtcTime NVARCHAR(20) NULL;
GO

-- 3. Thêm ngưỡng tự động hóa mới vào AutomationRules
IF COL_LENGTH('dbo.AutomationRules', 'MaxFridgeTemp') IS NULL
    ALTER TABLE dbo.AutomationRules ADD MaxFridgeTemp FLOAT NOT NULL DEFAULT 8.0;
IF COL_LENGTH('dbo.AutomationRules', 'MaxPowerWatts') IS NULL
    ALTER TABLE dbo.AutomationRules ADD MaxPowerWatts INT NOT NULL DEFAULT 3500;
IF COL_LENGTH('dbo.AutomationRules', 'MinShelfWeightKg') IS NULL
    ALTER TABLE dbo.AutomationRules ADD MinShelfWeightKg FLOAT NOT NULL DEFAULT 1.0;
GO