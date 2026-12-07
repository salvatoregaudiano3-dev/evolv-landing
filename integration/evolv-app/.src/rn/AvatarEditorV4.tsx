/**
 * AvatarEditorV4 — reference React Native editor driven ONLY by the engine's V4 editor model
 * (`editorExtension(engine).editor(config, view)`, see packages/avatar-engine/src/editor-port.ts).
 *
 * implemented-untested: no device/simulator available. Type-checked against the app's react-native / React types in
 * a scratch copy of evolv-app (integration README); never rendered.
 *
 * Suggested destination: `apps/mobile/src/components/avatar/AvatarEditorV4.tsx`. Replaces the option rows of
 * `features/entry/AvatarEditor.tsx`, which list planned options as choosable outlines (owner's iPhone test: "too
 * many options show PLANNED and change nothing").
 *
 * What it guarantees
 * - a slot tab exists only when the slot has working options (unless `showPlanned`): every tile changes the avatar
 *   (the engine proved it by diffing the raster plan);
 * - planned options are never choosable: with `showPlanned` (dev builds, SHOW_PLANNED_AVATAR_OPTIONS) they sit in a
 *   collapsed "Coming with new art" group per slot, disabled, each with the asset it needs; otherwise only counted;
 * - tiles are ≥ 44 pt (Apple HIG minimum touch target); tile = generated thumbnail when the engine has one, else a
 *   crop of the option's own layer plan (base + the option's layer, the plan's frame replaced by the slot's
 *   `region`), with a swatch dot for colours. Tiles render only for the open slot (FlatList-free grid: ≤ 20 tiles).
 * Memory: crop tiles draw the same layer files as the stage (same `source`s, the image cache shares them); the
 * stage tier is chosen for the tile size (`stageWidth`), so phones load the md tier.
 */
import { useMemo, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { ImageSourcePropType } from "react-native";

import { editorExtension } from "@evolv/avatar-engine";
import type { AvatarConfig, AvatarEnginePort, EditorOptionV4, EditorSlotV4, EditorView } from "@evolv/avatar-engine";

import { AvatarLayers } from "./AvatarLayers";

const MIN_TARGET = 44;

const TAB_LABEL: Record<string, string> = {
  preset: "Face",
  skin: "Skin",
  eyeColor: "Eyes",
  face: "Face shape",
  eyes: "Eye shape",
  brows: "Brows",
  nose: "Nose",
  lips: "Lips",
  hair: "Hair",
  hairColor: "Hair colour",
  beard: "Beard",
  build: "Build",
  top: "Top",
  bottom: "Bottom",
  shoes: "Shoes",
  accessories: "Extras",
};

export type AvatarEditorV4Props = {
  engine: AvatarEnginePort<ImageSourcePropType>;
  config: AvatarConfig;
  /** called with the sanitized next config (feed it to the customizer: `customizer.apply(next)`) */
  onChange: (next: AvatarConfig) => void;
  /** camera of the stage; slots not visible in it are still listed (evaluated in the bust) */
  view?: EditorView;
  /** list planned options (disabled) in a collapsed group — dev builds only */
  showPlanned?: boolean;
  /** available width in points (grid of 4 tiles) */
  width: number;
  pixelRatio?: number;
};

export function AvatarEditorV4({ engine, config, onChange, view = "bust", showPlanned = false, width, pixelRatio = 3 }: AvatarEditorV4Props) {
  const ed = editorExtension(engine);
  const model = useMemo(() => ed?.editor(config, view), [ed, config, view]);
  const slots = useMemo(() => (model ? model.sections.flatMap((s) => s.slots).filter((sl) => showPlanned || sl.working.length > 0) : []), [model, showPlanned]);
  const [slotId, setSlotId] = useState<string | null>(null);
  const slot = slots.find((s) => s.id === slotId) ?? slots[0];
  if (!ed || !model) return <Text style={styles.note}>This engine has no editor extension (adapter v04 with editor-port.ts is required).</Text>;
  if (!slot)
    return (
      <Text style={styles.note} accessibilityRole="text">
        No illustrated options to choose for this base yet: the avatar shows its master illustration. {model.counts.planned} options are coming with new art.
      </Text>
    );
  const tile = Math.max(MIN_TARGET, Math.floor((width - 3 * 8) / 4));
  const pick = (o: EditorOptionV4<ImageSourcePropType>) => {
    if (!o.selectable || (o.selected && slot.kind !== "multi")) return;
    onChange(ed.applyOption(config, slot.id, o.id));
  };
  return (
    <View style={styles.root}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
        {slots.map((s) => (
          <Pressable
            key={s.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: s.id === slot.id }}
            onPress={() => setSlotId(s.id)}
            style={[styles.tab, s.id === slot.id && styles.tabOn, !s.working.length && styles.tabPlanned]}
          >
            <Text style={[styles.tabText, s.id === slot.id && styles.tabTextOn]}>{TAB_LABEL[s.id] ?? s.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Text style={styles.title}>
        {slot.label}
        {slot.working.length ? `  ·  ${slot.working.length} illustrated` : ""}
      </Text>
      <View style={styles.grid}>
        {slot.working.map((o) => (
          <Pressable
            key={o.id}
            onPress={() => pick(o)}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: o.selected }}
            hitSlop={4}
            style={[styles.tile, { width: tile }, o.selected && styles.tileOn]}
          >
            <View style={[styles.thumb, { width: tile - 8, height: tile - 8 }]}>
              {o.thumbnail?.source !== undefined ? (
                <Image alt="" source={o.thumbnail.source} style={StyleSheet.absoluteFill} resizeMode="cover" />
              ) : (
                <CropTile engine={engine} config={ed.applyOption(config, slot.id, o.id)} slot={slot} size={tile - 8} pixelRatio={pixelRatio} />
              )}
              {o.swatch ? <View style={[styles.swatch, { backgroundColor: o.swatch }]} /> : null}
            </View>
            <Text numberOfLines={1} style={[styles.label, o.selected && styles.labelOn]}>
              {o.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {slot.fixed && !slot.working.length ? <Text style={styles.note}>Only illustrated look so far: {slot.fixed.label}</Text> : null}
      <PlannedGroup slot={slot} show={showPlanned} />
    </View>
  );
}

/** A tile drawn from the option's own layer plan, framed on the slot's region. */
function CropTile({ engine, config, slot, size, pixelRatio }: { engine: AvatarEnginePort<ImageSourcePropType>; config: AvatarConfig; slot: EditorSlotV4<ImageSourcePropType>; size: number; pixelRatio: number }) {
  const plan = useMemo(() => engine.resolveLayers(config, "bust", pixelRatio, { stageWidth: size }), [engine, config, pixelRatio, size]);
  if (plan.status !== "ok") return null;
  return <AvatarLayers plan={{ ...plan, frame: slot.region }} width={size} height={size} crossfadeMs={0} accessibilityLabel="" />;
}

function PlannedGroup({ slot, show }: { slot: EditorSlotV4<ImageSourcePropType>; show: boolean }) {
  const [open, setOpen] = useState(false);
  if (!slot.planned.length) return null;
  if (!show) return <Text style={styles.note}>{slot.planned.length} more coming with new art.</Text>;
  return (
    <View style={styles.planned}>
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.plannedHead}>
        <Text style={styles.plannedTitle}>
          Coming with new art ({slot.planned.length}) {open ? "−" : "+"}
        </Text>
      </Pressable>
      {open
        ? slot.planned.map((o) => (
            <View key={o.id} style={styles.plannedRow} accessibilityState={{ disabled: true }} accessibilityLabel={`${o.label}, not illustrated yet`}>
              <Text style={styles.plannedLabel}>{o.label}</Text>
              <Text style={styles.plannedNeed} numberOfLines={2}>
                {o.availability} · {o.requires.join(", ") || o.reason}
              </Text>
            </View>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  tabs: { gap: 8, paddingHorizontal: 2 },
  tab: { minHeight: MIN_TARGET, paddingHorizontal: 16, borderRadius: 22, justifyContent: "center", borderWidth: 1, borderColor: "rgba(243,238,229,0.1)" },
  tabOn: { backgroundColor: "#F3EEE5", borderColor: "#F3EEE5" },
  tabPlanned: { borderStyle: "dashed" },
  tabText: { color: "rgba(243,238,229,0.7)", fontWeight: "600", fontSize: 13 },
  tabTextOn: { color: "#0B0B0C" },
  title: { color: "#F3EEE5", fontWeight: "600", fontSize: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { minHeight: MIN_TARGET, padding: 4, borderRadius: 16, borderWidth: 1, borderColor: "rgba(243,238,229,0.08)", alignItems: "center", gap: 4 },
  tileOn: { borderColor: "rgba(243,238,229,0.7)", backgroundColor: "rgba(243,238,229,0.07)" },
  thumb: { borderRadius: 12, overflow: "hidden", backgroundColor: "#1B1B1E" },
  swatch: { position: "absolute", right: 4, bottom: 4, width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: "rgba(243,238,229,0.4)" },
  label: { color: "rgba(243,238,229,0.7)", fontSize: 11 },
  labelOn: { color: "#F3EEE5" },
  note: { color: "rgba(243,238,229,0.5)", fontSize: 12 },
  planned: { borderWidth: 1, borderColor: "rgba(243,238,229,0.07)", borderRadius: 16, padding: 8, gap: 6 },
  plannedHead: { minHeight: MIN_TARGET, justifyContent: "center" },
  plannedTitle: { color: "rgba(243,238,229,0.7)", fontWeight: "600", fontSize: 13 },
  plannedRow: { opacity: 0.6, gap: 2 },
  plannedLabel: { color: "rgba(243,238,229,0.7)", fontSize: 12 },
  plannedNeed: { color: "rgba(243,238,229,0.45)", fontSize: 10, fontFamily: "Courier" },
});
