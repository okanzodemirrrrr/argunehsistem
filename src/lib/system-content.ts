import seed from "@/content/system-content.json";

export type Block = {
  id: string; chain: "ED" | "ET"; title: string; what: string; why: string; mistake: string;
  equipment: { category: string; keyword: string };
};
export type TaskCard = { id: string; side: "ED" | "ET"; title: string; ktr: string; definition: string; expectation: string; subsystem: string };
export type Term = { term: string; definition: string };
export type QuizQ = { question: string; options: string[]; answer: number; explanation: string };
export type SystemContent = { pitch: string; safety: string[]; blocks: Block[]; tasks: TaskCard[]; glossary: Term[]; quiz: QuizQ[] };

export const SEED_CONTENT = seed as SystemContent;

/** Veritabanındaki içerik eksik alan içeriyorsa başlangıç içeriğiyle tamamlanır */
export function withDefaults(data: Partial<SystemContent> | null | undefined): SystemContent {
  return { ...SEED_CONTENT, ...(data ?? {}) } as SystemContent;
}
