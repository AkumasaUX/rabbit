// PDF de texto descritivo autorizado. Sem anexos, scripts ou entrada binária.
import { parseStockInput } from './authorized-import.js';
const hex = value => Array.from(value, c => {
  const n=c.codePointAt(0);
  return (n>=32 && n<=126 || n>=160 && n<=255 ? n : 63).toString(16).padStart(2,'0');
}).join('');
function wrap(text, max=66){
 const out=[];let rest=text;
 while(rest.length>max){let n=rest.lastIndexOf(' ',max);if(n<=0)n=max;out.push(rest.slice(0,n));rest=rest.slice(n).trimStart();}
 out.push(rest);return out;
}
export function authorizedPdf(record){
 const parsed=parseStockInput(record,'linhas');
 if(parsed.records.length!==1)throw Error('Registro inválido');
 const lines=parsed.records[0].split(' | ').flatMap(s=>[...wrap(s),'']);
 const pages=[];for(let i=0;i<lines.length;i+=36)pages.push(lines.slice(i,i+36));
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'];
 const kids=[];
 for(const [i,page] of pages.entries()){
  const p=objs.length+1,s=p+1;kids.push(`${p} 0 R`);
  const stream=`BT /F1 16 Tf 50 790 Td <${hex('RABBITAHEAD - Material digital')}> Tj /F1 11 Tf 0 -30 Td <${hex(`Página ${i+1} de ${pages.length}`)}> Tj 0 -25 Td 16 TL\n${page.map(line=>`<${hex(line)}> Tj T*`).join('\n')}\nET\n`;
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${s} 0 R >>`,`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
 }
 objs[1]=`<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`;
 let pdf='%PDF-1.4\n';const offsets=[0];
 for(let i=0;i<objs.length;i++){offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${objs[i]}\nendobj\n`;}
 const start=pdf.length;pdf+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
 return new TextEncoder().encode(pdf);
}
