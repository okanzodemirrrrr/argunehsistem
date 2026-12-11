export const EQUIPMENT_CATEGORIES = ["ED", "ET", "Ortak", "Mekanik", "Güç", "Test aleti", "Yazılım"] as const;
export const EQUIPMENT_STATUSES = ["Araştırılıyor", "Karar verildi", "Sipariş edildi", "Geldi", "Test edildi"] as const;
export const RISK_LEVELS = ["Yok", "Gri alan", "Riskli"] as const;
export const POWER_TYPES = ["AC", "DC", "AC/DC"] as const;
export const SECTION_STATUSES = ["Başlanmadı", "Taslak", "İncelemede", "Tamamlandı"] as const;
export const TASK_STATUSES = ["Açık", "Devam ediyor", "Tamamlandı"] as const;
export const TASK_PRIORITIES = ["Düşük", "Normal", "Yüksek"] as const;

export const STATUS_COLORS: Record<string, string> = {
  "Araştırılıyor": "bg-slate-100 text-slate-700 ring-slate-300",
  "Karar verildi": "bg-blue-50 text-blue-700 ring-blue-200",
  "Sipariş edildi": "bg-amber-50 text-amber-800 ring-amber-200",
  "Geldi": "bg-violet-50 text-violet-700 ring-violet-200",
  "Test edildi": "bg-emerald-50 text-emerald-700 ring-emerald-200",
  "Başlanmadı": "bg-slate-100 text-slate-600 ring-slate-300",
  "Taslak": "bg-amber-50 text-amber-800 ring-amber-200",
  "İncelemede": "bg-blue-50 text-blue-700 ring-blue-200",
  "Tamamlandı": "bg-emerald-50 text-emerald-700 ring-emerald-200",
  "Açık": "bg-slate-100 text-slate-700 ring-slate-300",
  "Devam ediyor": "bg-blue-50 text-blue-700 ring-blue-200",
};

export const RISK_COLORS: Record<string, string> = {
  "Yok": "bg-slate-100 text-slate-600 ring-slate-300",
  "Gri alan": "bg-amber-100 text-amber-900 ring-amber-300",
  "Riskli": "bg-red-100 text-red-800 ring-red-300",
};

/** Ekipman alanlarının Türkçe adları (akış ve tablolar için) */
export const FIELD_LABELS: Record<string, string> = {
  name: "ad", category: "kategori", brand_model: "marka/model", purpose: "açıklama",
  quantity: "adet", status: "durum", responsible_id: "sorumlu", supplier_url: "tedarik linki",
  price: "fiyat", currency: "para birimi", notes: "notlar", freq_min_mhz: "frekans (min)",
  freq_max_mhz: "frekans (maks)", instant_bw_mhz: "anlık BW", channel_count: "kanal sayısı",
  output_power_w: "çıkış gücü (W)", output_power_dbm: "çıkış gücü (dBm)",
  antenna_gain_dbi: "anten kazancı", size_mm: "boyut", weight_kg: "ağırlık",
  power_draw_w: "güç çekimi", power_type: "AC/DC", risk_level: "risk", risk_reason: "risk gerekçesi",
  model_path: "3D model", model_format: "3D model", decision_reason: "karar gerekçesi",
  decision_alternatives: "alternatifler", content_html: "içerik", title: "başlık",
  number: "numara", assignee_id: "sorumlu", sort_order: "sıra", description: "açıklama",
  priority: "öncelik", due_date: "son tarih", equipment_id: "ekipman", section_id: "bölüm",
  page_limit: "sayfa sınırı",
};

export const ENTITY_LABELS: Record<string, string> = {
  equipment: "ekipman",
  report_section: "rapor bölümü",
  task: "görev",
  report: "rapor",
  tyf: "TYF",
};
