import { Ring } from "@/components/ui/Ring";
import { Mannequin } from "@/components/avatar/Mannequin";
import { DEFAULT_AVATAR } from "@/lib/avatar";
import { TabBar } from "./PhoneFrame";

/* All values below are SAMPLE DATA for interface previews. */

export function HomeScreen() {
  return (
    <div className="h-full px-4 pt-3 text-ivory">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[9px] text-mute">Thursday, 4 Dec</p>
          <p className="text-[17px] font-semibold tracking-[-0.03em]">Good morning</p>
        </div>
        <div className="size-8 overflow-hidden rounded-full bg-graphite">
          <Mannequin config={DEFAULT_AVATAR} view="bust" aura={0} className="h-full w-full" title="" />
        </div>
      </div>
      {/* hero score ring */}
      <div className="mt-3 flex items-center gap-3 rounded-2xl bg-graphite/70 p-3">
        <Ring value={0.75} size={62} stroke={6} color="#F3EEE5">
          <div className="text-center leading-none">
            <p className="text-[15px] font-semibold">12</p>
            <p className="text-[7px] text-mute">LEVEL</p>
          </div>
        </Ring>
        <div className="flex-1">
          <p className="text-[9px] text-mute">Evolution score</p>
          <p className="text-[18px] font-semibold tracking-[-0.03em]">
            78 <span className="text-[9px] font-medium text-ember">+6 this week</span>
          </p>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-ivory/10">
            <div className="h-full w-3/4 rounded-full bg-ivory" />
          </div>
          <p className="mt-1 text-[8px] text-mute">750 / 1,000 XP</p>
        </div>
      </div>
      {/* three rings */}
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        {[
          ["Strength", 0.78, "#F3EEE5"],
          ["Mind", 0.72, "#C8A27A"],
          ["Discipline", 0.8, "#B9B4AB"],
        ].map(([l, v, c]) => (
          <div key={l as string} className="flex flex-col items-center gap-1 rounded-2xl bg-graphite/70 py-2.5">
            <Ring value={v as number} size={40} stroke={4} color={c as string}>
              <span className="text-[9px] font-semibold">{Math.round((v as number) * 100)}</span>
            </Ring>
            <span className="text-[8px] text-ivory-dim">{l as string}</span>
          </div>
        ))}
      </div>
      {/* streak + next */}
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-graphite/70 p-2.5">
          <p className="text-[8px] text-mute">Streak</p>
          <p className="text-[14px] font-semibold">12 days</p>
          <div className="mt-1.5 flex gap-[3px]">
            {Array.from({ length: 7 }).map((_, i) => (
              <span key={i} className={`h-3 flex-1 rounded-[3px] ${i < 6 ? "bg-ivory/80" : "bg-ivory/15"}`} />
            ))}
          </div>
        </div>
        <div className="rounded-2xl bg-graphite/70 p-2.5">
          <p className="text-[8px] text-mute">Next</p>
          <p className="text-[11px] font-semibold leading-tight">Gym · Push day</p>
          <p className="mt-1 text-[8px] text-ember">+110 XP</p>
        </div>
      </div>
      <TabBar active={0} />
    </div>
  );
}

const RADAR = [
  ["Strength", 0.78],
  ["Health", 0.85],
  ["Mind", 0.72],
  ["Discipline", 0.8],
  ["Relations", 0.65],
  ["Finance", 0.6],
  ["Knowledge", 0.68],
] as const;

export function ProgressScreen() {
  const cx = 100,
    cy = 100,
    R = 72;
  const pt = (i: number, r: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / RADAR.length;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };
  const poly = RADAR.map(([, v], i) => pt(i, v * R).join(",")).join(" ");
  return (
    <div className="h-full px-4 pt-3 text-ivory">
      <p className="text-[17px] font-semibold tracking-[-0.03em]">Progress</p>
      <div className="mt-2 grid grid-cols-3 rounded-full bg-graphite/70 p-0.5 text-center text-[9px]">
        <span className="rounded-full bg-ivory py-1 font-semibold text-ink">Week</span>
        <span className="py-1 text-ivory-dim">Month</span>
        <span className="py-1 text-ivory-dim">Year</span>
      </div>
      <svg viewBox="0 0 200 200" className="mx-auto mt-1 w-[92%]" aria-hidden>
        {[0.25, 0.5, 0.75, 1].map((k) => (
          <polygon key={k} points={RADAR.map((_, i) => pt(i, k * R).join(",")).join(" ")} fill="none" stroke="rgba(243,238,229,.08)" />
        ))}
        {RADAR.map((_, i) => {
          const [x, y] = pt(i, R);
          return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(243,238,229,.06)" />;
        })}
        <polygon points={poly} fill="rgba(243,238,229,.16)" stroke="#F3EEE5" strokeWidth="1.4" className="radar-shape" style={{ transformOrigin: "100px 100px" }} />
        {RADAR.map(([l, v], i) => {
          const [x, y] = pt(i, R + 16);
          return (
            <text key={l} x={x} y={y} fill="#8A877F" fontSize="7.5" textAnchor="middle" dominantBaseline="middle">
              {l} {Math.round(v * 100)}
            </text>
          );
        })}
      </svg>
      <div className="flex items-center gap-2.5 rounded-2xl bg-graphite/70 p-3">
        <span className="grid size-7 place-items-center rounded-full bg-ivory/10 text-[12px]">↗</span>
        <div>
          <p className="text-[13px] font-semibold">+6%</p>
          <p className="text-[8px] text-mute">vs last week</p>
        </div>
      </div>
      <div className="mt-2 rounded-2xl bg-graphite/70 p-3">
        <p className="text-[8px] text-mute">XP per day</p>
        <div className="mt-2 flex h-12 items-end gap-1.5">
          {[40, 62, 35, 80, 70, 92, 58].map((h, i) => (
            <span key={i} className={`flex-1 rounded-[3px] ${i === 5 ? "bg-ivory" : "bg-ivory/25"}`} style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
      <TabBar active={3} />
    </div>
  );
}

export function NutritionScreen() {
  return (
    <div className="h-full px-4 pt-3 text-ivory">
      <p className="text-[17px] font-semibold tracking-[-0.03em]">Nutrition</p>
      <div className="mt-2 grid grid-cols-4 gap-1.5 text-center text-[8px]">
        {["Food", "Water", "Sleep", "Activity"].map((t, i) => (
          <span key={t} className={`rounded-xl py-1.5 ${i === 0 ? "bg-ivory font-semibold text-ink" : "bg-graphite/70 text-ivory-dim"}`}>{t}</span>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3 rounded-2xl bg-graphite/70 p-3">
        <Ring value={0.71} size={78} stroke={7}>
          <div className="text-center leading-none">
            <p className="text-[14px] font-semibold">1,940</p>
            <p className="text-[7px] text-mute">of 2,700 kcal</p>
          </div>
        </Ring>
        <div className="flex flex-1 flex-col gap-2">
          {[
            ["Protein", 0.82, "142 g"],
            ["Carbs", 0.64, "210 g"],
            ["Fat", 0.55, "58 g"],
          ].map(([l, v, g]) => (
            <div key={l as string}>
              <div className="flex justify-between text-[8px]">
                <span className="text-ivory-dim">{l as string}</span>
                <span>{g as string}</span>
              </div>
              <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-ivory/10">
                <div className="h-full rounded-full bg-ivory" style={{ width: `${(v as number) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-3 text-[9px] font-semibold text-ivory-dim">Today&apos;s meals</p>
      <div className="mt-1.5 flex flex-col gap-1.5">
        {[
          ["Breakfast", "Oats, berries, yogurt", "420"],
          ["Lunch", "Chicken, rice, greens", "650"],
          ["Dinner", "Salmon, potatoes", "620"],
        ].map(([m, d, k]) => (
          <div key={m} className="flex items-center gap-2.5 rounded-2xl bg-graphite/70 p-2.5">
            <span className="size-7 rounded-xl bg-gradient-to-br from-ember/60 to-ember/10" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold">{m}</p>
              <p className="truncate text-[8px] text-mute">{d}</p>
            </div>
            <span className="text-[9px] text-ivory-dim">{k} kcal</span>
          </div>
        ))}
      </div>
      <TabBar active={1} />
    </div>
  );
}

export function CoachScreen({ lines }: { lines: { from: "you" | "future"; text: string }[] }) {
  return (
    <div className="flex h-full flex-col px-4 pt-3 text-ivory">
      <div className="flex items-center gap-2">
        <div className="size-8 overflow-hidden rounded-full bg-graphite ring-1 ring-ember/50">
          <Mannequin config={{ ...DEFAULT_AVATAR, build: "strong" }} view="bust" aura={0} className="h-full w-full" title="" />
        </div>
        <div>
          <p className="text-[12px] font-semibold">Future you</p>
          <p className="text-[8px] text-ember">Level 42 · one year ahead</p>
        </div>
      </div>
      <div className="mt-4 flex flex-1 flex-col gap-2">
        {lines.map((l, i) => (
          <div
            key={i}
            className={`coach-bubble max-w-[85%] rounded-2xl px-3 py-2 text-[10px] leading-snug ${l.from === "future" ? "self-start rounded-tl-md bg-graphite" : "self-end rounded-tr-md bg-ivory text-ink"}`}
          >
            {l.text}
          </div>
        ))}
        <div className="coach-typing flex gap-1 self-start rounded-2xl bg-graphite px-3 py-2.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-1.5 rounded-full bg-ivory/60" style={{ animation: `pulse-soft 1s ${i * 0.2}s infinite` }} />
          ))}
        </div>
      </div>
      <div className="mb-7 mt-2 flex items-center gap-2 rounded-full bg-graphite/80 px-3 py-2 text-[9px] text-mute">
        Message your future self…
      </div>
    </div>
  );
}
