import React, { useEffect, useMemo, useState } from "react";
import {
  IdCard,
  Plus,
  Link,
  Unlink,
  Activity,
  AlertCircle,
} from "lucide-react";
import { api } from "../api";
import { getSocket } from "../../socket";
import type { Medicine, MedicineDraft, RFIDCard } from "../../types";

interface RFIDManagerProps {
  onCreateMedicineFromUid?: (draft: MedicineDraft) => void;
}

const RFIDManager: React.FC<RFIDManagerProps> = ({
  onCreateMedicineFromUid,
}) => {
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scannedUid, setScannedUid] = useState("");
  const [selectedMedicineId, setSelectedMedicineId] = useState("");
  const [targetField, setTargetField] = useState<"uid" | "closeUid">("uid");

  // 1. Lọc danh sách thẻ: Bỏ qua các thẻ đã bị gỡ liên kết (bắt đầu bằng "none-")
  const cards = useMemo(() => {
    const list: RFIDCard[] = [];
    medicines.forEach((m) => {
      if (m.uid && !m.uid.startsWith("none-")) {
        list.push({
          id: `${m._id}:uid`,
          uid: m.uid,
          medicineId: m._id,
          medicineName: m.name,
        });
      }
      if (m.closeUid && !m.closeUid.startsWith("none-")) {
        list.push({
          id: `${m._id}:closeUid`,
          uid: m.closeUid,
          medicineId: m._id,
          medicineName: m.name,
        });
      }
    });
    return list;
  }, [medicines]);

  const load = async () => {
    setError(null);
    try {
      const meds = await api.listMedicines();
      setMedicines(meds);
      if (!selectedMedicineId && meds[0]?._id) {
        setSelectedMedicineId(meds[0]._id);
      }
    } catch (e: any) {
      setError(e?.message || "Khong the tai danh sach thuoc");
    }
  };

  useEffect(() => {
    load();

    const socket = getSocket();
    const onMedicinesUpdated = () => {
      load();
    };

    // 2. Lấy UID trực tiếp từ luồng log của Backend khi ESP32 quẹt thẻ
    const onNewLog = (log: any) => {
      console.log("🔔 [RFID Manager] Đã nhận tín hiệu từ Backend:", log);

      if (log && log.cardUID && log.cardUID.trim() !== "") {
        console.log("✅ Đã trích xuất mã thẻ thành công:", log.cardUID);
        setScannedUid(log.cardUID); // Điền mã thẻ thật vào giao diện
        setIsScanning(false);       // Tắt trạng thái "Đang đợi quét..."
      }
    };

    socket.on("medicines_updated", onMedicinesUpdated);
    socket.on("new_log", onNewLog); // Lắng nghe kênh new_log

    return () => {
      socket.off("medicines_updated", onMedicinesUpdated);
      socket.off("new_log", onNewLog);
    };
  }, []);

  // 3. Hàm startScan chỉ làm nhiệm vụ xóa mã cũ và bật UI chờ đợi
  const startScan = () => {
    setIsScanning(true);
    setScannedUid("");
    console.log("⏳ Bắt đầu chờ quẹt thẻ vật lý...");
  };

  const upsertFor = (
    medicine: Medicine,
    patch: Partial<Pick<Medicine, "uid" | "closeUid">>
  ) => ({
    name: medicine.name,
    uid: patch.uid ?? medicine.uid,
    closeUid: patch.closeUid ?? medicine.closeUid,
    quantity: medicine.quantity,
    expiryDate: medicine.expiryDate,
    servoPin: medicine.servoPin,
    numReminders: medicine.numReminders,
    reminderTimes: medicine.reminderTimes,
    reminderTimeout: medicine.reminderTimeout,
  });

  const assign = async () => {
    if (!scannedUid || !selectedMedicineId) return;
    const medicine = medicines.find((m) => m._id === selectedMedicineId);
    if (!medicine) return;
    setError(null);
    try {
      const payload = upsertFor(
        medicine,
        targetField === "uid" ? { uid: scannedUid } : { closeUid: scannedUid }
      );
      await api.updateMedicine(medicine._id, payload);
      setScannedUid("");
      await load();
    } catch (e: any) {
      setError(e?.message || "Khong the gan the");
    }
  };

  // 4. Gỡ liên kết: Thay bằng mã ảo "none-..." để không dính lỗi trùng lặp CSDL
  const unlink = async (card: RFIDCard) => {
    const medicine = medicines.find((m) => m._id === card.medicineId);
    if (!medicine) return;
    if (!window.confirm("Go lien ket UID nay?")) return;

    const isClose = card.id.endsWith(":closeUid");
    setError(null);
    try {
      const payload = upsertFor(
        medicine,
        isClose ? { closeUid: "" } : { uid: `none-${Date.now()}` }
      );
      await api.updateMedicine(medicine._id, payload);
      await load();
    } catch (e: any) {
      setError(e?.message || "Khong the go lien ket");
    }
  };

  const createMedicineFromScannedUid = async () => {
    if (!scannedUid) return;
    const draft = {
      name: `Thuoc ${scannedUid}`,
      uid: scannedUid.toLowerCase(),
      closeUid: "",
      quantity: 1,
      expiryDate: "",
      servoPin: 1,
      reminderTimes: [],
      reminderTimeout: 2,
    };

    try {
      if (onCreateMedicineFromUid) {
        onCreateMedicineFromUid(draft);
      } else {
        await api.createMedicine(draft);
      }
      setScannedUid("");
      await load();
    } catch (e: any) {
      setError(e?.message || "Khong the tao thuoc tu UID");
    }
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm font-semibold">
          {error}
        </div>
      )}

      <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm text-center">
        <div
          className={`w-24 h-24 mx-auto mb-6 rounded-full flex items-center justify-center transition-all ${isScanning
            ? "bg-cyan-600 text-white animate-pulse"
            : "bg-slate-50 text-slate-400"
            }`}
        >
          <IdCard size={40} />
        </div>
        <h3 className="text-2xl font-bold text-slate-800 mb-2">
          Quan ly the RFID
        </h3>
        <p className="text-slate-500 max-w-md mx-auto mb-8">
          Quet the RFID moi va lien ket voi thuoc, hoac tao thuoc moi tu UID vua quet.
        </p>
        <button
          onClick={startScan}
          disabled={isScanning}
          className={`flex items-center gap-2 mx-auto px-8 py-3 rounded-xl font-bold shadow-lg transition-all ${isScanning
            ? "bg-slate-100 text-slate-400 cursor-not-allowed"
            : "bg-cyan-600 text-white hover:bg-cyan-700 shadow-indigo-200"
            }`}
        >
          {isScanning ? (
            <>
              <Activity className="animate-spin" size={20} />
              Dang doi quet...
            </>
          ) : (
            <>
              <Plus size={20} />
              Them the moi
            </>
          )}
        </button>

        <div className="mt-6 max-w-2xl mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold"
              value={selectedMedicineId}
              onChange={(e) => setSelectedMedicineId(e.target.value)}
            >
              {medicines.map((medicine) => (
                <option key={medicine._id} value={medicine._id}>
                  {medicine.name}
                </option>
              ))}
            </select>
            <select
              className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold"
              value={targetField}
              onChange={(e) =>
                setTargetField(e.target.value as "uid" | "closeUid")
              }
            >
              <option value="uid">UID chinh</option>
              <option value="closeUid">Close UID</option>
            </select>
            <button
              onClick={assign}
              disabled={!scannedUid}
              className="px-4 py-2 bg-cyan-600 text-white rounded-xl font-bold text-sm hover:bg-cyan-700 disabled:opacity-50"
            >
              Gan UID vua quet
            </button>
          </div>
          <div className="mt-3">
            <button
              onClick={createMedicineFromScannedUid}
              disabled={!scannedUid}
              className="px-4 py-2 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              Tao thuoc moi tu UID vua quet
            </button>
          </div>
          {scannedUid && (
            <div className="mt-3 text-sm font-semibold text-slate-600">
              UID vua quet:{" "}
              <span className="font-mono font-bold text-slate-900">
                {scannedUid}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {cards.map((card) => (
          <div
            key={card.id}
            className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm flex items-center gap-6 group hover:border-indigo-200 transition-colors"
          >
            <div className="p-4 bg-slate-50 rounded-xl text-slate-400 group-hover:bg-cyan-50 group-hover:text-indigo-600 transition-colors">
              <IdCard size={32} />
            </div>
            <div className="flex-1">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  Ma the UID
                </span>
                <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">
                  Da lien ket
                </span>
              </div>
              <p className="text-lg font-mono font-bold text-slate-800">
                {card.uid}
              </p>
              <div className="mt-2 flex items-center gap-2 text-sm text-indigo-600 font-semibold">
                <Link size={14} />
                Thuoc: {card.medicineName || card.medicineId}
              </div>
            </div>
            <button
              onClick={() => unlink(card)}
              className="p-2 text-slate-300 hover:text-red-500 transition-colors"
            >
              <Unlink size={20} />
            </button>
          </div>
        ))}
      </div>

      <div className="bg-amber-50 p-6 rounded-2xl border border-amber-100 flex gap-4">
        <AlertCircle className="text-amber-600 shrink-0" size={24} />
        <div>
          <h4 className="font-bold text-amber-800">Luu y</h4>
          <p className="text-sm text-amber-700 mt-1">
            Moi the RFID chi nen lien ket voi duy nhat mot thuoc. Neu MongoDB
            bao `ns does not exist: smartmedbox.medicines` thi nghia la
            collection `medicines` chua duoc tao hoac dang xem nham database.
          </p>
        </div>
      </div>
    </div>
  );
};

export default RFIDManager;