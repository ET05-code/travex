/** A token bucket: `capacity` requests in a burst, refilled continuously. */
export interface BucketSpec {
  capacity: number;
  refillPerSecond: number;
}

export interface TakeResult {
  allowed: boolean;
  /** 0 when allowed; otherwise whole seconds until one token is available. */
  retryAfterSeconds: number;
}
