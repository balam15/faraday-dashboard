import Link from 'next/link';
/** Preserve the complete title for detail, accessibility and native hover tooltip. */
export function FindingTitle({title,href}:{title:string;href:string}){
 const chars=Array.from(title||'Untitled finding');
 const shortened=chars.length>96?chars.slice(0,95).join('')+'…':chars.join('');
 return <Link className="v32-finding-title text-[13px] font-semibold text-[#203451] hover:text-primary" href={href} title={title} aria-label={title}>{shortened}</Link>;
}
