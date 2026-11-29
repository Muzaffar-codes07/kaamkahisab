/** Above this per-piece rate, read-back should explicitly ask the user to verify what was heard.
 * This is advisory only: high rates remain valid and may be saved after the usual consent.
 */
export const RATE_RECHECK_THRESHOLD_PAISE = 10_000;

export function rateNeedsRecheck(ratePaise: number | undefined): boolean {
  return ratePaise !== undefined && Number.isSafeInteger(ratePaise) && ratePaise > RATE_RECHECK_THRESHOLD_PAISE;
}
