"use client";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { EquipmentForm } from "@/components/equipment/EquipmentForm";

export default function NewEquipment() {
  const router = useRouter();
  return (
    <div>
      <PageHeader title="Yeni ekipman" />
      <EquipmentForm onSaved={(id) => router.push(`/ekipmanlar/${id}`)} onCancel={() => router.push("/ekipmanlar")} />
    </div>
  );
}
