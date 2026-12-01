import type { Finding } from './mock-data';

export function findingsHref(filters: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams();
  Object.entries(filters).forEach(([k,v]) => { if (v && v !== 'all') q.set(k,v); });
  return '/dashboard/findings' + (q.size ? '?' + q.toString() : '');
}
export function findingHref(id: string) { return '/dashboard/findings/' + encodeURIComponent(id); }
export function scanHref(f: Finding) {
  return f.applicationId && f.tagId && f.scanId ? `/dashboard/applications/${encodeURIComponent(f.applicationId)}/tags/${encodeURIComponent(f.tagId)}/scans/${encodeURIComponent(f.scanId)}` : undefined;
}
// Do not equate scanner name or rule severity with confirmed CVE risk.
export function findingCategory(f: Finding): string {
  if (f.cve || f.cwe || /^(image scan|sca|dast|secrets)$/i.test(f.scanType)) return 'Security';
  if (/checkstyle|hadolint|\bpmd\b/i.test(f.scanner)) return 'Code Quality (review)';
  return 'Unclassified';
}
export function exportFindings(fs: Finding[]) {
  const quote=(v: unknown)=>{ let s=String(v??''); if (/^[\s]*[=+\-@\t\r]/.test(s)) s="'"+s; return '"'+s.replaceAll('"','""')+'"'; };
  const rows=[['ID','Application','Tag','Scanner','Severity','Status','CVE','CWE','Title','Found at'],...fs.map(f=>[f.id,f.applicationName,f.tag,f.scanner,f.severity,f.status,f.cve,f.cwe,f.title,f.foundAt])];
  const url=URL.createObjectURL(new Blob([rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a'); a.href=url; a.download='vulnera-findings.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
