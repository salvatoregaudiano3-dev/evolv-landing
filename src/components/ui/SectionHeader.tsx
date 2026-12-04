import { SplitHeading } from "./SplitHeading";
import { Reveal } from "./Reveal";

export function SectionHeader({
  index,
  eyebrow,
  title,
  body,
  align = "left",
  status,
}: {
  index: string;
  eyebrow: string;
  title: string[];
  body?: string;
  align?: "left" | "center";
  status?: string;
}) {
  const center = align === "center";
  return (
    <header className={`flex flex-col gap-5 ${center ? "items-center text-center" : ""}`}>
      <Reveal className="flex items-center gap-3">
        <span className="eyebrow">
          {index} — {eyebrow}
        </span>
        {status && (
          <span className="rounded-full border border-ivory/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-ivory-dim">
            {status}
          </span>
        )}
      </Reveal>
      <SplitHeading lines={title} className="display text-[clamp(2.4rem,7vw,5.4rem)] text-balance" />
      {body && (
        <Reveal delay={0.1} className={`max-w-xl text-[17px] leading-relaxed text-ivory-dim ${center ? "mx-auto" : ""}`}>
          <p>{body}</p>
        </Reveal>
      )}
    </header>
  );
}
