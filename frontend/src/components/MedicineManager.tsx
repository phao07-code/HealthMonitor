import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Calendar,
  Archive,
  Save,
  X,
} from "lucide-react";
import { api } from "../api";
import { getSocket } from "../../socket";
import type { Medicine, MedicineDraft } from "../../types";

interface MedicineManagerProps {
  initialDraft?: MedicineDraft | null;
  onDraftConsumed?: () => void;
  // Nhận ID thuốc cần làm nổi bật từ App.tsx
  highlightedId?: string | null;
  onClearHighlight?: () => void;
}

const MedicineManager: React.FC<MedicineManagerProps> = ({
  initialDraft,
  onDraftConsumed,
  highlightedId,
  onClearHighlight,
}) => {
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    uid: "",
    closeUid: "",
    quantity: 0,
    expiryDate: "",
    servoPin: 1,
    reminderTimes: "",
    reminderTimeout: 2,
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const meds = await api.listMedicines();
      setMedicines(meds);
      return meds; // Trả về để xử lý highlight ngay sau khi load
    } catch (e: any) {
      setError(e?.message || "Không thể tải danh sách thuốc");
    } finally {
      setLoading(false);
    }
  };

  // 1. Khởi tạo dữ liệu lần đầu
  useEffect(() => {
    load().then((meds) => {
      // Nếu có highlightedId ngay khi vừa vào trang
      if (highlightedId && meds) {
        const target = meds.find((m: Medicine) => m._id === highlightedId);
        if (target) {
          openEdit(target);
          onClearHighlight?.();
        }
      }
    });

    const socket = getSocket();
    socket.on("medicines_updated", load);
    socket.on("medicine_qty_updated", (payload: any) => {
      const id = payload?.medicineID;
      const qty = payload?.quantity;
      if (!id || typeof qty !== "number") return;
      setMedicines((prev) =>
        prev.map((m) => (m._id === id ? { ...m, quantity: qty } : m))
      );
    });

    return () => {
      socket.off("medicines_updated");
      socket.off("medicine_qty_updated");
    };
  }, []);

  // 2. Lắng nghe thay đổi của highlightedId (Khi người dùng bấm từ Dashboard)
  useEffect(() => {
    if (highlightedId && medicines.length > 0) {
      const target = medicines.find((m) => m._id === highlightedId);
      if (target) {
        openEdit(target);
        // Tự động cuộn lên đầu trang để người dùng thấy Form
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      // Sau khi mở xong thì xóa ID highlight để tránh lặp lại logic
      onClearHighlight?.();
    }
  }, [highlightedId, medicines]);

  const filteredMedicines = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return medicines;
    return medicines.filter(
      (m) =>
        (m.name || "").toLowerCase().includes(q) ||
        (m.uid || "").toLowerCase().includes(q)
    );
  }, [medicines, searchTerm]);

  const openCreate = () => {
    setEditingId(null);
    setForm({
      name: "", uid: "", closeUid: "",
      quantity: 0, expiryDate: "", servoPin: 1,
      reminderTimes: "", reminderTimeout: 2,
    });
    setIsFormOpen(true);
  };

  const openEdit = (m: Medicine) => {
    setEditingId(m._id);
    setForm({
      name: m.name || "",
      uid: m.uid || "",
      closeUid: m.closeUid || "",
      quantity: m.quantity ?? 0,
      expiryDate: m.expiryDate || "",
      servoPin: m.servoPin ?? 1,
      reminderTimes: (m.reminderTimes || []).join(", "),
      reminderTimeout: m.reminderTimeout ?? 2,
    });
    setIsFormOpen(true);
  };

  const submit = async () => {
    setError(null);
    try {
      const reminderTimesArr = form.reminderTimes
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const payload = {
        ...form,
        name: form.name.trim(),
        uid: form.uid.trim().toLowerCase(),
        numReminders: reminderTimesArr.length,
        reminderTimes: reminderTimesArr,
      };

      if (editingId) {
        await api.updateMedicine(editingId, payload);
      } else {
        await api.createMedicine(payload);
      }

      setIsFormOpen(false);
      setEditingId(null);
      await load();
    } catch (e: any) {
      setError(e?.message || "Không thể lưu thuốc");
    }
  };

  const remove = async (m: Medicine) => {
    if (!confirm(`Xóa thuốc "${m.name}"?`)) return;
    try {
      await api.deleteMedicine(m._id);
      await load();
    } catch (e: any) {
      setError(e?.message || "Không thể xóa thuốc");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="relative w-full sm:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            type="text"
            placeholder="Tìm kiếm thuốc..."
            className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <button
          onClick={openCreate}
          className="w-full sm:w-auto flex items-center justify-center gap-2 bg-cyan-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-cyan-700 shadow-lg shadow-indigo-100"
        >
          <Plus size={20} /> Thêm thuốc mới
        </button>
      </div>

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-sm font-semibold">{error}</div>}

      {isFormOpen && (
        <div className="bg-white rounded-2xl border-2 border-indigo-500 p-6 shadow-xl animate-in slide-in-from-top duration-300">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-slate-800">
              {editingId ? `Chỉnh sửa thuốc: ${form.name}` : "Thêm thuốc mới"}
            </h3>
            <button onClick={() => { setIsFormOpen(false); setEditingId(null); }} className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-50 rounded-lg">
              <X size={18} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="text-sm font-semibold text-slate-600">Tên thuốc
              <input className="mt-1 w-full px-4 py-2 bg-slate-50 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:outline-none" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="text-sm font-semibold text-slate-600">UID thẻ
              <input className="mt-1 w-full px-4 py-2 bg-slate-50 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:outline-none" value={form.uid} onChange={(e) => setForm({ ...form, uid: e.target.value })} />
            </label>
            <label className="text-sm font-semibold text-slate-600">Số lượng
              <input type="number" className="mt-1 w-full px-4 py-2 bg-slate-50 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:outline-none" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} />
            </label>
            <label className="text-sm font-semibold text-slate-600">Giờ nhắc (ví dụ: 08:00, 20:00)
              <input className="mt-1 w-full px-4 py-2 bg-slate-50 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:outline-none" value={form.reminderTimes} onChange={(e) => setForm({ ...form, reminderTimes: e.target.value })} />
            </label>
          </div>

          <div className="mt-6 flex gap-3">
            <button onClick={submit} className="flex items-center gap-2 bg-cyan-600 text-white px-5 py-2.5 rounded-xl font-bold hover:bg-cyan-700">
              <Save size={18} /> {editingId ? "Cập nhật" : "Lưu"}
            </button>
            <button onClick={() => { setIsFormOpen(false); setEditingId(null); }} className="px-5 py-2.5 rounded-xl font-bold border border-slate-200 text-slate-600 hover:bg-slate-50">Hủy</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {!loading && filteredMedicines.map((med) => (
          <div key={med._id} className={`bg-white rounded-2xl border p-6 shadow-sm hover:shadow-md transition-all group ${editingId === med._id ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-100'}`}>
            <div className="flex justify-between items-start mb-4">
              <div className="bg-cyan-50 p-3 rounded-xl text-indigo-600"><Archive size={24} /></div>
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={() => openEdit(med)} className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-slate-50 rounded-lg"><Edit2 size={16} /></button>
                <button onClick={() => remove(med)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-slate-50 rounded-lg"><Trash2 size={16} /></button>
              </div>
            </div>
            <h4 className="text-xl font-bold text-slate-800 mb-1">{med.name}</h4>
            <p className="text-sm text-slate-500 mb-4">UID: {med.uid}</p>
            <div className="space-y-3 pt-4 border-t border-slate-50">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-400">Số lượng:</span>
                <span className={`font-bold ${med.quantity < 10 ? "text-rose-600" : "text-slate-700"}`}>{med.quantity} viên</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-400">Hạn dùng:</span>
                <span className="flex items-center gap-1 text-slate-700 font-medium"><Calendar size={14} />{med.expiryDate || "N/A"}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default MedicineManager;