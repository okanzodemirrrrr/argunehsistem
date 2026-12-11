import { AlertTriangle } from "lucide-react";
import { Badge } from "../ui";
import { RISK_COLORS, STATUS_COLORS } from "@/lib/constants";

export const StatusBadge = ({ s }: { s: string }) => <Badge className={STATUS_COLORS[s]}>{s}</Badge>;

export function RiskBadge({ level, reason }: { level: string; reason?: string | null }) {
  if (level === "Yok") return null;
  return (
    <Badge className={RISK_COLORS[level]}>
      <span title={reason ?? undefined} className="inline-flex items-center gap-1"><AlertTriangle size={12} /> {level}</span>
    </Badge>
  );
}

export function fmtNum(n: number | null | undefined, unit = "") {
  if (n === null || n === undefined) return "—";
  return `${Number(n).toLocaleString("tr-TR", { maximumFractionDigits: 3 })}${unit ? " " + unit : ""}`;
}

export function fmtFreq(min: number | null, max: number | null) {
  if (min === null && max === null) return "—";
  return `${fmtNum(min)} – ${fmtNum(max)} MHz`;
}
