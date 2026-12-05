/** The two ciphers offered. A literal union so `algorithms.<id>` message keys stay checkable. */
export const PROTECT_ALGORITHMS = ["aes256", "aes128"] as const;

export type ProtectAlgorithm = (typeof PROTECT_ALGORITHMS)[number];

/**
 * What a reader can be allowed to do, one entry per row of the permission list.
 * `accessibility` is in the type because every file reports it, but it is never
 * restrictable: the PDF specification makes it unconditional for every AES
 * handler, and QPDF says so ("ignored for modern encryption formats") rather
 * than writing a file that claims otherwise.
 */
export const PERMISSION_KEYS = [
    "print",
    "printHighQuality",
    "copy",
    "edit",
    "annotate",
    "forms",
    "assemble",
    "accessibility",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export type Permissions = Readonly<Record<PermissionKey, boolean>>;

/** What the file card calls the cipher already on a file, including the weak ones it can read but never writes. */
export type EncryptionAlgorithm = ProtectAlgorithm | "rc4-128" | "rc4-40" | "unknown";

export type EncryptionInfo =
    | { readonly encrypted: false }
    | {
          readonly encrypted: true;
          readonly algorithm: EncryptionAlgorithm;
          readonly permissions: Permissions;
      };

export type ProtectFailureReason =
    /** The password is empty. */
    | "password_empty"
    /** AES-256 holds at most 127 bytes; AES-128 at most 32 characters. */
    | "password_too_long"
    /** AES-128 passwords are plain ASCII: any other character and no reader opens the file. */
    | "password_not_ascii"
    /** A lone half of a surrogate pair: not text a cipher can key. */
    | "password_malformed"
    /** Restricting what readers can do needs an owner password that is not the open password. */
    | "owner_same_as_user"
    /** The file is encrypted and this password does not open it. */
    | "invalid_password"
    /** The file is encrypted and no password was given. */
    | "password_required"
    | "not_a_pdf"
    | "unreadable"
    | "too_large"
    /** The encrypted file did not open with the password it was written under, so it was not handed over. */
    | "verification_failed"
    /** The engine itself failed, repeatedly. */
    | "engine_failed";

export type ProtectRequest = {
    /** The password that opens the file as it is now, when it is already encrypted. */
    readonly currentPassword: string | null;
    readonly password: string;
    readonly algorithm: ProtectAlgorithm;
    readonly restrict: boolean;
    /** Only read when `restrict` is on. */
    readonly permissions: Permissions;
    /** Only read when `restrict` is on. Null means "choose one for me". */
    readonly ownerPassword: string | null;
};

export type ProtectSuccess = {
    readonly ok: true;
    readonly bytes: Uint8Array;
    readonly algorithm: ProtectAlgorithm;
    /** The owner password that was written. Shown once when it was chosen for the reader, because nothing else can recover it. */
    readonly ownerPassword: string;
    /** Whether the permissions were restricted, and so whether the owner password matters. */
    readonly restricted: boolean;
};

export type ProtectResult =
    ProtectSuccess | { readonly ok: false; readonly reason: ProtectFailureReason };

export type InspectResult =
    | { readonly ok: true; readonly info: EncryptionInfo }
    | { readonly ok: false; readonly reason: ProtectFailureReason };
