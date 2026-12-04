/** Honest labelling for anything that is not a working product yet. */
export function ConceptTag({ children = "Concept preview · sample data" }: { children?: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-ivory/10 bg-ivory/[0.03] px-3 py-1.5 text-[11px] font-medium tracking-wide text-ivory-dim">
      <span className="size-1.5 rounded-full bg-ember" style={{ animation: "pulse-soft 2.4s ease-in-out infinite" }} />
      {children}
    </span>
  );
}
