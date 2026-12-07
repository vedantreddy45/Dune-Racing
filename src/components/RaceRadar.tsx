import type { RadarContact } from '../game/racecraft';

export function RaceRadar({ contacts }: { contacts: RadarContact[] }) {
  if (!contacts.length) return null;
  const left = contacts.some(({ lateral, ahead }) => lateral < -1.9 && lateral > -6 && Math.abs(ahead) < 5.5);
  const right = contacts.some(({ lateral, ahead }) => lateral > 1.9 && lateral < 6 && Math.abs(ahead) < 5.5);
  const notice = left && right ? 'Both sides' : left ? 'Car left' : right ? 'Car right' : null;
  return (
    <div className="flex flex-col items-center gap-1" role="img"
      aria-label={notice ? `Proximity radar · ${notice}` : `Proximity radar · ${contacts.length} nearby rivals`}>
      {notice && <span className="rounded border border-amber-300/80 bg-amber-950/95 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-100 whitespace-nowrap">{notice}</span>}
      <div className="relative size-[62px] rounded-full border border-cyan-200/50 bg-slate-950/95 shadow-xl">
        <div className="absolute inset-[8px] rounded-full border border-slate-500/50" />
        <div className="absolute inset-y-2 left-1/2 border-l border-slate-700/90" />
        <div className="absolute inset-x-2 top-1/2 border-t border-slate-700/90" />
        <div className="absolute left-1/2 top-1/2 h-2.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-cyan-200" />
        {contacts.map(({ id, lateral, ahead, human }) => (
          <span key={id} className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-sm w-[4px] h-[7px] ${human ? 'bg-orange-300' : 'bg-white/85'}`}
            style={{ left: `${50 + lateral / 12 * 38}%`, top: `${50 - ahead / 24 * 40}%` }} />
        ))}
      </div>
    </div>
  );
}
