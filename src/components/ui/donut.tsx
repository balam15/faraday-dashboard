function pct(n: number, d: number) {
  return d ? Math.round((n / d) * 1000) / 10 : 0;
}

/**
 * Findings-status donut (conic-gradient) with centre total + legend,
 * matching the Vulnera v3 mockup.
 */
export function FindingsDonut({
  open,
  mitigated,
  other = 0,
}: {
  open: number;
  mitigated: number;
  other?: number;
}) {
  const total = open + mitigated + other;
  const oPct = pct(open, total);
  const mPct = pct(open + mitigated, total);
  const bg = `conic-gradient(#d83f50 0 ${oPct}%, #20a184 ${oPct}% ${mPct}%, #aab5c6 ${mPct}% 100%)`;

  return (
    <div className="flex items-center justify-around gap-4 flex-wrap min-h-[170px]">
      <div className="h-[150px] w-[150px] rounded-full grid place-items-center flex-none" style={{ background: bg }}>
        <div className="h-[112px] w-[112px] rounded-full bg-white grid place-content-center text-center">
          <b className="text-3xl leading-none text-slate-800">{total}</b>
          <span className="text-[11px] text-slate-400 mt-1">Total findings</span>
        </div>
      </div>
      <div className="grid gap-2.5 text-xs min-w-[120px]">
        <Row color="#d83f50" label="Open" value={open} />
        <Row color="#20a184" label="Mitigated" value={mitigated} />
        <Row color="#aab5c6" label="Other" value={other} />
        <span className="text-[11px] text-slate-400">{pct(mitigated, total)}% resolved</span>
      </div>
    </div>
  );
}

function Row({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <i className="h-2 w-2 rounded-full inline-block flex-none" style={{ background: color }} />
      <span className="text-slate-600">{label}</span>
      <b className="ml-auto text-slate-800 tabular-nums">{value}</b>
    </div>
  );
}
