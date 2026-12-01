"use client";
import { Suspense } from 'react';
import { useRouter,useSearchParams } from 'next/navigation';
import { useFindings } from '@/lib/api';
import { Header } from '@/components/layout/header';
import { FindingsRegister } from '@/components/findings-register';
import { findingsHref } from '@/lib/finding-navigation';
function FindingsContent(){const {findings,loading,error}=useFindings();const params=useSearchParams();const router=useRouter();const filters=Object.fromEntries(params.entries());return <FindingsRegister findings={findings} filters={filters} onFilters={f=>router.replace(findingsHref(f),{scroll:false})} loading={loading} error={error}/>;}
export default function FindingsPage(){return <div><Header title="Findings" subtitle="Search CVE, CWE, package, rule, scanner or application"/><div className="v3-wrap p-6"><Suspense fallback={<div className="v3-empty">Loading filters…</div>}><FindingsContent/></Suspense></div></div>;}
