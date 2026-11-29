// Shared input parsing for action handlers: a bad input returns a
// structured { ok: false, error } instead of throwing, so an agent
// (or a direct caller) gets a readable error it can retry from.
// SAK's createLangchainTools validates against the same schema before
// the handler runs; this is the second line of defence for direct
// handler calls.
import type { z } from "zod";

export function safeParse<T extends z.ZodTypeAny>(
  schema: T,
  input: Record<string, unknown>,
): { ok: true; data: z.infer<T> } | { ok: false; error: string } {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };
  const first = result.error.issues[0];
  const where = first?.path?.length ? ` (${first.path.join(".")})` : "";
  return {
    ok: false,
    error: `Invalid input${where}: ${first?.message ?? "validation failed"}.`,
  };
}
