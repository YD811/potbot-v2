import type { GardenSnapshot } from './types'
import recorded from './fixtures/garden-snapshot.json'

/**
 * Recorded output of the live builder (real CoinGecko data), served when the deployment has no API key.
 * The page labels it as a snapshot with its capture time.
 */
export const GARDEN_SNAPSHOT = recorded as unknown as GardenSnapshot
