export function projectOf(name?: string) { return name?.split('/')[0] || 'Unspecified'; }
export function serviceOf(name?: string) { return name?.includes('/') ? name.slice(name.indexOf('/')+1) : name || 'Unspecified'; }
export const FILTER_NAMES: Record<string,[string,string]> = {team:['Team','All teams'], type:['Application type','All application types'], scanType:['Scan type','All scan types'], app:['Service','All services'], project:['Project','All projects'], tag:['Image tag','All image tags'], severity:['Severity','All severities'], scanner:['Scanner','All scanners'], category:['Category','All categories'], sla:['SLA status','All SLA statuses'], age:['Finding age','All age ranges'], status:['Status','All statuses'], gate:['Gate status','All gate statuses'], role:['Role','All roles']};

// Persisted access entries are exact application names or project:<name> grants.
export function accessOptions(names: string[]) {
  return [...new Set([...names.filter(n=>n.includes('/')).map(n=>`project:${projectOf(n)}`), ...names])].sort((a,b)=>Number(b.startsWith('project:'))-Number(a.startsWith('project:'))||a.localeCompare(b));
}
export function accessLabel(grant: string) { return grant.startsWith('project:') ? `Project: ${grant.slice(8)} (all services)` : grant; }
