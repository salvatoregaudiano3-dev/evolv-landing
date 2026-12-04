import type { CategoryId } from "@/lib/avatar";

/** Minimal line icons (1.5px stroke) for the customisation categories. */
export function CategoryIcon({ id, className }: { id: CategoryId; className?: string }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const paths: Record<CategoryId, React.ReactNode> = {
    hair: <path {...p} d="M5 20c-1-4-1-9 2-12s8-4 11-1c3 3 2 9 1 13M8 11c2 1 6 1 8-1" />,
    face: (
      <>
        <path {...p} d="M12 3c4 0 6 3 6 7 0 5-3 10-6 10s-6-5-6-10c0-4 2-7 6-7z" />
        <path {...p} d="M10 15c1 .7 3 .7 4 0" />
      </>
    ),
    eyes: (
      <>
        <path {...p} d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z" />
        <circle {...p} cx="12" cy="12" r="3" />
      </>
    ),
    beard: <path {...p} d="M6 6v5c0 5 3 9 6 9s6-4 6-9V6M9 14c2 1 4 1 6 0" />,
    skin: <path {...p} d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z" />,
    body: <path {...p} d="M8 4l-4 3 2 4 2-1v10h8V10l2 1 2-4-4-3c-1 2-5 2-8 0z" />,
    clothing: <path {...p} d="M9 3 4 6l2 4 2-1v11h8V9l2 1 2-4-5-3c-1 2-5 2-6 0z" />,
    accessories: (
      <>
        <circle {...p} cx="12" cy="12" r="5" />
        <path {...p} d="M9 7.5 10 3h4l1 4.5M9 16.5l1 4.5h4l1-4.5M12 10v2l1 1" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      {paths[id]}
    </svg>
  );
}
