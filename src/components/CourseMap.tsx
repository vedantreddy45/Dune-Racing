import { useEffect, useMemo, useRef } from 'react';
import { sampleTrackAt } from '../game/tracks';
import type { HudSnapshot } from '../game/types';

const WIDTH = 92;
const HEIGHT = 142;
const INSET = 10;

interface MapPoint { x: number; y: number }

export function CourseMap({ hud }: { hud: HudSnapshot }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const course = useMemo(() => {
    const segments = Math.ceil(hud.lengthMeters / 18);
    const samples = Array.from({ length: segments + 1 }, (_, i) =>
      sampleTrackAt(hud.trackId, hud.lengthMeters * i / segments, hud.lengthMeters));
    const minX = Math.min(...samples.map((sample) => sample.x));
    const maxX = Math.max(...samples.map((sample) => sample.x));
    function project(x: number, progress: number): MapPoint {
      const centeredX = x - (minX + maxX) * 0.5;
      const scaleX = (WIDTH - INSET * 2) / Math.max(120, maxX - minX);
      return { x: WIDTH * 0.5 + centeredX * scaleX, y: HEIGHT - INSET - progress * (HEIGHT - INSET * 2) };
    }
    return {
      points: samples.map((sample, index) => project(sample.x, index / segments)),
      atDistance(distance: number) {
        const sample = sampleTrackAt(hud.trackId, distance, hud.lengthMeters);
        return project(sample.x, Math.max(0, Math.min(1, distance / hud.lengthMeters)));
      },
    };
  }, [hud.trackId, hud.lengthMeters]);

  useEffect(() => {
    const target = canvas.current;
    const ctx = target?.getContext('2d');
    if (!target || !ctx) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    target.width = WIDTH * ratio;
    target.height = HEIGHT * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const path = (points: MapPoint[]) => {
      ctx.beginPath();
      points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
    };
    const dot = (point: MapPoint, radius: number, fill: string) => {
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    path(course.points);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#486674';
    ctx.stroke();
    const progress = hud.players[0]?.distanceMeters ?? 0;
    const pointIndex = Math.floor(progress / hud.lengthMeters * (course.points.length - 1));
    path([...course.points.slice(0, pointIndex + 1), course.atDistance(progress)]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#6ad8e7';
    ctx.stroke();
    const finish = course.points.at(-1)!;
    for (let row = 0; row < 2; row++) {
      for (let column = 0; column < 3; column++) {
        ctx.fillStyle = (row + column) % 2 === 0 ? '#e9f7fc' : '#17212e';
        ctx.fillRect(finish.x - 4.5 + column * 3, finish.y - 3 + row * 3, 3, 3);
      }
    }
    for (const standing of hud.standings) {
      if (!hud.players.some((player) => player.id === standing.id)) {
        dot(course.atDistance(standing.distanceMeters), 2.5, standing.isHuman ? '#f6c172' : '#b6c6cf');
      }
    }
    hud.players.forEach((player, index) => {
      const point = course.atDistance(player.distanceMeters);
      dot(point, 5, '#0b1823');
      dot(point, 3.5, index ? '#f6c172' : '#86f8ff');
    });
  }, [course, hud.lengthMeters, hud.players, hud.standings]);

  return (
    <div className="hud-panel rounded-lg p-1.5" aria-label="Course map">
      <canvas ref={canvas} className="block w-[66px] h-[102px] sm:w-[92px] sm:h-[142px]" role="img"
        aria-label="Course progress and racer positions" />
    </div>
  );
}
