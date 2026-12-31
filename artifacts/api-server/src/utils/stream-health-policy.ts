// 53k stations plus retries for the unverified cohort. Reserve spare
// capacity for slow hosts and skipped cycles under foreground load.
export const streamHealthPolicy = {
  intervalSeconds: 10,
  batchLimit: 18,
  concurrency: 6,
  healthyRecheckHours: 24,
  unverifiedRecheckHours: 6,
  failedRecheckHours: 12,
  // Leave one small scheduling window before the green indicator expires.
  renewalLeadMinutes: 10,
} as const;
