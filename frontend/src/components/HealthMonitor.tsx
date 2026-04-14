import React, { useEffect, useMemo, useState } from "react";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";
import {
  Heart,
  Droplets,
  Activity,
  Zap,
  BarChart3,
  Bot,
} from "lucide-react";
import { api } from "../api";
import { getSocket } from "../../socket";
import type { HealthDataPoint, Sensor } from "../../types";

const HealthMonitor: React.FC = () => {
  const [data, setData] = useState<HealthDataPoint[]>([]);
  const [currentPulse, setCurrentPulse] = useState(0);
  const [currentSpo2, setCurrentSpo2] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const toPoint = (s: Sensor): HealthDataPoint => {
      const raw = s.timestamp || s.createdAt;
      const d = raw ? new Date(raw) : new Date();
      const timeStr = !Number.isNaN(d.getTime())
        ? d.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
        : new Date().toLocaleTimeString();
      return { time: timeStr, bpm: s.heartRate, spo2: s.spo2 };
    };

    api
      .listSensors(60)
      .then((items) => {
        if (cancelled) return;
        const points = items
          .slice()
          .reverse()
          .map((s) => toPoint(s));
        setData(points.slice(-20));
        if (items[0]) {
          setCurrentPulse(items[0].heartRate);
          setCurrentSpo2(items[0].spo2);
        }
      })
      .catch((e: any) => {
        if (!cancelled) setError("Không thể tải dữ liệu sức khỏe");
      });

    const socket = getSocket();
    const onSensor = (payload: any) => {
      const s = payload as Sensor;
      if (!s || typeof s.heartRate !== "number" || typeof s.spo2 !== "number")
        return;
      const p = toPoint(s);

      setCurrentPulse(s.heartRate);
      setCurrentSpo2(s.spo2);
      setData((prev) => [...prev, p].slice(-20));
    };
    socket.on("sensor_data", onSensor);

    return () => {
      cancelled = true;
      socket.off("sensor_data", onSensor);
    };
  }, []);

  // PHÂN TÍCH RIÊNG CHO NHỊP TIM (BPM)
  const bpmAdvice = useMemo(() => {
    if (currentPulse === 0) return null;
    const bpm = currentPulse;

    if (bpm > 100 || bpm < 50) {
      return `🔴 NHỊP TIM: YẾU / CẦN CHÚ Ý (${bpm} BPM)
Đánh giá: Tim đang quá tải hoặc quá yếu.
- Ăn uống: Cắt giảm ngay muối/đường. Bổ sung Magie, Kali (chuối, hạt). Ăn nhẹ, dễ tiêu.
- Giấc ngủ: Nghỉ ngơi tuyệt đối, thả lỏng tránh căng thẳng (Stress làm nhịp tim tăng vọt).
- Hoạt động: Ngồi nghỉ tại chỗ, liên hệ bác sĩ. Tránh vận động mạnh đột ngột.
*(Lưu ý: Nếu bạn là VĐV, nhịp tim 45-55 là bình thường).*`;
    } else if ((bpm >= 81 && bpm <= 100) || (bpm >= 50 && bpm <= 59)) {
      return `🟡 NHỊP TIM: TRUNG BÌNH (${bpm} BPM)
Đánh giá: Mức chấp nhận được nhưng cần theo dõi thêm.
- Ăn uống: Hạn chế cafein, rượu bia, thuốc lá. Bắt đầu giảm muối/đường.
- Giấc ngủ: Tránh thức khuya sau 11h đêm. Nghe nhạc/thiền để xả stress.
- Hoạt động: Áp dụng quy tắc vận động nhẹ 30 phút mỗi ngày.`;
    } else {
      return `🟢 NHỊP TIM: TỐT (${bpm} BPM)
Đánh giá: Tim khỏe, làm việc hiệu quả.
- Ăn uống: Duy trì chế độ ít muối, nhiều rau xanh.
- Giấc ngủ: Cố gắng ngủ đủ 7-8 tiếng/đêm, giữ tinh thần vui vẻ.
- Hoạt động: Duy trì tập Cardio nhẹ (đi bộ, đạp xe) 30 phút/ngày.`;
    }
  }, [currentPulse]);

  // PHÂN TÍCH RIÊNG CHO NỒNG ĐỘ OXY (SPO2)
  const spo2Advice = useMemo(() => {
    if (currentSpo2 === 0) return null;
    const spo2 = currentSpo2;

    if (spo2 < 94) {
      return `🔴 NỒNG ĐỘ OXY: YẾU / CẦN CHÚ Ý (${spo2}%)
Đánh giá: Cơ thể có dấu hiệu thiếu oxy, gây mệt mỏi, hụt hơi.
- Không gian: Mở cửa sổ cho thoáng khí, tránh nơi đông người ngột ngạt.
- Ăn uống: Tạm thời uống nước ấm. Nếu kéo dài, bổ sung thực phẩm giàu sắt để nuôi máu.
- Hoạt động: Tập "Thở cơ hoành" ngay lập tức (hít sâu bằng mũi bụng phình, thở chậm bằng miệng bụng xẹp). Cần theo dõi y tế.`;
    } else if (spo2 >= 94 && spo2 <= 95) {
      return `🟡 NỒNG ĐỘ OXY: TRUNG BÌNH (${spo2}%)
Đánh giá: Mức bình thường nhưng chưa tối ưu, chú ý nhịp thở.
- Giấc ngủ: Chú ý tư thế nằm nghiêng hoặc kê cao gối nếu thấy hơi khó thở khi ngủ.
- Hoạt động: Tập hít thở sâu 5-10 phút mỗi ngày. Đi dạo ở nơi không khí trong lành.`;
    } else {
      return `🟢 NỒNG ĐỘ OXY: TỐT (${spo2}%)
Đánh giá: Phổi và máu cung cấp đủ oxy cho cơ thể.
- Môi trường: Đảm bảo phòng ngủ, nơi làm việc luôn thông thoáng.
- Hoạt động: Duy trì thói quen hít thở sâu tự nhiên. Không cần thay đổi gì thêm!`;
    }
  }, [currentSpo2]);

  const getPulseStatus = (bpm: number) => {
    if (bpm === 0) return "Đang chờ đo...";
    if (bpm >= 60 && bpm <= 80) return "Trạng thái: Rất tốt";
    if (bpm > 100 || bpm < 50) return "Cần chú ý y tế";
    return "Trạng thái: Trung bình";
  };

  const getSpo2Status = (spo2: number) => {
    if (spo2 === 0) return "Đang chờ đo...";
    if (spo2 >= 96) return "Trạng thái: Rất tốt";
    if (spo2 >= 94) return "Trạng thái: Trung bình";
    return "Cần chú ý y tế";
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm font-semibold italic flex justify-between">
          <span>⚠️ {error}</span>
          <button onClick={() => setError(null)}>✖</button>
        </div>
      )}

      {/* Grid thông số hiện tại */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Card Nhịp tim */}
        <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm flex items-center justify-between relative overflow-hidden group hover:shadow-md transition-all">
          <div className="relative z-10">
            <p className="text-slate-500 font-medium mb-1 uppercase tracking-wider text-xs">
              Nhịp tim (BPM)
            </p>
            <div className="flex items-baseline gap-2">
              <h3 className="text-5xl font-black text-slate-900">
                {currentPulse || "--"}
              </h3>
              <span className="text-rose-500 font-bold animate-pulse">BPM</span>
            </div>
            <div className="mt-4 flex items-center gap-2 text-emerald-600 text-sm font-bold">
              <Zap size={16} /> {getPulseStatus(currentPulse)}
            </div>
          </div>
          <div className="relative z-10 p-5 bg-rose-50 rounded-2xl text-rose-600 group-hover:scale-110 transition-transform">
            <Heart
              size={48}
              className={currentPulse > 0 ? "animate-[ping_1.5s_infinite]" : ""}
            />
          </div>
        </div>

        {/* Card SpO2 */}
        <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm flex items-center justify-between relative overflow-hidden group hover:shadow-md transition-all">
          <div className="relative z-10">
            <p className="text-slate-500 font-medium mb-1 uppercase tracking-wider text-xs">
              Nồng độ Oxy (SpO2)
            </p>
            <div className="flex items-baseline gap-2">
              <h3 className="text-5xl font-black text-slate-900">
                {currentSpo2 || "--"}
              </h3>
              <span className="text-blue-500 font-bold">%</span>
            </div>
            <div className="mt-4 flex items-center gap-2 text-emerald-600 text-sm font-bold">
              <Zap size={16} /> {getSpo2Status(currentSpo2)}
            </div>
          </div>
          <div className="relative z-10 p-5 bg-blue-50 rounded-2xl text-blue-600 group-hover:scale-110 transition-transform">
            <Droplets
              size={48}
              className={currentSpo2 > 0 ? "animate-bounce" : ""}
            />
          </div>
        </div>
      </div>

      {/* KHU VỰC PHÂN TÍCH TỰ ĐỘNG THỜI GIAN THỰC */}
      <div className="relative rounded-3xl overflow-hidden shadow-xl">
        <div className="absolute inset-0 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 animate-gradient-x"></div>
        <div className="absolute inset-0 bg-black/10 backdrop-blur-sm"></div>
        <div className="relative z-10 p-8 flex flex-col gap-6">
          <div className="flex items-center gap-3">
            <Bot size={32} className="text-pink-200" />
            <h3 className="text-2xl font-black text-white">
              Đánh giá sức khỏe chi tiết
            </h3>
          </div>

          {currentPulse > 0 && currentSpo2 > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Lời khuyên Nhịp tim */}
              <div className="bg-white/10 p-6 rounded-2xl border border-white/20 backdrop-blur-md">
                <div className="flex items-center gap-2 mb-3 border-b border-white/20 pb-3">
                  <Activity className="text-rose-300" size={24} />
                  <h4 className="text-lg font-bold text-white">Chỉ số Nhịp tim</h4>
                </div>
                <div className="text-white text-[15px] leading-relaxed whitespace-pre-line text-left">
                  {bpmAdvice}
                </div>
              </div>

              {/* Lời khuyên SpO2 */}
              <div className="bg-white/10 p-6 rounded-2xl border border-white/20 backdrop-blur-md">
                <div className="flex items-center gap-2 mb-3 border-b border-white/20 pb-3">
                  <Droplets className="text-blue-300" size={24} />
                  <h4 className="text-lg font-bold text-white">Chỉ số SpO2</h4>
                </div>
                <div className="text-white text-[15px] leading-relaxed whitespace-pre-line text-left">
                  {spo2Advice}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white/10 p-6 rounded-2xl border border-white/20 backdrop-blur-md flex items-center justify-center min-h-[150px]">
              <p className="text-indigo-50 text-lg font-medium animate-pulse text-center">
                Đang chờ dữ liệu từ cảm biến MAX30102... Vui lòng đặt ngón tay vào cảm biến.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Grid Biểu đồ */}
      <div className="grid grid-cols-1 gap-8">
        {/* Biểu đồ Nhịp tim (BPM) */}
        <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Activity className="text-rose-600" /> Biểu đồ nhịp tim (BPM)
            </h3>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data}>
                <defs>
                  <linearGradient id="colorBpm" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#f1f5f9"
                />
                <XAxis
                  dataKey="time"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                />
                <YAxis
                  domain={[40, 120]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: "16px",
                    border: "none",
                    boxShadow: "0 10px 15px -3px rgb(0 0 0 / 0.1)",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="bpm"
                  stroke="#f43f5e"
                  strokeWidth={3}
                  fillOpacity={1}
                  fill="url(#colorBpm)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Biểu đồ SPO2 */}
        <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <BarChart3 className="text-blue-600" /> Biểu đồ nồng độ Oxy (SpO2)
            </h3>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data}>
                <defs>
                  <linearGradient id="colorSpo2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#f1f5f9"
                />
                <XAxis
                  dataKey="time"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                />
                <YAxis
                  domain={[85, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: "16px",
                    border: "none",
                    boxShadow: "0 10px 15px -3px rgb(0 0 0 / 0.1)",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="spo2"
                  stroke="#3b82f6"
                  strokeWidth={3}
                  fillOpacity={1}
                  fill="url(#colorSpo2)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};

export default HealthMonitor;