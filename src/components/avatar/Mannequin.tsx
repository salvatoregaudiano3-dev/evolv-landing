"use client";

import { forwardRef, useId } from "react";
import type { AvatarConfig } from "@/lib/avatar";

/**
 * Provisional, fully parametric avatar (SVG).
 * It is a stand‑in for the final rigged 3D model (see ASSET_REQUIREMENTS.md):
 * every option mirrors a slot the real model will expose, so the UI and
 * state shape can stay the same when the GLB replaces this component.
 */

const HEAD: Record<AvatarConfig["face"], string> = {
  oval: "M200 40 C233 40 248 66 247 102 C246 134 236 158 222 168 C214 173 207 176 200 176 C193 176 186 173 178 168 C164 158 154 134 153 102 C152 66 167 40 200 40Z",
  square:
    "M200 40 C236 40 249 66 248 104 C248 132 245 150 235 162 C225 172 212 177 200 177 C188 177 175 172 165 162 C155 150 152 132 152 104 C151 66 164 40 200 40Z",
  angular:
    "M200 40 C234 40 248 66 247 100 C246 126 241 144 231 157 C221 170 210 180 200 182 C190 180 179 170 169 157 C159 144 154 126 153 100 C152 66 166 40 200 40Z",
};

const BUILD_SCALE: Record<AvatarConfig["build"], { torso: number; legs: number }> = {
  lean: { torso: 0.9, legs: 0.94 },
  athletic: { torso: 1, legs: 1 },
  strong: { torso: 1.13, legs: 1.07 },
};

function curlyCircles() {
  const out: { cx: number; cy: number; r: number }[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI * (1.08 + (0.84 * i) / 12);
    out.push({ cx: 200 + Math.cos(a) * 52, cy: 92 + Math.sin(a) * 56, r: 12 + (i % 3) });
  }
  for (let i = 0; i <= 7; i++) {
    const a = Math.PI * (1.2 + (0.6 * i) / 7);
    out.push({ cx: 200 + Math.cos(a) * 34, cy: 86 + Math.sin(a) * 42, r: 11 });
  }
  return out;
}
const CURLS = curlyCircles();

function Hair({ style, color, hl }: { style: AvatarConfig["hair"]; color: string; hl: string }) {
  const fillHl = `url(#${hl})`;
  switch (style) {
    case "wavy":
      return (
        <g>
          <path
            fill={color}
            d="M148 108 C136 76 148 42 178 30 C198 22 222 22 240 34 C262 48 266 80 254 108 C250 92 246 80 238 74 C232 82 222 82 216 74 C206 80 194 80 186 72 C178 80 166 80 162 72 C156 82 151 94 148 108Z"
          />
          <path
            fill={color}
            d="M150 94 C142 98 142 110 148 116 C149 106 151 100 156 94Z M250 94 C258 98 258 110 252 116 C251 106 249 100 244 94Z"
          />
          <path fill={fillHl} d="M160 60 C176 34 220 28 240 46 C222 40 190 42 172 62Z" />
          <path d="M186 72 C180 80 180 86 184 90 M224 76 C230 82 230 86 227 90" stroke={color} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        </g>
      );
    case "slick":
      return (
        <g>
          <path fill={color} d="M150 102 C148 58 172 32 202 32 C234 32 254 56 250 102 C246 80 238 66 222 60 C206 56 186 56 172 62 C160 68 154 82 150 102Z" />
          <path fill={fillHl} d="M168 52 C184 38 216 36 236 50 C214 44 190 44 168 52Z" />
          <path d="M176 44 C196 40 220 42 238 54 M172 52 C192 48 214 48 232 60" stroke="rgba(255,255,255,.12)" strokeWidth="1.4" fill="none" />
        </g>
      );
    case "fade":
      return (
        <g>
          <path fill={color} d="M154 94 C156 56 178 38 200 38 C222 38 244 56 246 94 C242 76 232 66 216 62 C206 60 194 60 184 62 C168 66 158 76 154 94Z" />
          <path fill={color} opacity=".35" d="M152 96 C152 106 153 114 155 120 L158 118 C157 110 156 102 156 94Z M248 96 C248 106 247 114 245 120 L242 118 C243 110 244 102 244 94Z" />
          <path fill={fillHl} d="M172 50 C188 40 212 40 230 50 C212 46 190 46 172 50Z" />
        </g>
      );
    case "curly":
      return (
        <g fill={color}>
          <path d="M148 106 C144 62 170 32 200 32 C230 32 256 62 252 106 C246 90 236 76 200 74 C164 76 154 90 148 106Z" />
          {CURLS.map((c, i) => (
            <circle key={i} cx={c.cx} cy={c.cy} r={c.r} />
          ))}
          {CURLS.filter((_, i) => i % 2 === 0).map((c, i) => (
            <circle key={`h${i}`} cx={c.cx - 3} cy={c.cy - 4} r={c.r * 0.45} fill="rgba(255,255,255,.07)" />
          ))}
        </g>
      );
    case "bun":
      return (
        <g>
          <circle cx="200" cy="26" r="16" fill={color} />
          <path d="M186 36 C194 40 206 40 214 36" stroke="rgba(0,0,0,.35)" strokeWidth="3" fill="none" />
          <path fill={color} d="M150 102 C148 58 172 34 202 34 C234 34 254 58 250 102 C246 80 238 66 222 60 C206 56 186 56 172 62 C160 68 154 82 150 102Z" />
          <path d="M172 54 C188 44 212 44 230 54" stroke="rgba(255,255,255,.12)" strokeWidth="1.4" fill="none" />
        </g>
      );
  }
}

function Beard({ style, color }: { style: AvatarConfig["beard"]; color: string }) {
  if (style === "none") return null;
  const opacity = style === "stubble" ? 0.34 : style === "short" ? 0.72 : 0.94;
  const d =
    style === "full"
      ? "M153 112 C152 162 172 198 200 200 C228 198 248 162 247 112 C242 134 234 148 222 153 C214 149 206 147 200 148 C194 147 186 149 178 153 C166 148 158 134 153 112Z"
      : "M156 118 C158 152 176 178 200 180 C224 178 242 152 244 118 C240 136 232 147 222 151 C214 147 206 145 200 146 C194 145 186 147 178 151 C168 147 160 136 156 118Z";
  return (
    <g fill={color} opacity={opacity}>
      <path d={d} />
      <path d="M185 143 Q200 136 215 143 Q207 146 200 145 Q193 146 185 143Z" />
    </g>
  );
}

type Props = {
  config: AvatarConfig;
  className?: string;
  /** 0..1 warm aura intensity (used by the evolution timeline) */
  aura?: number;
  /** initial framing; the customizer tweens the viewBox between them */
  view?: "full" | "bust";
  title?: string;
};

export const VIEWBOX = { full: "-160 0 720 900", bust: "80 4 240 300" } as const;

export const Mannequin = forwardRef<SVGSVGElement, Props>(function Mannequin(
  { config, className, aura = 0.35, view = "full", title = "EVOLV avatar preview" },
  ref,
) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (s: string) => `${s}${raw}`;
  const b = BUILD_SCALE[config.build];
  const sleeveLong = config.outfit === "hoodie";
  const tank = config.outfit === "tank";
  const has = (a: AvatarConfig["accessories"][number]) => config.accessories.includes(a);
  const torsoT = `translate(200 220) scale(${b.torso} 1) translate(-200 -220)`;
  const legsT = `translate(200 480) scale(${b.legs} 1) translate(-200 -480)`;

  return (
    <svg ref={ref} viewBox={VIEWBOX[view]} className={className} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
      <defs>
        <radialGradient id={id("skin")} cx="0.38" cy="0.32" r="0.8">
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset=".55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".28" />
        </radialGradient>
        <linearGradient id={id("side")} x1="0" x2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0" />
          <stop offset=".6" stopColor="#000" stopOpacity=".05" />
          <stop offset="1" stopColor="#000" stopOpacity=".38" />
        </linearGradient>
        <linearGradient id={id("cloth")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".1" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".35" />
        </linearGradient>
        <linearGradient id={id("hl")} x1="0" x2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".16" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={id("aura")} cx=".5" cy=".42" r=".5">
          <stop offset="0" stopColor="#C8A27A" stopOpacity=".55" />
          <stop offset="1" stopColor="#C8A27A" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* aura + ground */}
      <ellipse cx="200" cy="420" rx="300" ry="380" fill={`url(#${id("aura")})`} opacity={aura} />
      <ellipse cx="200" cy="868" rx="110" ry="11" fill="#000" opacity=".5" />

      {/* bun sits behind head */}
      {/* legs */}
      <g transform={legsT}>
        <path
          fill="#17181A"
          d="M138 474 L262 474 C268 560 266 650 262 740 L258 842 L212 842 L206 580 C204 566 196 566 194 580 L188 842 L142 842 L138 740 C134 650 132 560 138 474Z"
        />
        <path fill={`url(#${id("cloth")})`} d="M138 474 L262 474 C268 560 266 650 262 740 L258 842 L212 842 L206 580 C204 566 196 566 194 580 L188 842 L142 842 L138 740 C134 650 132 560 138 474Z" />
        <path d="M165 600 C168 680 168 760 166 838 M235 600 C232 680 232 760 234 838" stroke="rgba(255,255,255,.05)" strokeWidth="2" fill="none" />
        {/* sneakers */}
        <path fill="#ECE7DE" d="M142 838 L190 838 C193 850 192 864 185 868 L128 868 C123 861 130 846 142 838Z" />
        <path fill="#ECE7DE" d="M210 838 L258 838 C270 846 277 861 272 868 L215 868 C208 864 207 850 210 838Z" />
        <path d="M128 864 L186 864 M214 864 L272 864" stroke="#B9B4AB" strokeWidth="3" />
      </g>

      {/* upper body (scaled by build) */}
      <g transform={torsoT}>
        {/* shoulders skin (visible with tank) */}
        <path
          fill={config.skin}
          d="M176 206 C160 210 136 214 124 226 C114 236 112 258 114 290 L140 300 L260 300 L286 290 C288 258 286 236 276 226 C264 214 240 210 224 206Z"
        />
        {/* arms */}
        {[false, true].map((mirror) => (
          <g key={String(mirror)} transform={mirror ? "translate(400 0) scale(-1 1)" : undefined}>
            <path
              fill={config.skin}
              d="M118 250 C106 268 102 300 101 330 C100 370 100 400 101 430 C102 470 104 505 107 540 L125 540 C127 505 128 470 129 430 C130 400 132 370 134 330 C136 300 136 270 132 250Z"
            />
            <path fill={config.skin} d="M104 536 C99 556 102 578 112 587 C121 591 129 582 129 566 C129 552 128 544 126 536Z" />
            <path fill={`url(#${id("side")})`} opacity=".7" d="M118 250 C106 268 102 300 101 330 C100 370 100 400 101 430 C102 470 104 505 107 540 L125 540 C127 505 128 470 129 430 C130 400 132 370 134 330 C136 300 136 270 132 250Z" />
            {!tank && (
              <path
                fill={config.outfitColor}
                d={
                  sleeveLong
                    ? "M124 224 C108 240 100 270 99 320 C98 380 98 440 100 522 L131 524 C131 450 133 380 137 320 C139 270 137 240 124 224Z"
                    : "M124 224 C110 236 102 262 100 300 L98 334 L138 338 L140 300 C140 262 136 240 124 224Z"
                }
              />
            )}
            {!tank && (
              <path
                fill={`url(#${id("cloth")})`}
                d={
                  sleeveLong
                    ? "M124 224 C108 240 100 270 99 320 C98 380 98 440 100 522 L131 524 C131 450 133 380 137 320 C139 270 137 240 124 224Z"
                    : "M124 224 C110 236 102 262 100 300 L98 334 L138 338 L140 300 C140 262 136 240 124 224Z"
                }
              />
            )}
            {sleeveLong && <rect x="99" y="508" width="33" height="16" rx="6" fill={config.outfitColor} />}
            {!mirror && has("watch") && (
              <g>
                <rect x={sleeveLong ? 100 : 101} y={sleeveLong ? 492 : 512} width="27" height="17" rx="5" fill="#1B1B1D" stroke="#B9B4AB" strokeWidth="1.2" />
                <circle cx={sleeveLong ? 113.5 : 114.5} cy={sleeveLong ? 500.5 : 520.5} r="4.6" fill="#0B0B0C" stroke="#C8A27A" strokeWidth=".8" />
              </g>
            )}
          </g>
        ))}

        {/* torso garment */}
        <path
          fill={config.outfitColor}
          d={
            tank
              ? "M178 206 C170 212 162 218 158 232 C150 256 138 270 133 292 L134 360 C134 410 136 440 138 482 L262 482 C264 440 266 410 266 360 L267 292 C262 270 250 256 242 232 C238 218 230 212 222 206 C216 218 208 224 200 224 C192 224 184 218 178 206Z"
              : "M176 206 C160 210 136 214 124 226 C114 236 112 258 114 290 L118 360 C122 410 132 440 138 482 L262 482 C268 440 278 410 282 360 L286 290 C288 258 286 236 276 226 C264 214 240 210 224 206 C216 214 208 217 200 217 C192 217 184 214 176 206Z"
          }
        />
        <path
          fill={`url(#${id("cloth")})`}
          d={
            tank
              ? "M178 206 C170 212 162 218 158 232 C150 256 138 270 133 292 L134 360 C134 410 136 440 138 482 L262 482 C264 440 266 410 266 360 L267 292 C262 270 250 256 242 232 C238 218 230 212 222 206 C216 218 208 224 200 224 C192 224 184 218 178 206Z"
              : "M176 206 C160 210 136 214 124 226 C114 236 112 258 114 290 L118 360 C122 410 132 440 138 482 L262 482 C268 440 278 410 282 360 L286 290 C288 258 286 236 276 226 C264 214 240 210 224 206 C216 214 208 217 200 217 C192 217 184 214 176 206Z"
          }
        />
        {/* chest definition */}
        <path d="M160 300 C178 312 194 312 200 306 C206 312 222 312 240 300" stroke="rgba(0,0,0,.22)" strokeWidth="2" fill="none" />
        {!tank && <path d="M128 232 C150 270 152 300 150 340 M272 232 C250 270 248 300 250 340" stroke="rgba(255,255,255,.05)" strokeWidth="2" fill="none" />}
        {/* chest logo (brand) */}
        {!sleeveLong && (
          <path
            transform="translate(236 268) scale(.07)"
            fill={config.outfitColor === "#E9E3D8" ? "#222326" : "#F3EEE5"}
            opacity=".85"
            d="M0 219 L95 84 L126 118 L206 0 L293 117 L312 92 L400 216 L318 145 L312 178 L289 156 L254 110 L243 119 L212 84 L170 135 L156 117 L120 160 L100 178 L89 146Z"
          />
        )}
        {sleeveLong && (
          <g>
            <path d="M152 404 L248 404 L256 458 L144 458Z" fill="rgba(0,0,0,.18)" stroke="rgba(255,255,255,.06)" />
            <path d="M190 222 L188 270 M210 222 L212 270" stroke="#B9B4AB" strokeWidth="2.2" strokeLinecap="round" />
          </g>
        )}
      </g>

      {/* neck */}
      <path fill={config.skin} d="M183 158 C183 180 182 196 177 212 C186 220 214 220 223 212 C218 196 217 180 217 158Z" />
      <path fill="#000" opacity=".22" d="M183 166 C192 182 208 182 217 166 L217 186 C208 192 192 192 183 186Z" />
      {sleeveLong && <path d="M156 214 C164 194 236 194 244 214 C232 226 168 226 156 214Z" fill={config.outfitColor} stroke="rgba(0,0,0,.25)" />}
      {!sleeveLong && !tank && (
        <path d="M176 206 C184 214 192 217 200 217 C208 217 216 214 224 206" stroke="rgba(255,255,255,.1)" strokeWidth="3" fill="none" />
      )}
      {has("chain") && <path d="M182 204 Q200 236 218 204" stroke="#D8C7A5" strokeWidth="1.8" fill="none" />}

      {/* head */}
      <ellipse cx="152" cy="112" rx="7" ry="13" fill={config.skin} />
      <ellipse cx="248" cy="112" rx="7" ry="13" fill={config.skin} />
      <path fill={config.skin} d={HEAD[config.face]} />
      <path fill={`url(#${id("skin")})`} d={HEAD[config.face]} />
      <path fill={`url(#${id("side")})`} d={HEAD[config.face]} />

      {/* features */}
      <g>
        <path d="M171 97 Q182 91 193 95" stroke={config.hairColor} strokeWidth="3.4" strokeLinecap="round" fill="none" />
        <path d="M207 95 Q218 91 229 97" stroke={config.hairColor} strokeWidth="3.4" strokeLinecap="round" fill="none" />
        {[182, 218].map((cx) => (
          <g key={cx}>
            <path d={`M${cx - 9} 108 Q${cx} 101 ${cx + 9} 108 Q${cx} 113 ${cx - 9} 108Z`} fill="#EAE4DA" opacity=".92" />
            <circle cx={cx} cy="107.6" r="3.6" fill={config.eyes} />
            <circle cx={cx} cy="107.6" r="1.6" fill="#0B0B0C" />
            <circle cx={cx + 1.2} cy="106.4" r=".8" fill="#fff" opacity=".9" />
            <path d={`M${cx - 9.5} 107.6 Q${cx} 100.5 ${cx + 9.5} 107.6`} stroke="rgba(30,18,12,.55)" strokeWidth="1.3" fill="none" />
          </g>
        ))}
        <path d="M201 108 C200 118 197 126 195 130 Q200 134 206 131" stroke="rgba(60,30,20,.35)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </g>
      <Beard style={config.beard} color={config.hairColor} />
      <path d="M189 149 Q200 152.5 211 149" stroke="rgba(70,35,25,.6)" strokeWidth="2" fill="none" strokeLinecap="round" />

      <Hair style={config.hair} color={config.hairColor} hl={id("hl")} />

      {has("glasses") && (
        <g fill="rgba(15,15,16,.28)" stroke="#121213" strokeWidth="2.4">
          <rect x="169" y="100" width="26" height="16" rx="6" />
          <rect x="205" y="100" width="26" height="16" rx="6" />
          <path d="M195 106 Q200 103 205 106 M169 104 L154 102 M231 104 L246 102" fill="none" />
        </g>
      )}
    </svg>
  );
});
