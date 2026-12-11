export type Role = "admin" | "member";

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  can_edit_content?: boolean;
  created_at: string;
};

export type Equipment = {
  id: string;
  name: string;
  category: string;
  brand_model: string | null;
  purpose: string | null;
  quantity: number;
  status: string;
  responsible_id: string | null;
  supplier_url: string | null;
  price: number | null;
  currency: string | null;
  notes: string | null;
  freq_min_mhz: number | null;
  freq_max_mhz: number | null;
  instant_bw_mhz: number | null;
  channel_count: number | null;
  output_power_w: number | null;
  output_power_dbm: number | null;
  antenna_gain_dbi: number | null;
  size_mm: string | null;
  weight_kg: number | null;
  power_draw_w: number | null;
  power_type: string | null;
  risk_level: string;
  risk_reason: string | null;
  model_path: string | null;
  model_format: "glb" | "gltf" | "stl" | null;
  decision_reason: string | null;
  decision_alternatives: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type Report = {
  id: string;
  title: string;
  code: string;
  page_limit: number;
  due_date: string | null;
  updated_at: string;
};

export type ReportSection = {
  id: string;
  report_id: string;
  number: string;
  title: string;
  content_html: string;
  status: string;
  assignee_id: string | null;
  sort_order: number;
  estimated_pages: number;
  points: number | null;
  guidance: string | null;
  updated_by: string | null;
  updated_at: string;
};

export type Task = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assignee_id: string | null;
  due_date: string | null;
  equipment_id: string | null;
  section_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type Attachment = {
  id: string;
  entity_type: string;
  entity_id: string | null;
  bucket: "models" | "images" | "attachments";
  path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
};

export type Activity = {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_title: string | null;
  details: { changed?: string[]; status?: string | null; diff?: { key: string; old: string | null; new: string | null }[] };
  created_at: string;
};

export type DeadlineKind = "basvuru" | "tyf_due" | "tyf_result" | "ktr_due" | "ktr_result" | "video_due" | "finalist" | "yarisma" | "teknofest" | "diger";
export type Deadline = {
  id: string;
  kind: DeadlineKind;
  label: string;
  date: string | null;
  date_end: string | null;
  date_text: string | null;
  time_text: string | null;
  note: string | null;
  sort_order: number;
  updated_by: string | null;
  updated_at: string;
};

export type TyfAnswer = {
  id: string;
  question_no: number;
  question: string;
  char_limit: number | null;
  answer: string;
  suggest_kind: "none" | "toplam_guc" | "kanal_sayisi" | "calisma_bandi" | "bant_guc_dbi" | "swap";
  updated_by: string | null;
  updated_at: string;
};

export type VideoInfo = {
  id: number;
  purpose: string;
  file_format: string | null;
  max_size: string | null;
  max_duration: string | null;
  min_quality: string | null;
  submission: string | null;
  youtube_url: string | null;
  notes: string | null;
  kys_status: string;
  kys_sent_at: string | null;
  updated_by: string | null;
  updated_at: string;
};

export type VideoScene = {
  id: string;
  scene_no: number;
  duration_s: number | null;
  shows: string;
  narration: string;
  section: "ozet" | "gelistirme" | "sistem_test";
  responsible_id: string | null;
  sort_order: number;
  updated_by: string | null;
  updated_at: string;
};

export type VideoCheck = { id: string; item: string; done: boolean; sort_order: number; updated_by: string | null; updated_at: string };
