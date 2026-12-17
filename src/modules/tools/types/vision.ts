/**
 * Why the vision worker gave no answer. Each asks something different of whoever
 * reads it: wait until tomorrow, try again, send another picture, or nothing at all.
 */
export type VisionFailureReason =
    | "not_configured"
    | "unauthorized"
    | "invalid_request"
    | "too_large"
    | "allowance_spent"
    | "model_retired"
    | "upstream_unavailable"
    | "unreadable_response";

export type VisionAnswer =
    | {
          readonly ok: true;
          /** The JSON the model wrote, unparsed: what is in it is the asking tool's business. */
          readonly content: string;
      }
    | { readonly ok: false; readonly reason: VisionFailureReason };
