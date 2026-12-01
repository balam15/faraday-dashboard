import Link from 'next/link';
import { cn } from '@/lib/utils';
import { ArrowUpRight, type LucideIcon } from 'lucide-react';

type Accent = 'slate' | 'red' | 'orange' | 'green' | 'blue' | 'yellow';
const ACCENT: Record<Accent,string> = {slate:'text-[#18263b]',red:'text-[#c93445]',orange:'text-[#d76b23]',green:'text-[#16866a]',blue:'text-[#315ee7]',yellow:'text-[#af7908]'};
export function StatCard({label,value,note,icon:Icon,accent='slate',href,onClick}: {label:string;value:React.ReactNode;note?:string;icon?:LucideIcon;accent?:Accent;href?:string;onClick?:()=>void}) {
  const interactive=!!(href||onClick);
  const cls=cn('v3-kpi relative block w-full min-w-0 rounded-xl border border-border bg-white p-4 text-left shadow-sm',interactive&&'v3-interactive');
  const content=<><div className="flex items-start justify-between gap-1"><span className="text-xs font-semibold text-muted-foreground">{label}</span>{Icon&&<Icon className={cn('h-4 w-4 shrink-0',ACCENT[accent])}/>}</div><div className={cn('mt-2 text-[29px] font-bold leading-tight tracking-tight tabular-nums break-words',ACCENT[accent])}>{value}</div>{note&&<div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">{note}{interactive&&<ArrowUpRight className="h-3 w-3 text-primary shrink-0"/>}</div>}</>;
  return href?<Link className={cls} href={href}>{content}</Link>:onClick?<button type="button" className={cls} onClick={onClick}>{content}</button>:<div className={cls}>{content}</div>;
}
