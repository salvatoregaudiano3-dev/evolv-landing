/** Errors of personal avatar generation. `code` is what the UI maps to a message; nothing technical is shown. */
export type AvatarErrorCode =
  | "disabled" // generation is off in this build (commercial AI not authorized)
  | "consent_required"
  | "photo_rejected" // quality check failed: see `issues`
  | "rate_limited" // usage limits: see `retryAfterMs`
  | "busy" // a generation is already running
  | "network"
  | "timeout"
  | "provider" // the provider failed (retryable or not, see `retryable`)
  | "invalid_result"
  | "cancelled";

export type PhotoIssue =
  | "low_resolution"
  | "no_face"
  | "multiple_faces"
  | "face_too_small"
  | "blurry"
  | "too_dark"
  | "overexposed"
  | "face_cut"
  | "not_frontal"
  | "unsupported_format"
  | "too_large";

export class AvatarError extends Error {
  readonly code: AvatarErrorCode;
  readonly retryable: boolean;
  readonly issues?: PhotoIssue[];
  readonly retryAfterMs?: number;
  constructor(code: AvatarErrorCode, opts: { message?: string; retryable?: boolean; issues?: PhotoIssue[]; retryAfterMs?: number } = {}) {
    super(opts.message ?? code);
    this.name = "AvatarError";
    this.code = code;
    this.retryable = opts.retryable ?? (code === "network" || code === "timeout");
    if (opts.issues) this.issues = opts.issues;
    if (opts.retryAfterMs !== undefined) this.retryAfterMs = opts.retryAfterMs;
  }
}

export const isAvatarError = (e: unknown): e is AvatarError => e instanceof AvatarError;

/** Italian copy for each error (EVOLV tone: short, no blame, one action). */
export const ERROR_COPY: Record<AvatarErrorCode, string> = {
  disabled: "La creazione dell'avatar da foto non è ancora attiva. Puoi continuare senza avatar.",
  consent_required: "Serve il tuo consenso per usare la foto.",
  photo_rejected: "La foto non è adatta. Prova con un selfie frontale e ben illuminato.",
  rate_limited: "Hai raggiunto il limite di creazioni per ora. Riprova più tardi.",
  busy: "Stiamo già creando il tuo avatar.",
  network: "Connessione assente. Riproveremo appena possibile.",
  timeout: "La creazione sta richiedendo troppo tempo. Riprova.",
  provider: "Non è stato possibile creare l'avatar. Riprova.",
  invalid_result: "Il risultato non era valido. Riprova.",
  cancelled: "Creazione annullata.",
};

export const ISSUE_COPY: Record<PhotoIssue, string> = {
  low_resolution: "Risoluzione troppo bassa",
  no_face: "Nessun viso rilevato",
  multiple_faces: "Più di un viso nella foto",
  face_too_small: "Viso troppo piccolo: avvicinati",
  blurry: "Foto mossa o sfocata",
  too_dark: "Luce insufficiente sul viso",
  overexposed: "Viso sovraesposto",
  face_cut: "Viso tagliato dal bordo",
  not_frontal: "Guarda dritto verso la fotocamera",
  unsupported_format: "Formato non supportato",
  too_large: "File troppo grande",
};
