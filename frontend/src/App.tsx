import React, { useState, useEffect, useCallback } from "react";
import {
  LayoutDashboard,
  Pill,
  IdCard,
  Activity,
  Terminal,
  History,
  Settings,
  LogOut,
  Bell,
  HeartPulse, // Đổi icon cho hợp với y tế
  User as UserIcon,
  ChevronRight,
  Menu,
  X,
} from "lucide-react";
import Dashboard from "./components/Dashboard";
import MedicineManager from "./components/MedicineManager";
import RFIDManager from "./components/RFIDManager";
import HealthMonitor from "./components/HealthMonitor";
import Console from "./components/Console";
import HistoryLogs from "./components/HistoryLogs";
import SettingsPanel from "./components/SettingsPanel";
import Login from "./components/Login";
import { User, CabinetStatus, MedicineDraft } from "../types";
import { api } from "./api";
import { getSocket } from "../socket";

const App: React.FC = () => {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  // ĐẶT HEALTH LÀM MÀN HÌNH MẶC ĐỊNH
  const [activeTab, setActiveTab] = useState("health");
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const [targetMedicineId, setTargetMedicineId] = useState<string | null>(null);

  const [cabinetStatus, setCabinetStatus] = useState<CabinetStatus>({
    isOpen: false,
    ledOn: false,
    buzzerOn: false,
    manualOverride: true,
    lastSync: new Date().toISOString(),
  });

  const mapAnyStatusToCabinetStatus = useCallback(
    (payload: any): CabinetStatus => {
      const now = new Date().toISOString();
      const lockOutside = payload?.config?.lockRFIDOutsideReminder;
      const manual =
        payload?.manualOverride ?? payload?.manual ?? payload?.allowManual;

      return {
        isOpen: Boolean(
          payload?.isOpen ?? payload?.doorOpen ?? payload?.open ?? cabinetStatus.isOpen
        ),
        ledOn: Boolean(
          payload?.ledOn ?? payload?.led ?? payload?.light ?? cabinetStatus.ledOn
        ),
        buzzerOn: Boolean(
          payload?.buzzerOn ?? payload?.buzzer ?? payload?.alarm ?? cabinetStatus.buzzerOn
        ),
        manualOverride:
          typeof manual === "boolean"
            ? manual
            : typeof lockOutside === "boolean"
              ? !lockOutside
              : cabinetStatus.manualOverride,
        lastSync: payload?.lastSync ?? now,
      };
    },
    [
      cabinetStatus.buzzerOn,
      cabinetStatus.isOpen,
      cabinetStatus.ledOn,
      cabinetStatus.manualOverride,
    ]
  );

  useEffect(() => {
    let cancelled = false;

    api
      .getStatus()
      .then((status) => {
        if (cancelled) return;
        setCabinetStatus(mapAnyStatusToCabinetStatus(status));
      })
      .catch(() => { });

    const socket = getSocket();

    const onInitialStatus = (status: any) => {
      setCabinetStatus((prev: CabinetStatus) => ({
        ...prev,
        ...mapAnyStatusToCabinetStatus(status),
      }));
    };

    const onStatusUpdate = (status: any) => {
      setCabinetStatus((prev: CabinetStatus) => ({
        ...prev,
        ...mapAnyStatusToCabinetStatus(status),
      }));
    };

    socket.on("initial_status", onInitialStatus);
    socket.on("status_update", onStatusUpdate);

    return () => {
      cancelled = true;
      socket.off("initial_status", onInitialStatus);
      socket.off("status_update", onStatusUpdate);
    };
  }, [mapAnyStatusToCabinetStatus]);

  const handleLogin = (u: User) => {
    setUser(u);
    setIsLoggedIn(true);
  };

  const handleLogout = () => {
    setIsLoggedIn(false);
    setUser(null);
    setActiveTab("health"); // Trả về tab sức khỏe khi logout
  };

  // ƯU TIÊN MENU NHỊP TIM LÊN ĐẦU
  const menuItems = [
    { id: "health", label: "Theo dõi Nhịp tim", icon: Activity },
    { id: "dashboard", label: "Tổng quan", icon: LayoutDashboard },
    { id: "medicines", label: "Quản lý thuốc", icon: Pill },
    { id: "rfid", label: "Thẻ RFID", icon: IdCard },
    { id: "history", label: "Lịch sử Hệ thống", icon: History },
    { id: "console", label: "Điều khiển Tủ", icon: Terminal },
    { id: "settings", label: "Cài đặt", icon: Settings },
  ];

  if (!isLoggedIn) {
    return <Login onLogin={handleLogin} />;
  }

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden">
      {/* Sidebar - Desktop */}
      <aside className="hidden md:flex flex-col w-64 bg-white border-r border-slate-200 shadow-sm z-20">
        <div className="p-6 border-b border-slate-100">
          <div className="flex items-center gap-3">
            {/* ĐỔI LOGO SANG NHỊP TIM VÀ TÔNG MÀU ĐỎ HỒNG Y TẾ */}
            <div className="bg-rose-500 p-2.5 rounded-xl text-white shadow-lg shadow-rose-200">
              <HeartPulse size={24} />
            </div>
            <div className="flex flex-col">
              <h1 className="text-xl font-black text-slate-800 leading-tight">Health<span className="text-rose-500">Monitor</span></h1>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Hệ Thống Đo Nhịp Tim</span>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2 overflow-y-auto custom-scrollbar">
          {menuItems.map((item) => {
            const isActive = activeTab === item.id;
            // Làm nổi bật riêng tab nhịp tim bằng màu rose nếu được chọn
            const activeColor = item.id === "health"
              ? "bg-rose-50 text-rose-600 font-bold"
              : "bg-cyan-50 text-indigo-700 font-bold";

            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${isActive
                  ? activeColor
                  : "text-slate-500 hover:bg-slate-50 hover:text-slate-700 font-semibold"
                  }`}
              >
                <item.icon size={20} className={isActive && item.id === "health" ? "text-rose-500 animate-pulse" : ""} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100">
          <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl mb-3">
            <img
              src={
                user?.picture ||
                "https://actvn.edu.vn/Images/actvn_big_icon.png"
              }
              className="w-10 h-10 rounded-full border-2 border-white shadow-sm"
              alt="avatar"
            />
            <div className="flex-1 overflow-hidden">
              <p className="text-sm font-bold text-slate-800 truncate">
                {user?.name}
              </p>
              <p className="text-xs text-slate-500 truncate">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-2 text-slate-500 hover:text-rose-600 transition-colors"
          >
            <LogOut size={18} />
            <span className="text-sm font-bold">Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* Mobile Menu Overlay */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm md:hidden transition-opacity"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Mobile Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white shadow-2xl transform transition-transform md:hidden ${isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"
          }`}
      >
        <div className="p-6 flex items-center justify-between border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="bg-rose-500 p-2 rounded-lg text-white">
              <HeartPulse size={20} />
            </div>
            <span className="font-black text-slate-800">HealthMonitor</span>
          </div>
          <button onClick={() => setIsMobileMenuOpen(false)} className="text-slate-400 hover:text-slate-600">
            <X size={24} />
          </button>
        </div>
        <nav className="p-4 space-y-1 overflow-y-auto">
          {menuItems.map((item) => {
            const isActive = activeTab === item.id;
            const activeColor = item.id === "health"
              ? "bg-rose-50 text-rose-600 font-bold"
              : "bg-cyan-50 text-indigo-700 font-bold";

            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setIsMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl ${isActive
                  ? activeColor
                  : "text-slate-500 font-semibold"
                  }`}
              >
                <item.icon size={20} className={isActive && item.id === "health" ? "text-rose-500" : ""} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col h-full overflow-hidden relative">
        <header className="h-16 bg-white/80 backdrop-blur-md border-b border-slate-200 px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-4">
            <button
              className="md:hidden text-slate-500 hover:text-slate-800"
              onClick={() => setIsMobileMenuOpen(true)}
            >
              <Menu size={24} />
            </button>
            <h2 className="text-lg font-black text-slate-800 capitalize">
              {menuItems.find((item) => item.id === activeTab)?.label}
            </h2>
          </div>
          <div className="flex items-center gap-4">
            {/* TRẠNG THÁI KẾT NỐI ESP32 */}
            <div className="flex items-center gap-2 bg-emerald-50 text-emerald-700 px-4 py-1.5 rounded-full text-xs font-bold border border-emerald-100 shadow-sm">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
              ESP32 Online
            </div>
            <button className="p-2.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-full transition-all">
              <Bell size={20} />
            </button>
          </div>
        </header>

        <section className="flex-1 overflow-y-auto p-4 sm:p-6 scroll-smooth bg-slate-50/50">
          {activeTab === "health" && <HealthMonitor />}

          {activeTab === "dashboard" && (
            <Dashboard
              cabinetStatus={cabinetStatus}
              onNavigateToMedicine={(id) => {
                setTargetMedicineId(id);
                setActiveTab("medicines");
              }}
            />
          )}
          {activeTab === "medicines" && (
            <MedicineManager
              highlightedId={targetMedicineId}
              onClearHighlight={() => setTargetMedicineId(null)}
            />
          )}
          {activeTab === "rfid" && (
            <RFIDManager
              onCreateMedicineFromUid={async (draft) => {
                await api.createMedicine({
                  ...draft,
                  name: draft.name || `Thuoc ${draft.uid}`,
                  quantity: draft.quantity || 1,
                });
              }}
            />
          )}
          {activeTab === "console" && (
            <Console status={cabinetStatus} setStatus={setCabinetStatus} />
          )}
          {activeTab === "history" && <HistoryLogs />}
          {activeTab === "settings" && <SettingsPanel user={user} />}
        </section>
      </main>
    </div>
  );
};

export default App;