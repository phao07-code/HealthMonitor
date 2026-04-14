# Phân Tích Thiết Kế Hệ Thống 

## 1. Giới thiệu hệ thống

### 1.1. Tên hệ thống
Hệ thống  thông minh tích hợp giám sát sức khỏe thời gian thực, nhắc nhở uống thuốc, điều khiển bằng RFID và đồng bộ dữ liệu qua MQTT.

### 1.2. Mục tiêu
Hệ thống được xây dựng để giải quyết đồng thời 3 nhu cầu:

- Quản lý thuốc và lịch nhắc uống thuốc.
- Điều khiển tủ thuốc an toàn bằng thẻ RFID và nút khẩn cấp.
- Theo dõi chỉ số sức khỏe cơ bản gồm nhịp tim và SpO2 theo thời gian thực.

Ngoài ra hệ thống còn hỗ trợ:

- Cảnh báo qua Telegram.
- Giám sát và điều khiển qua giao diện web.
- Lưu trữ lịch sử hoạt động và dữ liệu cảm biến trên MongoDB.

### 1.3. Phạm vi
Hệ thống gồm 3 khối chính:

- Firmware nhúng chạy trên ESP32 tại `mainhdh/mainhdh.ino`.
- Backend Node.js tại `backend/app.js`.
- Frontend React tại `frontend/src`.


## 2. Bài toán nghiệp vụ

### 2.1. Bài toán quản lý thuốc
Người dùng cần khai báo danh sách thuốc, số lượng, hạn dùng, UID RFID và các mốc giờ nhắc. Hệ thống phải đồng bộ dữ liệu này từ backend xuống ESP32 để thiết bị có thể hoạt động ngay cả khi giao diện web không can thiệp trực tiếp.

### 2.2. Bài toán điều khiển truy cập
Tủ thuốc chỉ được mở khi:

- Người dùng quét đúng thẻ RFID đã gán.
- Có lệnh điều khiển từ web.
- Có lệnh từ Telegram.
- Có tác động từ nút khẩn cấp.

Hệ thống phải ghi log đầy đủ mọi thao tác mở, đóng, quét sai thẻ, bỏ lỡ thuốc.

### 2.3. Bài toán theo dõi sức khỏe
Thiết bị dùng cảm biến MAX30102 để đo nhịp tim và SpO2. Dữ liệu cần được:

- Xử lý ngay trên ESP32.
- Gửi định kỳ lên backend qua MQTT.
- Hiển thị realtime trên frontend qua Socket.IO.
- Lưu lại trong cơ sở dữ liệu để tra cứu và thống kê.


## 3. Kiến trúc tổng thể

### 3.1. Mô hình kiến trúc
Hệ thống được thiết kế theo kiến trúc nhiều lớp kết hợp IoT event-driven:

- Lớp thiết bị: ESP32, RFID, servo, buzzer, LED, MAX30102.
- Lớp truyền thông: WiFi, MQTT, Socket.IO, REST API.
- Lớp xử lý trung tâm: Backend Express + Aedes MQTT Broker + MongoDB.
- Lớp hiển thị và vận hành: Frontend React.
- Lớp tích hợp ngoài: Telegram Bot, Gemini AI.

### 3.2. Sơ đồ logic
Luồng tổng thể của hệ thống:

1. ESP32 thu dữ liệu cảm biến, quét RFID và xử lý trạng thái phần cứng.
2. ESP32 publish dữ liệu và sự kiện lên MQTT Broker nội bộ.
3. Backend nhận MQTT, lưu MongoDB, rồi phát dữ liệu realtime qua Socket.IO.
4. Frontend lấy dữ liệu qua REST và nhận cập nhật qua Socket.IO.
5. Từ frontend, người dùng gửi lệnh điều khiển ngược về backend qua REST.
6. Backend publish lệnh xuống ESP32 qua MQTT.

### 3.3. Đặc điểm kiến trúc

- Backend đóng vai trò trung tâm tích hợp.
- MQTT dùng cho giao tiếp máy với máy giữa ESP32 và backend.
- Socket.IO dùng cho giao tiếp realtime giữa backend và frontend.
- REST API dùng cho CRUD và cấu hình hệ thống.
- MongoDB là nơi lưu trạng thái lâu dài.


## 4. Thiết kế phần cứng và firmware ESP32

### 4.1. Thành phần phần cứng
Firmware đang khai báo và sử dụng các phần tử chính sau:

- ESP32 làm bộ điều khiển trung tâm.
- MFRC522 để đọc thẻ RFID.
- Servo để mở/đóng tủ.
- MAX30102 để đo nhịp tim và SpO2.
- Buzzer để phát cảnh báo.
- LED để báo trạng thái.
- EEPROM để lưu SSID và mật khẩu WiFi.

### 4.2. Thiết kế dữ liệu nội bộ
Firmware tổ chức dữ liệu bằng các struct:

- `Medicine`: thông tin thuốc, UID mở, UID đóng, số lượng, lịch nhắc.
- `ReminderState`: trạng thái đợt nhắc thuốc đang diễn ra.
- `SensorData`: nhịp tim, SpO2, cờ hợp lệ và mốc thời gian publish gần nhất.
- `Recipient`: danh sách người nhận Telegram.
- `SystemStatus`: trạng thái servo, WiFi, MQTT, lượt truy cập, uptime.

Thiết kế này cho thấy firmware được tổ chức theo hướng trạng thái tập trung, phù hợp với hệ thống nhúng có nhiều tác vụ song song.

### 4.3. Thiết kế đa nhiệm FreeRTOS
Hệ thống dùng 4 task chính:

- `vSensorTask`: đọc và xử lý MAX30102 trên Core 0.
- `vTelegramTask`: xử lý hàng đợi gửi Telegram và nhận lệnh Telegram trên Core 0.
- `vHardwareTask`: xử lý RFID, servo, LED, buzzer, nút khẩn cấp trên Core 1.
- `vNetworkTask`: quản lý WiFi, MQTT, NTP, reminder và publish dữ liệu trên Core 1.

Thiết kế này giúp tách riêng:

- Tác vụ đọc cảm biến.
- Tác vụ phần cứng thời gian thực.
- Tác vụ mạng.
- Tác vụ dịch vụ ngoài.

Nhờ đó hệ thống tránh việc một tác vụ chặn toàn bộ vòng lặp chính.

### 4.4. Đồng bộ và chống tranh chấp
Firmware dùng:

- `portMUX_TYPE sensorSpinlock` để bảo vệ vùng dữ liệu cảm biến.
- `portMUX_TYPE queueSpinlock` để bảo vệ hàng đợi Telegram.
- `SemaphoreHandle_t netMutex` để khóa truy cập tài nguyên mạng dùng chung.

Đây là quyết định thiết kế hợp lý vì firmware đang dùng nhiều dịch vụ mạng cùng lúc: MQTT, Telegram, NTP.

### 4.5. Luồng xử lý RFID
Khi quét thẻ:

1. ESP32 đọc UID từ MFRC522.
2. So sánh với `uid` hoặc `closeUid` của danh sách thuốc.
3. Nếu khớp UID mở thì mở servo, ghi log, giảm số lượng thuốc.
4. Nếu khớp UID đóng thì đóng servo.
5. Nếu không khớp thì phát cảnh báo và ghi log thất bại.

Điểm mạnh:

- Có cơ chế `lockRFIDOutsideReminder`.
- Có log cho thẻ sai.
- Có tách UID mở và UID đóng.

### 4.6. Luồng nhắc uống thuốc
Trong `vNetworkTask`, firmware:

1. Đồng bộ thời gian qua NTP.
2. So khớp giờ hiện tại với các `reminderTimes`.
3. Kích hoạt `reminder.active`.
4. Bật LED, buzzer, gửi Telegram nhắc.
5. Nếu quá timeout mà chưa lấy thuốc thì đánh dấu `missed`.
6. Gửi cảnh báo bỏ thuốc và kéo dài cảnh báo thêm 60 giây.

Thiết kế này cho thấy logic nhắc thuốc được xử lý trực tiếp tại thiết bị, tức là vẫn hoạt động nếu frontend không mở.

### 4.7. Luồng đo sức khỏe
Luồng xử lý MAX30102 như sau:

1. Đọc IR và Red từ cảm biến.
2. Lưu vào sliding window buffer.
3. Nếu tín hiệu IR thấp thì coi như chưa đặt tay.
4. Nếu dữ liệu hợp lệ thì tính nhịp tim và SpO2 bằng `maxim_heart_rate_and_oxygen_saturation`.
5. Lọc ngưỡng hợp lệ trước khi ghi vào `sensorData`.
6. Mỗi 3 giây publish dữ liệu lên MQTT.
7. Đồng thời gửi 1 bản tin Telegram cho mỗi lượt đặt tay.

Thiết kế này vừa đảm bảo realtime, vừa có cơ chế chống spam Telegram.

### 4.8. Giao tiếp MQTT từ firmware
Firmware publish các topic:

- `smartmedbox/status`
- `smartmedbox/logs`
- `smartmedbox/sensors`
- `smartmedbox/medicine_update`
- `smartmedbox/request`

Firmware subscribe các topic:

- `smartmedbox/commands`
- `smartmedbox/config`
- `smartmedbox/data`

Đây là xương sống dữ liệu giữa thiết bị và backend.


## 5. Thiết kế backend

### 5.1. Vai trò của backend
Backend tại `backend/app.js` thực hiện đồng thời 4 vai trò:

- API server cho frontend.
- MQTT broker nội bộ cho ESP32.
- Bộ xử lý event và đồng bộ realtime qua Socket.IO.
- Tầng truy cập dữ liệu MongoDB.

### 5.2. Thành phần công nghệ

- `Express`: cung cấp REST API.
- `Mongoose`: ánh xạ MongoDB.
- `Socket.IO`: cập nhật realtime cho frontend.
- `Aedes`: MQTT broker chạy cục bộ.
- `net`: mở cổng TCP cho MQTT.
- `cors`, `dotenv`: hỗ trợ môi trường chạy.

### 5.3. Thiết kế cơ sở dữ liệu
Backend định nghĩa 5 collection chính:

#### a. `medicines`
Lưu cấu hình thuốc:

- Tên thuốc.
- UID mở.
- UID đóng.
- Số lượng.
- Hạn dùng.
- Số lần nhắc.
- Danh sách giờ nhắc.
- Thời gian timeout cho mỗi lần nhắc.

`uid` được đặt unique để tránh trùng thẻ.

#### b. `logs`
Lưu nhật ký hoạt động:

- Thiết bị phát sinh.
- Mốc thời gian.
- UID thẻ hoặc tác nhân.
- Hành động.
- Chi tiết.
- Trạng thái thành công/thất bại.

TTL 30 ngày giúp tránh tăng dữ liệu vô hạn.

#### c. `config`
Lưu cấu hình hệ thống:

- `servoTimeout`
- `lockRFIDOutsideReminder`
- `wifiSSID`
- `wifiPassword`

#### d. `telegram_recipients`
Lưu danh sách Chat ID nhận thông báo Telegram.

#### e. `sensors`
Lưu dữ liệu sức khỏe gồm nhịp tim, SpO2, timestamp.

TTL 7 ngày giúp phù hợp với nhu cầu xem lịch sử gần.

### 5.4. Thiết kế khởi tạo hệ thống
Khi backend khởi động:

1. Kết nối MongoDB.
2. Tạo collection nếu chưa tồn tại.
3. Tạo index cho `uid`, `chatID`, TTL logs, TTL sensors.
4. Mở MQTT broker cổng `1883`.
5. Mở HTTP và Socket.IO ở cổng `3001`.

Đây là thiết kế triển khai đơn khối, dễ chạy local và demo.

### 5.5. Thiết kế xử lý MQTT
Backend dùng `aedes.on("publish")` để xử lý toàn bộ event từ ESP32.

#### a. Topic `smartmedbox/logs`

- Parse payload JSON.
- Ghi MongoDB collection `logs`.
- Phát realtime event `new_log` cho frontend.

#### b. Topic `smartmedbox/status`

- Cập nhật `global.currentStatus`.
- Phát event `status_update`.

#### c. Topic `smartmedbox/sensors`

- Ghi MongoDB collection `sensors`.
- Phát event `sensor_data`.

#### d. Topic `smartmedbox/medicine_update`

- Cập nhật số lượng thuốc trong MongoDB.
- Phát event `medicine_qty_updated`.

#### e. Topic `smartmedbox/request`

- Khi ESP32 gửi `load_all`, backend trả ngược:
  - Danh sách thuốc.
  - Cấu hình hệ thống.
  - Danh sách Telegram recipients.

Thiết kế này cho phép ESP32 đồng bộ cấu hình từ backend mỗi khi khởi động hoặc khi cần nạp lại dữ liệu.

### 5.6. Thiết kế REST API
Các nhóm API chính:

- `GET /status`, `POST /control`
- CRUD `medicines`
- Truy vấn `logs`
- `GET/POST /config`
- CRUD `recipients`
- `GET /sensors`, `GET /sensors/latest`
- `GET /stats`
- `POST /debug/sync`

Ý nghĩa thiết kế:

- REST chỉ phục vụ thao tác quản trị, tra cứu và cấu hình.
- Điều khiển thời gian thực cuối cùng vẫn đi qua MQTT để tới thiết bị.

### 5.7. Thiết kế Socket.IO
Socket.IO phát các event:

- `initial_status`
- `status_update`
- `new_log`
- `sensor_data`
- `medicines_updated`
- `medicine_qty_updated`
- `config_updated`
- `recipients_updated`

Thiết kế này giúp frontend gần như không cần polling liên tục cho dữ liệu động.


## 6. Thiết kế frontend

### 6.1. Kiến trúc frontend
Frontend viết bằng React + TypeScript + Vite. Vai trò chính là giao diện vận hành cho người dùng.

Frontend dùng 2 cơ chế truy cập dữ liệu:

- REST API cho dữ liệu tĩnh hoặc thao tác CRUD.
- Socket.IO cho cập nhật realtime.

### 6.2. Cấu trúc màn hình
Ứng dụng gồm các module:

- `HealthMonitor`: theo dõi nhịp tim và SpO2.
- `Dashboard`: tổng quan hệ thống.
- `MedicineManager`: quản lý thuốc.
- `RFIDManager`: gán và quản lý UID RFID.
- `HistoryLogs`: xem lịch sử hệ thống.
- `Console`: điều khiển tủ.
- `SettingsPanel`: cấu hình hệ thống và Telegram.
- `Login`: màn hình đăng nhập mô phỏng.

### 6.3. Thiết kế trạng thái giao diện
`App.tsx` quản lý:

- Trạng thái đăng nhập.
- Tab hiện tại.
- Trạng thái tủ `cabinetStatus`.
- Điều hướng từ dashboard sang medicine manager theo thuốc được chọn.

Phần `cabinetStatus` được map từ dữ liệu backend để chuẩn hóa giao diện dù payload thực tế có thể khác tên trường.

### 6.4. Thiết kế module Theo dõi sức khỏe
`HealthMonitor.tsx`:

- Gọi `GET /sensors?limit=60` để lấy dữ liệu gần đây.
- Lắng nghe `sensor_data` qua Socket.IO.
- Hiển thị biểu đồ nhịp tim và SpO2.
- Sinh lời khuyên trực tiếp trên frontend dựa vào ngưỡng BPM và SpO2.

Điểm đáng chú ý:

- Logic đánh giá sức khỏe hiện phần lớn nằm ở frontend, chưa phụ thuộc backend.
- Có thể hoạt động ngay khi có dữ liệu realtime mà không cần AI.

### 6.5. Thiết kế module Dashboard
`Dashboard.tsx` tổng hợp:

- Tổng số thuốc.
- Số thuốc sắp hết hạn.
- Chỉ số sức khỏe gần nhất.
- Danh sách nhắc thuốc tiếp theo.
- Trạng thái tủ.
- Biểu đồ thống kê sức khỏe theo tuần.

Dashboard lấy dữ liệu từ nhiều endpoint và thêm cập nhật realtime bằng `new_log`, `sensor_data`, `medicines_updated`.

### 6.6. Thiết kế module Quản lý thuốc
`MedicineManager.tsx` hỗ trợ:

- Xem danh sách thuốc.
- Tạo thuốc mới.
- Sửa thuốc.
- Xóa thuốc.
- Tìm kiếm theo tên và UID.

Sau mỗi thay đổi, frontend gọi API backend, backend đồng bộ xuống ESP32 qua MQTT.

### 6.7. Thiết kế module RFID
`RFIDManager.tsx` không có API RFID riêng mà dựa trên trường:

- `Medicine.uid`
- `Medicine.closeUid`

UID được lấy gián tiếp từ log `new_log` do ESP32 gửi lên khi quét thẻ. Đây là một thiết kế thực dụng, tránh phải tạo kênh RFID riêng cho frontend.

### 6.8. Thiết kế module HistoryLogs
`HistoryLogs.tsx`:

- Lấy log qua `GET /logs`.
- Realtime qua `new_log`.
- Có tìm kiếm nhanh.
- Có xuất CSV.

### 6.9. Thiết kế module Settings
`SettingsPanel.tsx`:

- Quản lý cấu hình ESP32.
- Quản lý Chat ID Telegram.
- Hiển thị thông tin người dùng đăng nhập.

Khi lưu cấu hình:

1. Frontend gọi `POST /config`.
2. Backend lưu MongoDB.
3. Backend publish cấu hình mới xuống MQTT.
4. ESP32 nhận cấu hình và áp dụng.


## 7. Luồng dữ liệu chính

### 7.1. Luồng đo sức khỏe

1. Người dùng đặt tay lên MAX30102.
2. ESP32 tính BPM và SpO2.
3. ESP32 publish `smartmedbox/sensors`.
4. Backend lưu collection `sensors`.
5. Backend emit `sensor_data`.
6. Frontend cập nhật biểu đồ và chỉ số tức thời.

### 7.2. Luồng mở tủ bằng RFID

1. Người dùng quét thẻ RFID.
2. ESP32 đối chiếu UID với danh sách thuốc.
3. Nếu hợp lệ thì mở servo và cập nhật số lượng thuốc.
4. ESP32 publish log và medicine update.
5. Backend lưu log, cập nhật MongoDB, phát realtime cho frontend.

### 7.3. Luồng điều khiển từ web

1. Người dùng thao tác trong `Console`.
2. Frontend gọi `POST /control`.
3. Backend publish `smartmedbox/commands`.
4. ESP32 nhận lệnh `control`.
5. ESP32 mở/đóng servo hoặc bật/tắt buzzer.

### 7.4. Luồng đồng bộ cấu hình

1. Người dùng đổi cấu hình trong `Settings`.
2. Backend lưu `config`.
3. Backend publish `smartmedbox/config`.
4. ESP32 cập nhật timeout servo hoặc chế độ khóa RFID.

### 7.5. Luồng đồng bộ khi ESP32 khởi động

1. ESP32 kết nối WiFi và MQTT.
2. ESP32 publish `smartmedbox/request` với `type = load_all`.
3. Backend gửi lại:
   - `load_medicines`
   - `config`
   - `load_recipients`
4. ESP32 nạp cấu hình vào bộ nhớ chạy.


## 8. Thiết kế bảo mật và an toàn

### 8.1. Điểm mạnh hiện có

- Có cơ chế RFID để giới hạn truy cập vật lý.
- Có khóa RFID ngoài khung giờ nhắc.
- Có log hành động thành công và thất bại.
- Có TTL để tránh dữ liệu lịch sử tăng vô hạn.
- Có nút khẩn cấp để mở tủ trong tình huống đặc biệt.

### 8.2. Hạn chế hiện tại

- Token Telegram, Blynk và Gemini đang hard-code trong source.
- WiFi SSID/password được lưu và truyền ở dạng chưa mã hóa.
- Socket.IO và MQTT đang mở cục bộ không có xác thực.
- Frontend đăng nhập chỉ là mô phỏng, chưa có xác thực thật.
- API CORS đang mở `*`.

### 8.3. Hướng cải tiến

- Đưa toàn bộ secrets sang `.env`.
- Bổ sung xác thực người dùng thật cho frontend/backend.
- Tách quyền quản trị và quyền giám sát.
- Mã hóa hoặc bảo vệ cấu hình nhạy cảm.
- Thêm TLS hoặc ít nhất phân tách mạng nội bộ cho MQTT.


## 9. Đánh giá thiết kế hiện tại

### 9.1. Ưu điểm

- Kiến trúc rõ ràng, dễ demo và dễ mở rộng.
- Tách được lớp thiết bị, lớp backend và lớp giao diện.
- Dùng MQTT đúng với bài toán IoT.
- FreeRTOS được áp dụng đúng mục đích để chia tải cho ESP32.
- Backend vừa làm tích hợp realtime vừa làm persistence.
- Frontend có trải nghiệm giám sát trực quan và đầy đủ nghiệp vụ.

### 9.2. Tồn tại cần lưu ý

- Trong `backend` đang tồn tại cả `app.js` và `server.js`.
  - `app.js` mới là entrypoint được `package.json` sử dụng.
  - `server.js` là một backend giản lược, có thêm route AI nhưng không khớp toàn bộ frontend.
- `frontend/src/api.ts` có khai báo `chatWithAI` gọi `/api/ai-chat`, nhưng backend hiện tại không có route này trong `app.js`.
- `server.js` có route `/api/ai-advice`, còn `app.js` lại chưa tích hợp phần AI.
- `Console` có UI cho LED on/off nhưng firmware hiện tại trong `mqttCallback` chỉ xử lý `open`, `close`, `buzzer_on`, `buzzer_off`; chưa thấy xử lý `led_on`, `led_off`.
- Cấu hình WiFi trong backend được lưu database nhưng firmware hiện chưa có luồng nhận và ghi lại SSID/password mới xuống EEPROM từ MQTT config.

Các điểm này không làm sai kiến trúc tổng thể, nhưng là chênh lệch giữa thiết kế mong muốn và trạng thái triển khai hiện tại.


## 10. Định hướng hoàn thiện

### 10.1. Hoàn thiện backend

- Hợp nhất `server.js` vào `app.js` hoặc loại bỏ file không dùng.
- Chuẩn hóa một bộ API duy nhất.
- Thêm module AI tư vấn sức khỏe vào backend chính.

### 10.2. Hoàn thiện firmware

- Bổ sung xử lý `led_on`, `led_off`.
- Bổ sung nhận và cập nhật WiFi config từ backend nếu cần triển khai thực tế.
- Lưu vết lỗi mạng, lỗi cảm biến rõ ràng hơn.

### 10.3. Hoàn thiện frontend

- Thêm trạng thái online/offline thực tế cho ESP32 thay vì hiển thị cứng.
- Đồng bộ giao diện AI với API backend thực tế.
- Chuẩn hóa text encoding và hiển thị tiếng Việt để tránh lỗi font/encoding trong source.


## 11. Kết luận

Smart Medicine Box là một hệ thống IoT hoàn chỉnh ở mức đồ án ứng dụng, kết hợp phần cứng nhúng, backend realtime và giao diện web quản trị. Thiết kế nổi bật ở chỗ xử lý nghiệp vụ quan trọng ngay tại ESP32, còn backend đóng vai trò điều phối, lưu trữ và đồng bộ với người dùng. Kiến trúc này phù hợp với các yêu cầu:

- Hoạt động thời gian thực.
- Có khả năng vận hành độc lập tại thiết bị.
- Có khả năng giám sát và quản trị từ xa.

Nếu chuẩn hóa lại backend, bổ sung bảo mật và hợp nhất các phần AI còn rời rạc, hệ thống có thể phát triển tiếp theo hướng sản phẩm thử nghiệm thực tế.

