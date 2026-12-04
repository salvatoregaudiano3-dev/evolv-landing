/** iPhone-style frame built in CSS (no Apple artwork). Screen content is real, responsive markup. */
export function PhoneFrame({ children, className = "", label }: { children: React.ReactNode; className?: string; label?: string }) {
  return (
    <div className={`relative aspect-[9/19.3] w-[260px] rounded-[46px] bg-gradient-to-b from-[#3a3a3e] via-[#1c1c1f] to-[#2b2b2f] p-[7px] shadow-[0_40px_80px_-20px_rgba(0,0,0,.8),0_0_0_1px_rgba(255,255,255,.06)] ${className}`} role="img" aria-label={label}>
      <div className="relative h-full w-full overflow-hidden rounded-[40px] bg-[#0d0d0f]">
        <div className="absolute left-1/2 top-2.5 z-20 h-[22px] w-[78px] -translate-x-1/2 rounded-full bg-black" />
        <div className="relative z-10 flex items-center justify-between px-6 pt-3.5 text-[10px] font-semibold text-ivory">
          <span>9:41</span>
          <span className="flex items-center gap-1" aria-hidden>
            <svg viewBox="0 0 18 12" className="h-2 w-3"><path fill="currentColor" d="M1 9h2v3H1zM5 7h2v5H5zM9 4h2v8H9zM13 1h2v11h-2z" /></svg>
            <span className="inline-block h-2 w-4 rounded-[3px] border border-ivory/70 p-[1px]"><span className="block h-full w-3/4 rounded-[1px] bg-ivory" /></span>
          </span>
        </div>
        <div className="relative h-[calc(100%-28px)]">{children}</div>
        <div className="absolute bottom-1.5 left-1/2 z-20 h-1 w-24 -translate-x-1/2 rounded-full bg-ivory/60" />
      </div>
    </div>
  );
}

export function TabBar({ active = 0 }: { active?: number }) {
  const items = ["Home", "Journal", "", "Progress", "Profile"];
  return (
    <div className="absolute inset-x-0 bottom-0 flex items-end justify-around border-t border-ivory/5 bg-[#0d0d0f]/95 px-3 pb-5 pt-2 text-[8px] text-mute">
      {items.map((t, i) =>
        t === "" ? (
          <span key={i} className="-mt-3 grid size-8 place-items-center rounded-full bg-ivory text-base font-semibold leading-none text-ink">+</span>
        ) : (
          <span key={t} className={`flex flex-col items-center gap-1 ${i === active ? "text-ivory" : ""}`}>
            <span className={`size-3.5 rounded-[4px] border ${i === active ? "border-ivory bg-ivory/20" : "border-mute"}`} />
            {t}
          </span>
        ),
      )}
    </div>
  );
}
