import { SectionHeader } from "@/components/ui/SectionHeader";
import { Reveal } from "@/components/ui/Reveal";
import { Ring } from "@/components/ui/Ring";

/** 8 — The six areas tracked in EVOLV, as a bento grid with mini visualisations (sample data). */
export function Pillars() {
  return (
    <section id="pillars" className="relative py-28 md:py-40" aria-label="What you can track">
      <div className="container-x">
        <SectionHeader index="06" eyebrow="Your whole life" title={["Six areas.", "One character."]} body="Habits, food, training, reading, study and goals — each one feeds a different side of your avatar." />
        <Reveal childrenStagger className="mt-14 grid auto-rows-[minmax(220px,auto)] grid-cols-1 gap-3 sm:grid-cols-2 md:mt-20 md:gap-4 lg:grid-cols-6">
          {/* Habits */}
          <article className="card flex flex-col justify-between p-6 lg:col-span-3">
            <div>
              <p className="eyebrow">Habits</p>
              <h3 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">Build the good. Break the rest.</h3>
            </div>
            <div className="mt-6 flex flex-col gap-3">
              {[
                ["Social media", "2h45 → 1h45 / day", 0.65],
                ["Impulse spending", "5 → 2 / week", 0.4],
                ["Evening screen time", "−35%", 0.55],
              ].map(([l, d, v]) => (
                <div key={l as string}>
                  <div className="flex justify-between text-[13px]">
                    <span>{l as string}</span>
                    <span className="text-ivory-dim">{d as string}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ivory/10">
                    <div className="h-full rounded-full bg-ivory/80" style={{ width: `${(v as number) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </article>
          {/* Nutrition */}
          <article className="card flex flex-col justify-between p-6 lg:col-span-3">
            <div>
              <p className="eyebrow">Nutrition</p>
              <h3 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">Fuel, not guilt.</h3>
            </div>
            <div className="mt-6 flex items-center gap-6">
              <Ring value={0.71} size={96} stroke={8} label="71% of daily energy goal">
                <span className="text-sm font-semibold">71%</span>
              </Ring>
              <div className="grid flex-1 grid-cols-3 gap-2 text-center">
                {[
                  ["Protein", "32%"],
                  ["Carbs", "42%"],
                  ["Fat", "26%"],
                ].map(([l, v]) => (
                  <div key={l} className="rounded-xl bg-ivory/[0.04] p-2.5">
                    <p className="text-lg font-semibold">{v}</p>
                    <p className="text-[11px] text-mute">{l}</p>
                  </div>
                ))}
              </div>
            </div>
          </article>
          {/* Training */}
          <article className="card flex flex-col justify-between p-6 lg:col-span-2">
            <p className="eyebrow">Training</p>
            <h3 className="mt-2 text-xl font-semibold tracking-[-0.03em]">Every rep counts.</h3>
            <div className="mt-5 flex h-20 items-end gap-1.5">
              {[30, 45, 40, 60, 55, 70, 85, 65, 90].map((h, i) => (
                <span key={i} className="flex-1 rounded-t-[4px] bg-gradient-to-t from-ivory/10 to-ivory/70" style={{ height: `${h}%` }} />
              ))}
            </div>
            <p className="mt-3 text-[12px] text-mute">Weekly volume</p>
          </article>
          {/* Reading */}
          <article className="card flex flex-col justify-between p-6 lg:col-span-2">
            <p className="eyebrow">Reading</p>
            <h3 className="mt-2 text-xl font-semibold tracking-[-0.03em]">Pages become wisdom.</h3>
            <div className="mt-5 flex gap-2">
              {Array.from({ length: 12 }).map((_, i) => (
                <span key={i} className={`h-14 flex-1 rounded-[3px] ${i < 7 ? "bg-gradient-to-b from-ember/80 to-ember/30" : "bg-ivory/10"}`} />
              ))}
            </div>
            <p className="mt-3 text-[12px] text-mute">7 of 12 books this year</p>
          </article>
          {/* Study */}
          <article className="card flex flex-col justify-between p-6 lg:col-span-2">
            <p className="eyebrow">Study</p>
            <h3 className="mt-2 text-xl font-semibold tracking-[-0.03em]">Deep work, measured.</h3>
            <p className="mt-5 text-5xl font-semibold tabular-nums tracking-[-0.05em]">
              1:30<span className="text-lg text-mute">:00</span>
            </p>
            <p className="mt-3 text-[12px] text-mute">Focus session · +90 XP</p>
          </article>
          {/* Goals */}
          <article className="card relative flex flex-col justify-between overflow-hidden p-6 sm:col-span-2 lg:col-span-6 lg:flex-row lg:items-center lg:gap-10">
            <div className="lg:max-w-sm">
              <p className="eyebrow">Goals</p>
              <h3 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">Big goals, broken into daily quests.</h3>
            </div>
            <div className="mt-6 grid flex-1 gap-3 sm:grid-cols-3 lg:mt-0">
              {[
                ["Consistent training", "4 / 5 sessions", 0.8],
                ["Read 12 books", "7 / 12", 0.58],
                ["Save €2,000", "€1,200 / €2,000", 0.6],
              ].map(([l, d, v]) => (
                <div key={l as string} className="rounded-2xl bg-ivory/[0.04] p-4">
                  <p className="text-[14px] font-semibold">{l as string}</p>
                  <p className="text-[12px] text-mute">{d as string}</p>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ivory/10">
                    <div className="h-full rounded-full bg-ivory" style={{ width: `${(v as number) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </article>
        </Reveal>
        <p className="mt-5 text-[11px] uppercase tracking-[0.16em] text-mute">Sample data for illustration</p>
      </div>
    </section>
  );
}
