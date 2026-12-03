import type { Finding } from './mock-data';
import { wibDateKey } from './timezone';

/** Record-based velocity, NOT a reconstruction of all historical transitions. */
export function findingVelocity(findings: Finding[], weeks = 8, now = new Date()) {
  const day = 86400000;
  const key = wibDateKey(now);
  const weekday = new Date(`${key}T00:00:00Z`).getUTCDay();
  const midnight = Date.parse(`${key}T00:00:00+07:00`);
  const start = midnight - ((weekday+6)%7 + (weeks-1)*7)*day;
  const data = Array.from({length:weeks},(_,i)=>({week:wibDateKey(new Date(start+i*7*day)),New:0,Mitigated:0}));
  let unknownDetected=0, unknownMitigated=0;
  const add=(value:string|null|undefined,key:'New'|'Mitigated')=>{
    const t=value?Date.parse(value):NaN;
    if(!Number.isFinite(t)) return false;
    const i=Math.floor((t-start)/(7*day));
    if(i>=0 && i<weeks && t<=now.getTime()) data[i][key]++;
    return true;
  };
  for(const f of findings){
    if(!add(f.foundAt,'New')) unknownDetected++;
    if(f.status==='mitigated'&&!add(f.statusAt,'Mitigated')) unknownMitigated++;
  }
  return {data,unknownDetected,unknownMitigated,newCount:data.reduce((n,p)=>n+p.New,0),mitigatedCount:data.reduce((n,p)=>n+p.Mitigated,0)};
}
