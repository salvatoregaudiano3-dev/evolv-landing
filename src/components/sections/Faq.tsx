import { FAQ } from "@/lib/content";
import { SectionHeader } from "@/components/ui/SectionHeader";

/** 15a — FAQ with native <details> (accessible, zero JS). */
export function Faq() {
  return (
    <section id="faq" className="relative py-28 md:py-40" aria-label="Frequently asked questions">
      <div className="container-x grid gap-12 lg:grid-cols-[1fr_1.4fr]">
        <SectionHeader index="13" eyebrow="FAQ" title={["Questions,", "answered."]} />
        <div className="flex flex-col">
          {FAQ.map((f) => (
            <details key={f.q} className="group border-b border-ivory/10 py-5 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-[17px] font-semibold tracking-[-0.02em] md:text-lg">
                {f.q}
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-ivory/15 transition-transform duration-500 group-open:rotate-45" aria-hidden>
                  +
                </span>
              </summary>
              <p className="pr-10 pt-3 text-[15px] leading-relaxed text-ivory-dim">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
