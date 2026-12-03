import ts from 'typescript';
import {mkdtemp,readFile,writeFile,rm,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {renderToBuffer} from '@react-pdf/renderer';
const root=process.cwd();const tmp=await mkdtemp(join(root,'.v32-test-'));
const output=resolve(process.argv[2]||'/tmp/vulnera-v32-report-test');await mkdir(output,{recursive:true});
try{
 for(const name of ['project-scope','pdf-report','velocity']){
  const file=join(root,'src/lib',name+(name==='pdf-report'?'.tsx':'.ts'));
  const result=ts.transpileModule(await readFile(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}});
  await writeFile(join(tmp,name+'.mjs'),result.outputText.replace(/from ['"]\.\/project-scope['"]/g,"from './project-scope.mjs'"));
 }
 const {generateReportPDF,pdfText}=await import(pathToFileURL(join(tmp,'pdf-report.mjs')));
 const {findingVelocity}=await import(pathToFileURL(join(tmp,'velocity.mjs')));
 const base={appName:'example/service',appDescription:'Fixture only',imageTag:'test',scanDate:'2026-11-25T00:00:00Z',reportGeneratedAt:'2026-12-01T00:00:00Z',riskScore:0,gateStatus:'fail',scans:[{scanner:'Trivy',scanType:'Image Scan',scannedAt:'2026-11-25T00:00:00Z',findings:{critical:0,high:0,medium:0,low:0,info:0}}]};
 const finding=(i)=>({id:`finding-${i}`,title:`Fixture finding ${i} ${'long-title-'.repeat(24)}`,severity:i%3?'high':'medium',scanner:'Trivy',scanType:'Image Scan',description:'Detailed evidence. '.repeat(120),remediation:i%2?null:'Upgrade package. '.repeat(50),references:i%2?null:['https://example.invalid/'+('longpath/'.repeat(30)),null,'https://example.invalid/common'],filePath:'/src/'+('long-path/'.repeat(50)),status:i<11?'open':i<66?'mitigated':i<69?'accepted':'false_positive',statusAt:i<15?'2026-11-28T00:00:00Z':null,foundAt:'2026-11-25T00:00:00Z'});
 const findings=Array.from({length:72},(_,i)=>finding(i));
 const v=findingVelocity(findings,8,new Date('2026-12-01T00:00:00Z'));assert.equal(v.newCount,72);assert.equal(v.mitigatedCount,4);assert.equal(v.unknownMitigated,51);assert.equal(pdfText(null),'');
 for(const [name,mode,rows] of [['empty-technical','technical',[]],['summary-72','summary',findings],['technical-72','technical',findings]]){
  const buffer=await renderToBuffer(generateReportPDF({...base,mode,findings:rows}));assert.equal(buffer.subarray(0,4).toString(),'%PDF');assert.ok(buffer.length>1000);await writeFile(join(output,name+'.pdf'),buffer);console.log(`${name}: ${buffer.length} bytes`);
 }
 console.log('PASS | velocity and PDF rendering fixtures');
}finally{await rm(tmp,{recursive:true,force:true});}
