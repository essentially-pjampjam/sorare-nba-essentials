import { createSerialQueue } from "./serialQueue";

const enqueue = createSerialQueue();

/**
 * Creates a repeating alarm only when it is missing or its period changed. `chrome.alarms.create`
 * restarts the period of an existing alarm, and the service worker starts far more often than the
 * long alarms fire, so creating them on every start means they never fire.
 */
export function ensureAlarm(name: string, periodInMinutes: number): Promise<void> {
  return enqueue(async () => {
    if (!chrome.alarms) return;
    try {
      const existing = await chrome.alarms.get(name);
      if (existing?.periodInMinutes === periodInMinutes) return;
      await chrome.alarms.create(name, { periodInMinutes });
    } catch {
      // Alarms unavailable
    }
  });
}

export function clearAlarm(name: string): Promise<void> {
  return enqueue(async () => {
    if (!chrome.alarms) return;
    await chrome.alarms.clear(name).catch(() => false);
  });
}
