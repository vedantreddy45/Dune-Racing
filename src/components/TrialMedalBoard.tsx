import { useEffect, useMemo, useRef } from 'react';
import { ArrowLeft, Medal } from 'lucide-react';
import { formatRaceTime } from '../game/leaderboard';
import { loadTimeTrial, trialMedal, trialTargets } from '../game/timeTrial';
import { TRACK_LIST } from '../game/tracks';
import { DISTANCE_OPTIONS } from '../game/types';
import type { TrackDistanceKm, TrackId } from '../game/types';
import { MEDAL_TEXT } from './TrialTargets';

export function TrialMedalBoard({ onSelect, onClose }: {
  onSelect: (track: TrackId, distance: TrackDistanceKm) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const rows = useMemo(() => TRACK_LIST.map((track) => ({
    track,
    events: DISTANCE_OPTIONS.map(({ km }) => {
      const best = loadTimeTrial(track.id, km)?.time ?? null;
      const medal = trialMedal(best, trialTargets(track.id, km));
      return { km, best, medal };
    }),
  })), []);
  const events = rows.flatMap((row) => row.events);
  const earned = events.filter((event) => event.medal !== null).length;
  const golds = events.filter((event) => event.medal === 'gold').length;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="trial-medals-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="hud-panel fixed inset-0 m-auto max-h-[90vh] w-[min(94vw,37rem)] overflow-y-auto rounded-xl p-4 text-slate-50 backdrop:bg-black/70 sm:p-5">
      <header className="mb-4 flex justify-between gap-3 items-start">
        <div>
          <h2 id="trial-medals-title" className="font-display text-xl font-bold">Time Trial medals</h2>
          <p className="text-xs text-slate-300 mt-1">{earned}/{events.length} medals · {golds} gold</p>
        </div>
        <button type="button" autoFocus onClick={onClose}
          className="flex items-center gap-1 rounded border border-white/20 px-2 py-1 text-xs hover:bg-white/10 cursor-pointer">
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Back
        </button>
      </header>
      <table className="w-full text-xs text-left">
        <thead>
          <tr className="text-slate-400">
            <th scope="col" className="py-1 pr-2">Route</th>
            {DISTANCE_OPTIONS.map(({ km, label }) => <th scope="col" className="py-1 text-center" key={km}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ track, events: raceEvents }) => (
            <tr className="border-t border-white/10" key={track.id}>
              <th scope="row" className="pr-2 font-semibold">{track.name}</th>
              {raceEvents.map(({ km, best, medal }) => (
                <td key={km} className="py-1.5 px-0.5">
                  <button type="button" onClick={() => onSelect(track.id, km)}
                    aria-label={`${track.name}, ${km} km, ${medal ? medal + ' medal' : best == null ? 'no time' : 'no medal'}`}
                    className={`flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded p-1 font-mono-num hover:bg-white/10 focus-visible:outline focus-visible:outline-cyan-200 cursor-pointer ${medal ? MEDAL_TEXT[medal] : 'text-slate-400'}`}>
                    {medal && <Medal className="w-3.5 h-3.5" aria-hidden="true" />}
                    {best == null ? '—' : formatRaceTime(best)}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </dialog>
  );
}
