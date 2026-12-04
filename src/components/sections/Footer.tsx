import { Lockup } from "@/components/brand/Logo";

/** 15b — Footer. */
export function Footer() {
  return (
    <footer className="relative overflow-hidden border-t border-ivory/5 pb-[max(32px,env(safe-area-inset-bottom))] pt-16">
      <div className="container-x flex flex-col gap-10 md:flex-row md:items-end md:justify-between">
        <div>
          <Lockup className="text-3xl" />
          <p className="mt-3 text-ivory-dim">Create yourself. Become more.</p>
        </div>
        <div className="flex flex-col gap-2 text-[13px] text-mute md:text-right">
          <p>EVOLV is in development. Features shown are previews and may change.</p>
          <p>Privacy policy and terms will be published before launch.</p>
          <p>© 2026 EVOLV</p>
        </div>
      </div>
      <div aria-hidden className="pointer-events-none mt-12 select-none text-center text-[28vw] font-semibold leading-[0.75] tracking-[-0.07em] text-ivory/[0.03]">
        evolv.
      </div>
    </footer>
  );
}
