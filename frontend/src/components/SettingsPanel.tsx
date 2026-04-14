import React, { useEffect, useState } from "react";
import {
  Bell,
  Shield,
  Smartphone,
  Bot,
  ExternalLink,
  Mail,
  User as UserIcon,
  Trash2,
  Plus,
} from "lucide-react";
import { api } from "../api";
import { getSocket } from "../../socket";
import type { Config, Recipient, User } from "../../types";

interface SettingsPanelProps {
  user: User | null;
}

const SettingsPanel: React.FC<SettingsPanelProps> = ({ user }) => {
  const [config, setConfig] = useState<Config | null>(null);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [chatIdInput, setChatIdInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false); // Thêm state chờ khi đang add
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [cfg, recs] = await Promise.all([
        api.getConfig(),
        api.listRecipients(),
      ]);
      setConfig(cfg);
      setRecipients(recs);
    } catch (e: any) {
      setError(e?.message || "Không thể tải cài đặt");
    }
  };

  const ensureConfig = (c: Config | null): Config =>
    c || {
      servoTimeout: 10000,
      lockRFIDOutsideReminder: false,
      wifiSSID: "",
      wifiPassword: "",
      updatedAt: new Date().toISOString(),
    };

  useEffect(() => {
    load();

    const socket = getSocket();
    const onConfigUpdated = (cfg: any) => setConfig(cfg as Config);
    const onRecipientsUpdated = () => {
      api.listRecipients().then(setRecipients).catch(() => { });
    };

    socket.on("config_updated", onConfigUpdated);
    socket.on("recipients_updated", onRecipientsUpdated);

    return () => {
      socket.off("config_updated", onConfigUpdated);
      socket.off("recipients_updated", onRecipientsUpdated);
    };
  }, []);

  const saveConfig = async () => {
    if (!config) return;
    setSaving(true);
    setError(null);
    try {
      const next = await api.updateConfig({
        servoTimeout: Number(config.servoTimeout),
        lockRFIDOutsideReminder: Boolean(config.lockRFIDOutsideReminder),
        wifiSSID: config.wifiSSID,
        wifiPassword: config.wifiPassword,
      });
      setConfig(next);
      alert("Đã lưu cấu hình hệ thống thành công!");
    } catch (e: any) {
      setError(e?.message || "Không thể lưu cấu hình");
    } finally {
      setSaving(false);
    }
  };

  const addRecipient = async () => {
    const rawValue = chatIdInput.trim();
    if (!rawValue) {
      setError("Vui lòng nhập Chat ID");
      return;
    }

    // Cho phép nhập số (có thể âm cho Group) hoặc Username (bỏ @)
    const normalized = rawValue.startsWith("@") ? rawValue.substring(1) : rawValue;

    setAdding(true);
    setError(null);
    try {
      await api.createRecipient(normalized);
      setChatIdInput("");
      await load(); // Tải lại danh sách sau khi thêm
    } catch (e: any) {
      setError(e?.message || "Chat ID đã tồn tại hoặc không hợp lệ");
    } finally {
      setAdding(false);
    }
  };

  const deleteRecipient = async (id: string) => {
    if (!confirm("Bạn có chắc muốn xóa Chat ID này?")) return;
    setError(null);
    try {
      await api.deleteRecipient(id);
      await load();
    } catch (e: any) {
      setError(e?.message || "Không thể xóa Chat ID");
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-20">
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm font-semibold animate-bounce">
          {error}
        </div>
      )}

      {/* Profile Section */}
      <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm">
        <h3 className="text-xl font-bold text-slate-800 mb-6 flex items-center gap-2">
          <UserIcon size={24} className="text-indigo-600" />
          Thông tin cá nhân
        </h3>
        <div className="flex flex-col sm:flex-row items-center gap-8">
          <div className="relative group">
            <img
              src={user?.picture || "https://actvn.edu.vn/Images/actvn_big_icon.png"}
              className="w-24 h-24 rounded-3xl shadow-lg object-cover"
              alt="profile"
            />
            <div className="absolute bottom-0 right-0 p-2 bg-cyan-600 text-white rounded-xl shadow-lg">
              <Shield size={16} />
            </div>
          </div>
          <div className="flex-1 text-center sm:text-left">
            <h4 className="text-2xl font-black text-slate-900">{user?.name || "Người dùng"}</h4>
            <p className="text-slate-500 flex items-center justify-center sm:justify-start gap-2 mt-1">
              <Mail size={16} />
              {user?.email || "Chưa cập nhật email"}
            </p>
          </div>
        </div>
      </div>

      {/* Integrations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Telegram Section */}
        <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Bot className="text-sky-500" size={24} />
              Telegram Bot
            </h3>
            <a
              href="https://t.me/userinfobot"
              target="_blank"
              rel="noreferrer"
              className="text-sky-500 hover:text-sky-600 transition-colors"
              title="Lấy Chat ID của bạn"
            >
              <ExternalLink size={20} />
            </a>
          </div>
          <p className="text-sm text-slate-500 mb-6">
            Nhận thông báo nhắc nhở và cảnh báo đo nhịp tim qua Telegram.
          </p>

          <div className="space-y-4 flex-1">
            <div className="flex gap-2">
              <input
                value={chatIdInput}
                onChange={(e) => setChatIdInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addRecipient()}
                placeholder="Nhập Chat ID (Vd: 12345678)"
                className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-2 focus:ring-sky-500 focus:outline-none transition-all"
              />
              <button
                onClick={addRecipient}
                disabled={adding}
                className="px-4 py-2.5 bg-sky-500 text-white rounded-xl hover:bg-sky-600 disabled:opacity-50 transition-colors"
              >
                <Plus size={20} />
              </button>
            </div>

            <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1 custom-scrollbar">
              {recipients.length === 0 ? (
                <div className="text-center py-4 border-2 border-dashed border-slate-100 rounded-2xl text-slate-400 text-xs">
                  Chưa có Chat ID nào được đăng ký
                </div>
              ) : (
                recipients.map((r) => (
                  <div
                    key={r._id}
                    className="p-3 bg-sky-50 border border-sky-100 rounded-xl flex items-center justify-between group hover:border-sky-300 transition-all"
                  >
                    <div className="text-xs font-mono font-bold text-sky-800">
                      ID: {r.chatID}
                    </div>
                    <button
                      onClick={() => deleteRecipient(r._id)}
                      className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-all"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Blynk Section (UI Only) */}
        <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Smartphone className="text-emerald-500" size={24} />
              Blynk IoT
            </h3>
            <button className="text-emerald-500"><ExternalLink size={20} /></button>
          </div>
          <p className="text-sm text-slate-500 mb-6">
            Đồng bộ dữ liệu nhịp tim và SpO2 với ứng dụng di động Blynk IoT.
          </p>
          <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-between mt-auto">
            <div className="text-xs font-mono font-bold text-emerald-800 truncate mr-2">
              Token: BK_882...X12
            </div>
            <button className="shrink-0 px-3 py-1.5 bg-white border border-emerald-200 text-emerald-700 text-[10px] font-black uppercase rounded-lg hover:bg-emerald-100 transition-colors">
              Làm mới
            </button>
          </div>
        </div>
      </div>

      {/* System Config */}
      <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm">
        <h3 className="text-lg font-bold text-slate-800 mb-6 flex items-center gap-2">
          <Shield className="text-indigo-600" size={24} />
          Cấu hình hệ thống (ESP32)
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <label className="block">
            <span className="text-sm font-bold text-slate-700">Servo Timeout (ms)</span>
            <input
              type="number"
              value={config?.servoTimeout ?? 10000}
              onChange={(e) =>
                setConfig((p) => ({ ...ensureConfig(p), servoTimeout: Number(e.target.value) }))
              }
              className="mt-2 w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-sm font-bold text-slate-700">Chế độ bảo mật</span>
            <div
              onClick={() => setConfig((p) => ({ ...ensureConfig(p), lockRFIDOutsideReminder: !p?.lockRFIDOutsideReminder }))}
              className="mt-2 flex items-center gap-3 cursor-pointer p-2 hover:bg-slate-50 rounded-xl transition-colors"
            >
              <div className={`w-12 h-6 rounded-full relative transition-colors ${config?.lockRFIDOutsideReminder ? 'bg-indigo-600' : 'bg-slate-300'}`}>
                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${config?.lockRFIDOutsideReminder ? 'right-1' : 'left-1'}`}></div>
              </div>
              <span className="text-sm text-slate-600 font-semibold">Khóa RFID ngoài giờ nhắc</span>
            </div>
          </label>

          <label className="block">
            <span className="text-sm font-bold text-slate-700">WiFi SSID</span>
            <input
              value={config?.wifiSSID ?? ""}
              onChange={(e) => setConfig((p) => ({ ...ensureConfig(p), wifiSSID: e.target.value }))}
              className="mt-2 w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-sm font-bold text-slate-700">WiFi Password</span>
            <input
              type="password"
              value={config?.wifiPassword ?? ""}
              onChange={(e) => setConfig((p) => ({ ...ensureConfig(p), wifiPassword: e.target.value }))}
              className="mt-2 w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-8">
          <button
            onClick={saveConfig}
            disabled={saving}
            className="w-full sm:w-auto px-8 py-3 bg-indigo-600 text-white rounded-2xl font-black text-sm hover:bg-indigo-700 shadow-lg shadow-indigo-100 disabled:opacity-50 transition-all active:scale-95"
          >
            {saving ? "ĐANG LƯU..." : "CẬP NHẬT CẤU HÌNH"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsPanel;