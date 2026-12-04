import { Intro } from "@/components/sections/Intro";
import { Nav } from "@/components/sections/Nav";
import { Hero } from "@/components/sections/Hero";
import { Customizer } from "@/components/avatar/Customizer";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { Film } from "@/components/sections/Film";
import { XPSystem } from "@/components/sections/XPSystem";
import { Timeline } from "@/components/sections/Timeline";
import { AppScreens } from "@/components/sections/AppScreens";
import { Pillars } from "@/components/sections/Pillars";
import { Coach } from "@/components/sections/Coach";
import { Health } from "@/components/sections/Health";
import { Widgets } from "@/components/sections/Widgets";
import { World } from "@/components/sections/World";
import { Philosophy } from "@/components/sections/Philosophy";
import { Waitlist } from "@/components/sections/Waitlist";
import { Faq } from "@/components/sections/Faq";
import { Footer } from "@/components/sections/Footer";

export default function Home() {
  return (
    <>
      <Intro />
      <Nav />
      <main>
        <Hero />
        <section id="avatar" className="relative py-28 md:py-40" aria-label="Create your avatar">
          <div className="container-x">
            <SectionHeader
              index="01"
              eyebrow="Create your avatar"
              title={["Start with", "who you are."]}
              body="Male or female base, build, skin, face shape, eyes, brows, nose, lips, hair, beard, clothing and accessories — every choice reshapes one layered character. It breathes and blinks. Saved on your device; export it as JSON."
              status="2.5D engine prototype"
            />
            <div className="mt-12 md:mt-16">
              <Customizer />
            </div>
          </div>
        </section>
        <Film />
        <XPSystem />
        <Timeline />
        <AppScreens />
        <Pillars />
        <Coach />
        <Health />
        <Widgets />
        <World />
        <Philosophy />
        <Waitlist />
        <Faq />
      </main>
      <Footer />
    </>
  );
}
