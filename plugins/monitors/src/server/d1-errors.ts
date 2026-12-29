const D1_READONLY_OR_QUOTA_RE =
  /read-?only|SQLITE_READONLY|database or disk is full|SQLITE_FULL|D1.*(?:quota|limit|exceeded|full)|(?:daily|storage|row|write).*(?:quota|limit)|exceeded.*(?:quota|limit|writes?|reads?|rows?)/i;

const MAX_ERROR_CAUSE_DEPTH = 16;

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message: unknown }).message;
    if (typeof msg === "string") return msg;
  }
  return String(err);
}

/**
 * Returns true if an error (or any error in its `.cause` chain) indicates
 * D1 read-only mode, disk-full, or read/write quota exhaustion.
 */
export function isD1ReadOnlyOrQuotaError(err: unknown): boolean {
  const seen = new Set<unknown>();
  let cur: unknown = err;
  for (let depth = 0; cur != null && depth < MAX_ERROR_CAUSE_DEPTH; depth += 1) {
    if (typeof cur === "object") {
      if (seen.has(cur)) break;
      seen.add(cur);
    }
    if (D1_READONLY_OR_QUOTA_RE.test(extractErrorMessage(cur))) {
      return true;
    }
    cur =
      typeof cur === "object" && "cause" in cur ? (cur as { cause?: unknown }).cause : undefined;
  }
  return false;
}

/**
 * Runs a queue handler and treats D1 read-only/quota errors as a clean ack
 * (logs a warning and resolves) instead of throwing for Cloudflare Queue retry.
 */
export async function runQueueTaskWithD1QuotaAck(
  taskName: string,
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (isD1ReadOnlyOrQuotaError(err)) {
      console.warn(`[${taskName}] Skipping queue task due to D1 read-only/quota:`, err);
      return;
    }
    throw err;
  }
}
