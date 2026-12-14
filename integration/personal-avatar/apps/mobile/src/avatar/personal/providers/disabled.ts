import { AvatarError } from "../errors";
import type { AvatarProvider } from "../provider";

/** The provider while commercial AI generation is not authorized: every submit is refused with "disabled". */
export const disabledProvider: AvatarProvider = {
  id: "disabled",
  capabilities: { commercial: false, deletesPhoto: true, typicalMs: 0 },
  submit: async () => {
    throw new AvatarError("disabled");
  },
  poll: async (jobId) => ({ jobId, phase: "failed", error: { code: "provider", retryable: false } }),
  cancel: async () => undefined,
  purge: async () => undefined,
};
