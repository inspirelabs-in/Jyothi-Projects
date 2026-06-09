/**
 * Delay execution for a given number of milliseconds.
 *
 * @param options - {@link SleepOptions}
 * @param options.ms - Milliseconds to wait
 */
const sleep = async (options: { ms: number }): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, options.ms))

export default sleep
