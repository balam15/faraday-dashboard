"use client";
import { useFindings } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { RemediationRegister } from "@/components/remediation-register";

export default function RemediationPage() {
  const data = useFindings();
  return <div><Header title="Remediation" subtitle="Track findings from detection through disposition"/><div className="p-6"><RemediationRegister findings={data.findings} loading={data.loading} error={data.error}/></div></div>;
}
