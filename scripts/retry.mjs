// Runs `attempt`; if it throws, waits a moment and runs it once more, so one blip
// (a single 503) does not count as a failed source.
export async function retryOnce(attempt, { delayMs = 3000 } = {}) {
  try {
    return await attempt();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return attempt();
  }
}
