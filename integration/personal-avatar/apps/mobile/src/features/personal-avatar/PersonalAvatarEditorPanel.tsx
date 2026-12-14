/**
 * What the avatar screen shows under the stage while a personal avatar is active: the catalog controls are disabled
 * (compat.ts), replaced by Rigenera / Elimina. Deleting brings back the catalog avatar, untouched.
 */
import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";

import { Button, Notice, Text } from "@/components";
import { PERSONAL_EDITOR_NOTE } from "@/avatar/personal/compat";
import { personalAvatarRuntime } from "@/avatar/personal/runtime";
import type { PersonalAvatar } from "@/avatar/personal/types";
import { spacing } from "@/theme";

export function PersonalAvatarEditorPanel({ avatar }: { avatar: PersonalAvatar }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <View style={{ gap: spacing[4], paddingTop: spacing[2] }} testID="personal-avatar-panel">
      <Notice icon="user" title="Avatar personale" body={PERSONAL_EDITOR_NOTE} testID="personal-avatar-note" />
      <Text variant="caption" color="muteHi">
        {avatar.source === "demo" ? "Avatar dimostrativo" : `Creato il ${new Date(avatar.createdAt).toLocaleDateString("it-IT")}`} · corporatura {avatar.build === "neutral" ? "neutra" : "indicata da te"}
      </Text>
      <Button label="Rigenera" variant="secondary" onPress={() => router.push("/personal-avatar" as never)} block testID="personal-avatar-regenerate" />
      {confirm ? (
        <View style={{ gap: spacing[2] }}>
          <Text variant="small">Eliminare l'avatar personale? Le immagini vengono cancellate da questo dispositivo.</Text>
          <Button
            label="Elimina"
            variant="danger"
            loading={busy}
            onPress={async () => {
              setBusy(true);
              await personalAvatarRuntime().store.delete();
              setBusy(false);
              setConfirm(false);
            }}
            block
            testID="personal-avatar-delete-confirm"
          />
          <Button label="Annulla" variant="ghost" onPress={() => setConfirm(false)} block />
        </View>
      ) : (
        <Button label="Elimina avatar personale" variant="ghost" onPress={() => setConfirm(true)} block testID="personal-avatar-delete" />
      )}
    </View>
  );
}
