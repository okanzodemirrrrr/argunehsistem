import { redirect } from "next/navigation";
import { getMember } from "@/lib/auth";

/** Üye Hareketleri sadece admin içindir: oturum yoksa girişe, üye ise panele yönlendirilir (veri de RLS ile sadece admine açık). */
export default async function ActivityAdminLayout({ children }: { children: React.ReactNode }) {
  const me = await getMember();
  if (!me) redirect("/giris");
  if (me.role !== "admin") redirect("/panel?yetki=yok");
  return <>{children}</>;
}
