"use client";
import { FILTER_NAMES } from '@/lib/project-scope';
export interface FilterSpec { key:string; label:string; options:string[]; }
export function Toolbar({filters,values,onChange,onReset,note}:{filters:FilterSpec[];values:Record<string,string>;onChange:(key:string,value:string)=>void;onReset:()=>void;note?:string}){
 return <div className="v3-toolbar">{filters.map(f=>{const [label,all]=FILTER_NAMES[f.key]??[f.label,`All ${f.label}`];const value=values[f.key]??'all';return <label className="v3-field" key={f.key}><span>{label}</span><select className="v3-filter" value={value} onChange={e=>onChange(f.key,e.target.value)}><option value="all">{all}</option>{[...new Set([...f.options,...(value==='all'?[]:[value])])].filter(o=>o&&o!=='all').map(o=><option key={o} value={o}>{o}</option>)}</select></label>})}<button type="button" className="v3-filter cursor-pointer" onClick={onReset}>Reset filters</button>{note&&<span className="v3-toolbar-note">{note}</span>}</div>;
}
