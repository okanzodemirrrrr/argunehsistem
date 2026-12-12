export const EQUIPMENT_CATEGORIES = ["ED", "ET", "Ortak", "Mekanik", "Güç", "Test aleti", "Yazılım"] as const;
export const EQUIPMENT_STATUSES = ["Araştırılıyor", "Karar verildi", "Sipariş edildi", "Geldi", "Test edildi"] as const;
export const RISK_LEVELS = ["Yok", "Gri alan", "Riskli"] as const;
export const POWER_TYPES = ["AC", "DC", "AC/DC"] as const;
export const SECTION_STATUSES = ["Başlanmadı", "Taslak", "İncelemede", "Tamamlandı"] as const;
export const TASK_STATUSES = ["Açık", "Devam ediyor", "Tamamlandı"] as const;
export const TASK_PRIORITIES = ["Düşük", "Normal", "Yüksek"] as const;

export const STATUS_COLORS: Record<string, string> = {
  "Araştırılıyor": "bg-surface-2 text-ink ring-line-strong",
  "Karar verildi": "bg-info/10 text-info ring-info/35",
  "Sipariş edildi": "bg-warn/10 text-warn ring-warn/35",
  "Geldi": "bg-accent/10 text-accent ring-accent/35",
  "Test edildi": "bg-ok/10 text-ok ring-ok/35",
  "Başlanmadı": "bg-surface-2 text-ink-muted ring-line-strong",
  "Taslak": "bg-warn/10 text-warn ring-warn/35",
  "İncelemede": "bg-info/10 text-info ring-info/35",
  "Tamamlandı": "bg-ok/10 text-ok ring-ok/35",
  "Açık": "bg-surface-2 text-ink ring-line-strong",
  "Devam ediyor": "bg-info/10 text-info ring-info/35",
};

export const RISK_COLORS: Record<string, string> = {
  "Yok": "bg-surface-2 text-ink-muted ring-line-strong",
  "Gri alan": "bg-warn/15 text-warn ring-warn/35",
  "Riskli": "bg-err/15 text-err ring-err/35",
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
  priority: "öncelik", due_date: "son tarih", completion_mode: "tamamlanma şekli", equipment_id: "ekipman", section_id: "bölüm",
  page_limit: "sayfa sınırı",
};

export const ENTITY_LABELS: Record<string, string> = {
  equipment: "ekipman",
  report_section: "rapor bölümü",
  task: "görev",
  report: "rapor",
  tyf: "TYF",
  report_draft: "taslak",
  member_document: "belge",
};
