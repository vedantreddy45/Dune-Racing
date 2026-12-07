import { formatRaceTime } from '../game/leaderboard';
import { TRIAL_MEDALS, trialTargets } from '../game/timeTrial';
import type { TrialMedal } from '../game/timeTrial';
import type { TrackDistanceKm, TrackId } from '../game/types';

export const MEDAL_TEXT: Record<TrialMedal, string> = {
  gold: 'text-yellow-300', silver: 'text-slate-300', bronze: 'text-orange-300',
};

export function TrialTargets({ track, distance, best }: {
  track: TrackId;
  distance: TrackDistanceKm;
  best: number | null;
}) {
  const targets = trialTargets(track, distance);
  return (
    <dl className="grid grid-cols-3 gap-1.5" aria-label="Time Trial medal targets">
      {TRIAL_MEDALS.map((medal) => {
        const earned = best !== null && best <= targets[medal];
        return (
          <div key={medal} className={`rounded border px-2 py-1 ${earned ? 'border-current bg-white/7' : 'border-white/12 bg-black/20'} ${MEDAL_TEXT[medal]}`}>
            <dt className="text-[10px] uppercase tracking-wide font-bold">
              {medal}{earned && <span aria-label="earned"> ✓</span>}
            </dt>
            <dd className="font-mono-num text-xs">{formatRaceTime(targets[medal])}</dd>
          </div>
        );
      })}
    </dl>
  );
}
