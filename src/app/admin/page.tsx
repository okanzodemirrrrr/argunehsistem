import { redirect } from "next/navigation";

// Asıl yönlendirme src/proxy.ts'te yapılır (oturum yoksa /giris). Proxy'yi geçen istek oturumludur.
export default function AdminPage() {
  redirect("/panel");
}
