/**
 * Personal AI Avatar onboarding (approved design: Clean Experience V1, black / anthracite / ivory). Six steps:
 *   0 Upload your photo   1 Photo quality check   2 Creating your avatar   3 Meet your avatar   4 Confirm/Regenerate
 *   5 Begin your evolution
 * "Più tardi" / "Continua senza avatar" leave at any step: the avatar can be created later from the profile.
 * Demo mode: the six bundled avatars stand in for the photo (no AI, no network). With the provider "disabled" the
 * upload step explains that creation from a photo is not active yet.
 */
import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button, Text } from "@/components";
import { PersonalAvatarIdle } from "@/components/avatar/personal/PersonalAvatarImage";
import { DEMO_AVATARS } from "@/avatar/personal/demoAssets";
import { ERROR_COPY, ISSUE_COPY, isAvatarError } from "@/avatar/personal/errors";
import { personalAvatarConfig } from "@/avatar/personal/flags";
import { evaluateMetrics } from "@/avatar/personal/photoCheck";
import { CONSENT_TEXT, CONSENT_TEXT_VERSION, type GenerationInput } from "@/avatar/personal/provider";
import { personalAvatarRuntime } from "@/avatar/personal/runtime";
import { pickAndPreparePhoto, type PickedPhoto } from "@/avatar/personal/storage.native";
import { useGeneration, usePersonalAvatar } from "@/avatar/personal/usePersonalAvatar";
import { alpha, colors, ivoryA, radius, spacing } from "@/theme";

type Step = 0 | 1 | 2 | 3 | 4;
type Picked = { kind: "demo"; id: string } | { kind: "photo"; photo: PickedPhoto };

const PHASE_COPY: Record<string, string> = {
  queued: "In coda",
  checking: "Analisi della foto",
  generating_bust: "Creazione del busto",
  generating_full: "Creazione della figura intera",
  finishing: "Eliminazione della foto originale",
};

export type PersonalAvatarFlowProps = {
  /** Leaves the flow (skip, or done). `created` tells whether an avatar exists now. */
  onExit: (created: boolean) => void;
};

export function PersonalAvatarFlow({ onExit }: PersonalAvatarFlowProps) {
  const rt = personalAvatarRuntime();
  const gen = useGeneration();
  const avatar = usePersonalAvatar();
  const [step, setStep] = useState<Step>(0);
  const [consent, setConsent] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [view, setView] = useState<"bust" | "full">("bust");
  const [message, setMessage] = useState<string | null>(null);
  const demo = personalAvatarConfig.provider === "demo";
  const disabled = personalAvatarConfig.provider === "disabled";

  useEffect(() => {
    if (step === 2 && gen.phase === "done") setStep(3);
    if (step === 2 && (gen.phase === "failed" || gen.phase === "cancelled")) {
      const e = gen.error;
      const issues = e?.issues?.map((i) => ISSUE_COPY[i]).join(" · ");
      setMessage(e ? `${ERROR_COPY[e.code]}${issues ? ` (${issues})` : ""}` : ERROR_COPY.provider);
      setStep(e?.code === "photo_rejected" ? 0 : 1);
    }
  }, [gen.phase, gen.error, step]);

  async function choose(source: "camera" | "library") {
    setMessage(null);
    try {
      const r = await pickAndPreparePhoto(source);
      if ("cancelled" in r) return;
      if ("denied" in r) return setMessage("Serve il permesso della fotocamera. Puoi anche scegliere una foto dalla libreria.");
      const q = evaluateMetrics({ w: r.w, h: r.h, bytes: r.bytes, mime: "image/jpeg" });
      if (!q.ok) return setMessage(q.issues.map((i) => ISSUE_COPY[i]).join(" · "));
      setPicked({ kind: "photo", photo: r });
      setStep(1);
    } catch (e) {
      setMessage(isAvatarError(e) ? ERROR_COPY[e.code] : ERROR_COPY.provider);
    }
  }

  function create() {
    if (!picked) return;
    setMessage(null);
    const consentRec = { given: true as const, at: new Date().toISOString(), textVersion: CONSENT_TEXT_VERSION };
    const input: GenerationInput =
      picked.kind === "demo"
        ? { photo: { uri: "demo://photo", w: 768, h: 1024 }, consent: consentRec, demoId: picked.id }
        : { photo: picked.photo, consent: consentRec };
    rt.generator.reset();
    setStep(2);
    rt.generator.start(input).catch(() => undefined); // the snapshot carries the outcome
  }

  async function regenerate() {
    setStep(0);
    setPicked(null);
  }

  const shownDemo = picked?.kind === "demo" ? DEMO_AVATARS.find((d) => d.id === picked.id) : undefined;

  return (
    <View style={styles.root} testID="personal-avatar-flow">
      <View style={styles.top}>
        <Text variant="eyebrow" style={{ letterSpacing: 4 }}>EVOLV</Text>
        <View style={styles.steps}>{[0, 1, 2, 3, 4].map((i) => <View key={i} style={[styles.dash, i <= step && styles.dashOn]} />)}</View>
        <Pressable accessibilityRole="button" onPress={() => onExit(!!avatar)} hitSlop={12} testID="pa-later">
          <Text variant="small" color="muteHi">Più tardi</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {step === 0 ? (
          <>
            <Text variant="title">Upload your photo</Text>
            <Text variant="body" color="ivoryDim">Un selfie frontale, luce uniforme, viso intero. Creeremo il tuo avatar a busto e a figura intera.</Text>
            {disabled ? <Text variant="small" color="muteHi" testID="pa-disabled">{ERROR_COPY.disabled}</Text> : null}
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent(!consent)} style={styles.consent} testID="pa-consent">
              <View style={[styles.box, consent && styles.boxOn]} />
              <Text variant="small" color="ivoryDim" style={{ flex: 1 }}>{CONSENT_TEXT}</Text>
            </Pressable>
            {demo ? (
              <View style={styles.samples}>
                {DEMO_AVATARS.map((d) => (
                  <Pressable key={d.id} accessibilityRole="button" accessibilityLabel={d.label} disabled={!consent} onPress={() => { setPicked({ kind: "demo", id: d.id }); setStep(1); }} style={[styles.sample, !consent && { opacity: 0.4 }]} testID={`pa-sample-${d.id}`}>
                    <Image source={d.photo} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  </Pressable>
                ))}
              </View>
            ) : null}
            {!demo && !disabled ? (
              <View style={{ gap: spacing[3] }}>
                <Button label="Scatta un selfie" icon="camera" disabled={!consent} onPress={() => choose("camera")} block testID="pa-camera" />
                <Button label="Scegli dalla libreria" variant="secondary" disabled={!consent} onPress={() => choose("library")} block testID="pa-library" />
              </View>
            ) : null}
            {message ? <Text variant="small" color="ember" testID="pa-message">{message}</Text> : null}
            <Button label="Continua senza avatar" variant="ghost" onPress={() => onExit(!!avatar)} block testID="pa-skip" />
          </>
        ) : null}

        {step === 1 && picked ? (
          <>
            <Text variant="title">Photo quality check</Text>
            <View style={styles.photo}>
              {picked.kind === "photo" ? <Image source={{ uri: picked.photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : shownDemo ? <Image source={shownDemo.photo} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
            </View>
            <Text variant="small" color="muteHi">
              {picked.kind === "photo" ? `${picked.photo.w}×${picked.photo.h} · metadati rimossi · il controllo del viso avviene alla creazione` : "Foto di esempio · metadati rimossi"}
            </Text>
            {message ? <Text variant="small" color="ember">{message}</Text> : null}
            <Button label="Crea il mio avatar" onPress={create} block testID="pa-create" />
            <Button label="Cambia foto" variant="ghost" onPress={() => setStep(0)} block />
          </>
        ) : null}

        {step === 2 ? (
          <View style={{ alignItems: "center", gap: spacing[5], paddingTop: spacing[10] }} testID="pa-creating">
            <Text variant="title" align="center">Creating your avatar</Text>
            <Text variant="body" color="ivoryDim" align="center">{PHASE_COPY[gen.phase] ?? "Preparazione"}</Text>
            <View style={styles.track}><View style={[styles.bar, { width: `${Math.round((gen.progress ?? 0.05) * 100)}%` }]} /></View>
            <Text variant="small" color="muteHi" align="center">Puoi lasciare questa schermata: ti avviseremo quando è pronto.</Text>
            <Button label="Annulla" variant="ghost" onPress={() => void rt.generator.cancel()} testID="pa-cancel" />
          </View>
        ) : null}

        {step === 3 && avatar ? (
          <>
            <Text variant="title">Meet your avatar</Text>
            <View style={styles.stage}>
              <PersonalAvatarIdle avatar={avatar} view={view} width={300} height={view === "bust" ? 375 : 460} />
            </View>
            <View style={styles.seg}>
              {(["bust", "full"] as const).map((v) => (
                <Pressable key={v} onPress={() => setView(v)} style={[styles.segBtn, view === v && styles.segOn]} accessibilityRole="button">
                  <Text variant="small" color={view === v ? "ivory" : "muteHi"}>{v === "bust" ? "Busto" : "Figura intera"}</Text>
                </Pressable>
              ))}
            </View>
            <Button label="Conferma" onPress={() => setStep(4)} block testID="pa-confirm" />
            <Button label="Rigenera" variant="secondary" onPress={regenerate} block testID="pa-regenerate" />
          </>
        ) : null}

        {step === 4 && avatar ? (
          <View style={{ alignItems: "center", gap: spacing[5] }}>
            <PersonalAvatarIdle avatar={avatar} view="bust" width={260} height={325} />
            <Text variant="title" align="center">Begin your evolution</Text>
            <Text variant="body" color="ivoryDim" align="center">Il tuo avatar è pronto. La foto originale è stata eliminata.</Text>
            <Button label="Inizia" onPress={() => onExit(true)} block testID="pa-begin" />
            <Button label="Elimina avatar" variant="danger" onPress={async () => { await rt.store.delete(); setStep(0); setPicked(null); }} block testID="pa-delete" />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing[5], paddingTop: spacing[4] },
  steps: { flexDirection: "row", gap: 6 },
  dash: { width: 18, height: 2, borderRadius: 1, backgroundColor: ivoryA[15] },
  dashOn: { backgroundColor: colors.ivory },
  body: { padding: spacing[5], gap: spacing[4] },
  consent: { flexDirection: "row", gap: spacing[3], padding: spacing[4], borderRadius: radius.card, backgroundColor: colors.coal, borderWidth: 1, borderColor: ivoryA[10] },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: ivoryA[40], marginTop: 2 },
  boxOn: { backgroundColor: colors.ivory, borderColor: colors.ivory },
  samples: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  sample: { width: "31.5%", aspectRatio: 3 / 4, borderRadius: radius.card, overflow: "hidden", backgroundColor: colors.coal },
  photo: { width: "100%", aspectRatio: 3 / 4, borderRadius: radius.card, overflow: "hidden", backgroundColor: colors.coal },
  stage: { alignItems: "center", borderRadius: radius.card, backgroundColor: alpha(colors.graphite, 0.5), overflow: "hidden", paddingTop: spacing[4] },
  seg: { flexDirection: "row", padding: 4, borderRadius: radius.card, backgroundColor: colors.coal },
  segBtn: { flex: 1, alignItems: "center", paddingVertical: spacing[3], borderRadius: radius.card },
  segOn: { backgroundColor: colors.graphite },
  track: { width: "80%", height: 2, backgroundColor: ivoryA[10], borderRadius: 1, overflow: "hidden" },
  bar: { height: 2, backgroundColor: colors.ivory },
});
