import { formatWib } from "@/lib/timezone";
import { Document, Page, View, Text, StyleSheet } from '@react-pdf/renderer';
import { projectOf,serviceOf } from './project-scope';
export interface ReportData {
  appName: string;
  appDescription: string;
  imageTag: string;
  imageDigest?: string;
  scanDate: string;
  reportGeneratedAt: string;
  riskScore: number;
  mode?: "summary"|"technical";
  qualityGateStatus?: string|null; qualityGateBy?: string|null; qualityGateAt?: string|null; qualityGateNote?: string|null;
  gateStatus?: string|null; gateBy?: string|null; gateAt?: string|null; gateNote?:string|null;
  scans: Array<{
    scanner: string;
    scanType: string;
    scannedAt: string;
    findings: { critical: number; high: number; medium: number; low: number; info: number };
  }>;
  findings: Array<{
    id: string;
    title: string;
    severity: string;
    scanner: string;
    scanType: string;
    category?: string; ruleId?: string | null;
    filePath?: string;
    lineNumber?: number;
    cwe?: string;
    cve?: string;
    description: string;
    remediation?: string;
    impact?: string | null;
    stepsToReproduce?: string | null;
    severityJustification?: string | null;
    references?: string[];
    status: string;
    statusBy?:string|null; statusAt?:string|null;
    foundAt: string;
  }>;
}


// Keep React-PDF's default line metrics. A unitless lineHeight on the Page
// caused overlapping heading/subtitle text in the deployed V3.1 renderer.
const ink='#18263b', muted='#52647c', border='#dce3ed';
const s=StyleSheet.create({
 page:{fontFamily:'Helvetica',fontSize:9,color:ink,paddingTop:57,paddingBottom:49,paddingHorizontal:38},
 head:{position:'absolute',top:19,left:38,right:38,paddingBottom:8,borderBottomWidth:2,borderBottomColor:'#e6b33d',flexDirection:'row',justifyContent:'space-between',fontSize:8,color:muted},
 foot:{position:'absolute',bottom:20,left:38,right:38,paddingTop:6,borderTopWidth:0.7,borderTopColor:border,fontSize:8,color:muted,flexDirection:'row',justifyContent:'space-between'},
 title:{fontSize:20,fontWeight:'bold',marginBottom:7},sub:{fontSize:9,color:muted,marginBottom:15},
 section:{fontSize:12,fontWeight:'bold',marginTop:13,marginBottom:7},
 row:{flexDirection:'row',borderBottomWidth:0.5,borderBottomColor:border},
 cell:{fontSize:8.5,paddingHorizontal:6,paddingVertical:7},
 header:{backgroundColor:'#16243a',color:'#ffffff',fontWeight:'bold'},
 kpis:{flexDirection:'row',marginTop:12,marginBottom:7},kpi:{flex:1,borderWidth:0.7,borderColor:border,padding:8,marginRight:3},
 number:{fontSize:21,fontWeight:'bold',marginTop:5},muted:{fontSize:8,color:muted},
 note:{backgroundColor:'#f2f5f9',padding:9,marginTop:8,fontSize:8.5,color:muted},
 evidenceHead:{backgroundColor:'#eef2f7',padding:8,marginTop:13,marginBottom:5},
 finding:{fontSize:11,fontWeight:'bold',marginBottom:4},fieldLabel:{fontSize:9,fontWeight:'bold',color:ink,marginTop:6,marginBottom:3},
 paragraph:{fontSize:9,marginBottom:4},reference:{fontSize:8,color:muted,marginBottom:5},
});
const severities=['critical','high','medium','low','info'];
const statuses=['open','mitigated','accepted','false_positive'];
const statusName=(v:string)=>(({open:'Open',mitigated:'Mitigated',accepted:'Accepted',false_positive:'False positive'} as Record<string,string>)[v]||v);
const fmt = formatWib;
const severityColor:Record<string,string>={critical:'#b92f43',high:'#ba5b16',medium:'#99700d',low:'#3559bf',info:'#65748a'};
// PDF-safe display text. Keep complete source data in technical fields; only
// break long unspaced tokens for layout. Never derive a URL from shortened text.
export function pdfText(value:unknown):string {
 if(value==null)return '';
 let text:string;
 if(typeof value==='string')text=value;
 else if(typeof value==='number'||typeof value==='boolean')text=String(value);
 else {try{text=JSON.stringify(value)||'';}catch{return '';}}
 return text.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').replace(/\t/g,'    ');
}
const wrapped=(value:unknown,max=48)=>pdfText(value).replace(/\S+/g,token=>{const chars=Array.from(token);return chars.length>max?Array.from({length:Math.ceil(chars.length/max)},(_,i)=>chars.slice(i*max,(i+1)*max).join('')).join(' '):token;});
const shorten=(v:unknown,max:number)=>{const a=Array.from(pdfText(v).replace(/\s+/g,' ').trim());return a.length>max?a.slice(0,max-3).join('')+'...':a.join('');};
const label=(f:ReportData['findings'][number])=>f.cve||f.cwe||'Rule finding';
function refs(f:ReportData['findings'][number]){
 const raw=Array.isArray(f.references)?f.references:[];
 const list=[...(f.cve&&/^CVE-\d{4}-\d+$/.test(f.cve)?[`https://nvd.nist.gov/vuln/detail/${f.cve}`]:[]),...raw];
 return [...new Set(list.filter((x):x is string=>typeof x==='string').map(x=>x.trim()).filter(x=>/^https?:\/\//i.test(x)))];
}
function chunks<T>(items:T[],size:number){const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;}
function textParts(value:unknown){const text=wrapped(value);const result:string[]=[];for(const line of text.split('\n')){const chars=Array.from(line);if(!chars.length){result.push('');continue;}for(let i=0;i<chars.length;i+=850)result.push(chars.slice(i,i+850).join(''));}return result;}
function field(name:string,value:unknown){if(!pdfText(value).trim())return null;return <View><Text style={s.fieldLabel} minPresenceAhead={18}>{name}</Text>{textParts(value).map((p,i)=><Text key={i} style={s.paragraph}>{p||' '}</Text>)}</View>;}
function row(values:unknown[],widths:number[],header=false){return <View wrap={false} style={[s.row,header?s.header:{}]}>{values.map((v,i)=><Text key={i} style={[s.cell,{width:`${widths[i]}%`}]}>{wrapped(v,Math.max(9,Math.floor(widths[i]*0.85)))||'-'}</Text>)}</View>;}
function frame(data:ReportData){return [<View key="header" fixed style={s.head}><Text>VULNERA | APPLICATION SECURITY</Text><Text>{shorten(`${data.appName} / ${data.imageTag}`,60)}</Text></View>,<View key="footer" fixed style={s.foot}><Text>CONFIDENTIAL - INTERNAL USE ONLY</Text><Text render={({pageNumber,totalPages})=>`Page ${pageNumber} of ${totalPages}`}/></View>];}
function heading(title:string,subtitle:string){return <View wrap={false}><Text style={s.title}>{title}</Text><Text style={s.sub}>{subtitle}</Text></View>;}
export function generateReportPDF(data:ReportData){
 const fs=Array.isArray(data.findings)?data.findings:[];
 const scans=Array.isArray(data.scans)?data.scans:[];
 const security=fs.filter(f=>f.category!=='Code Quality');
 const quality=fs.filter(f=>f.category==='Code Quality');
 const open=fs.filter(f=>f.status==='open');
 const ordered=[...fs].sort((a,b)=>Number(b.status==='open')-Number(a.status==='open')||severities.indexOf(a.severity)-severities.indexOf(b.severity));
 const technical=data.mode==='technical';
 const uniqueRefs=technical?[...new Set(ordered.flatMap(refs))]:[];
 const refIndex=new Map(uniqueRefs.map((r,i)=>[r,i+1]));
 return <Document title={`Vulnera | ${data.appName} | ${data.imageTag}`} author="Digital Infrastructure">
 <Page size="A4" style={s.page}>{frame(data)}
 {heading('Security Assessment',`${technical?'Technical report':'Executive summary'} | Generated ${fmt(data.reportGeneratedAt)}`)}
 {row(['Project',projectOf(data.appName),'Service',serviceOf(data.appName)],[16,34,16,34])}
 {row(['Image tag',data.imageTag,'Last scan',fmt(data.scanDate)],[16,34,16,34])}
 {row(['Security risk',`${data.riskScore} / 100`,'Security gate',data.gateStatus?.toUpperCase()||'Not reviewed'],[16,34,16,34])}
 {row(['Gate reviewer',data.gateBy||'Not recorded','Reviewed',fmt(data.gateAt)],[16,34,16,34])}
 {data.gateNote&&field('Security review note',data.gateNote)}
 {row(['Quality gate',data.qualityGateStatus?.toUpperCase()||'Not reviewed','Quality reviewer',data.qualityGateBy||'Not recorded'],[16,34,16,34])}
 {data.qualityGateAt&&field('Quality reviewed',fmt(data.qualityGateAt))}
 {data.qualityGateNote&&field('Quality review note',data.qualityGateNote)}
 <View style={s.kpis}>{[['Detected',fs.length,ink],['Open',open.length,'#b92f43'],['Mitigated',fs.filter(f=>f.status==='mitigated').length,'#16866a'],['Accepted',fs.filter(f=>f.status==='accepted').length,'#315ee7'],['False positive',fs.filter(f=>f.status==='false_positive').length,muted]].map(([k,v,c])=><View key={String(k)} style={s.kpi}><Text style={s.muted}>{k}</Text><Text style={[s.number,{color:String(c)}]}>{v}</Text></View>)}</View>
 <Text style={s.section}>Security severity and disposition</Text>
 {row(['Severity','Detected','Open','Mitigated','Accepted','False positive'],[23,15,13,16,16,17],true)}
 {severities.map(sev=><View key={sev}>{row([sev.toUpperCase(),security.filter(f=>f.severity===sev).length,...statuses.map(v=>security.filter(f=>f.severity===sev&&f.status===v).length)],[23,15,13,16,16,17])}</View>)}
 <Text style={s.note}>Current imported records for this image tag. Mitigated is a recorded disposition, not independent verification. Accepted and false positive are separate. Security scope includes review-required records; confirmed Code Quality is excluded from risk. KPI totals above include all categories.</Text>
 <Text style={s.section}>Code Quality assessment</Text>
 {row(['Detected','Open','Mitigated','Accepted','False positive'],[20,20,20,20,20],true)}
 {row([quality.length,...statuses.map(v=>quality.filter(f=>f.status===v).length)],[20,20,20,20,20])}
 <Text style={s.note}>{security.filter(f=>!f.category||f.category==='Review required').length} records require classification review and remain in security scope.</Text>
 <View wrap={false} minPresenceAhead={35}><Text style={s.section}>Scanner coverage</Text>{row(['Scanner','Type','Scanned (WIB)','C / H / M / L / I'],[35,17,28,20],true)}</View>
 {scans.map((v,i)=><View key={i}>{row([v.scanner,v.scanType,fmt(v.scannedAt),severities.map(k=>v.findings?.[k as keyof typeof v.findings]??0).join(' / ')],[35,17,28,20])}</View>)}
 {scans.length===0&&<Text style={s.note}>No scanner records available.</Text>}
 {fs.length===0&&<Text style={s.note}>No findings recorded for this tag. This does not override the recorded gate decision or establish policy compliance.</Text>}
 {/* A single flowing action table; no fixed-size chunks or repeated headings. */}
 {!technical&&open.length>0&&<>
 <View wrap={false} minPresenceAhead={64}>
 {heading('Open findings & remediation',`${open.length} open records`)}
 {row(['Severity / ID','Finding / recommended action'],[25,75],true)}
 </View>
 {ordered.filter(f=>f.status==='open').map(f=><View key={f.id} wrap={false}>
 {row([`${f.severity.toUpperCase()}\n${f.category||"Review required"}\n${label(f)}`,`${shorten(f.title,150)}\n${shorten(f.remediation||'No remediation supplied by scanner.',230)}`],[25,75])}
 </View>)}
 <Text style={s.note}>Titles and guidance are abbreviated in this summary. See application finding detail or the technical report for the complete scanner content.</Text>
 </>}
 </Page>
 {/* Full register is technical-only; summary remains an actionable overview. */}
 {technical&&fs.length>0&&chunks(ordered,18).map((group,i)=><Page key={`register-${i}`} size="A4" style={s.page}>{frame(data)}{heading('Findings register',`${fs.length} records | ${open.length} open | ${i+1} of ${Math.ceil(fs.length/18)}`)}{row(['# / ID','Finding','Severity / category','Status'],[22,37,23,18],true)}{group.map((f,j)=><View key={`${f.id}-${j}`}>{row([`${i*18+j+1}. ${label(f)}`,shorten(f.title,110),`${f.severity.toUpperCase()} / ${f.category||"Review required"}`,statusName(f.status)],[22,37,23,18])}</View>)}</Page>)}
 {technical&&fs.length>0&&<Page size="A4" style={s.page}>{frame(data)}{heading('Technical evidence','Complete scanner content | Reference numbers refer to the appendix')}
 {data.imageDigest&&field('Image digest',data.imageDigest)}
 {ordered.map((f,i)=><View key={`${f.id}-${i}`}><View style={s.evidenceHead} minPresenceAhead={30}><Text style={s.finding}>{i+1}. {wrapped(shorten(f.title,150))}</Text><Text style={{fontSize:9,color:severityColor[f.severity]||muted,fontWeight:'bold',marginBottom:4}}>{f.severity.toUpperCase()} | {statusName(f.status)} | {label(f)}</Text><Text style={s.muted}>{wrapped(`${f.scanner} / ${f.scanType} / ${f.category||"Review required"} | Found ${fmt(f.foundAt)}`)}</Text><Text style={s.muted}>{wrapped(`Disposition: ${f.statusBy||'Not recorded'} | ${fmt(f.statusAt)}`)}</Text></View>
 {pdfText(f.title).length>150&&field('Full finding title',f.title)}
 {field('Rule ID',f.ruleId)}
 {field('Location',f.filePath?`${f.filePath}${f.lineNumber?':'+f.lineNumber:''}`:'')}
 {field('Description',f.description)}{field('Remediation',f.remediation)}{field('Impact',f.impact)}{field('Steps to reproduce',f.stepsToReproduce)}{field('Severity justification',f.severityJustification)}
 {refs(f).length>0&&field('References',refs(f).map(r=>`[${refIndex.get(r)}]`).join(' '))}
 </View>)}
 </Page>}
 {technical&&uniqueRefs.length>0&&<Page size="A4" style={s.page}>{frame(data)}{heading('Reference index',`${uniqueRefs.length} unique reference URLs | Spaces may be inserted for wrapping`)}{uniqueRefs.map((r,i)=><Text key={i} style={s.reference}>{`[${i+1}] ${wrapped(r)}`}</Text>)}</Page>}
 </Document>;
}
