/**
 * The website has no extension APIs. This gives the shared code the few it needs, inside the page:
 * storage in IndexedDB, and messages between the panel and the background code.
 * Everything else (scripting, sidePanel, notifications, identity) stays missing on purpose: the shared
 * code checks for it and skips what a website cannot do.
 */
type Values = Record<string, unknown>;
type Change = { oldValue?: unknown; newValue?: unknown };
type Listener<A extends unknown[]> = (...args: A) => unknown;

function createEvent<A extends unknown[]>() {
  const listeners = new Set<Listener<A>>();
  return {
    addListener: (fn: Listener<A>) => void listeners.add(fn),
    removeListener: (fn: Listener<A>) => void listeners.delete(fn),
    hasListener: (fn: Listener<A>) => listeners.has(fn),
    emit: (...args: A) => [...listeners].map((fn) => fn(...args)),
  };
}

const DB_NAME = "essentials_nba";
const STORE = "local";
let database: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = null;
      reject(request.error);
    };
  });
  return database;
}

/** One transaction, so a reader never sees half of a save. */
async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => () => T): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result());
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}

const storageChanged = createEvent<[Record<string, Change>, string]>();
/** Other open tabs of the website hear about a save too. */
const otherTabs = new BroadcastChannel("essentials_nba_storage");
otherTabs.onmessage = (event: MessageEvent<Record<string, Change>>) => void storageChanged.emit(event.data, "local");

function announce(changes: Record<string, Change>): void {
  if (Object.keys(changes).length === 0) return;
  storageChanged.emit(changes, "local");
  otherTabs.postMessage(changes);
}

function readAll(): Promise<Values> {
  return withStore("readonly", (store) => {
    const keys = store.getAllKeys();
    const values = store.getAll();
    return () => Object.fromEntries(keys.result.map((key, i) => [String(key), values.result[i]]));
  });
}

async function get(query?: string | string[] | Values | null): Promise<Values> {
  if (query === null || query === undefined) return readAll();
  const defaults = typeof query === "object" && !Array.isArray(query) ? query : {};
  const keys = typeof query === "string" ? [query] : Array.isArray(query) ? query : Object.keys(query);
  return withStore("readonly", (store) => {
    const requests = keys.map((key) => [key, store.get(key)] as const);
    return () => {
      const found: Values = { ...defaults };
      for (const [key, request] of requests) if (request.result !== undefined) found[key] = request.result;
      return found;
    };
  });
}

/** Chrome stores JSON, so functions and undefined fields are dropped here as well. */
const asJson = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

async function set(items: Values): Promise<void> {
  const next = Object.entries(items).flatMap(([key, value]) => {
    const json = asJson(value);
    return json === undefined ? [] : [[key, json] as const];
  });
  const changes = await withStore("readwrite", (store) => {
    const before = next.map(([key]) => store.get(key));
    for (const [key, value] of next) store.put(value, key);
    return () =>
      Object.fromEntries(
        next.flatMap(([key, value], i) =>
          JSON.stringify(before[i].result) === JSON.stringify(value) ? [] : [[key, { oldValue: before[i].result, newValue: value }]],
        ),
      );
  });
  announce(changes);
}

async function remove(query: string | string[]): Promise<void> {
  const keys = Array.isArray(query) ? query : [query];
  const changes = await withStore("readwrite", (store) => {
    const before = keys.map((key) => store.get(key));
    for (const key of keys) store.delete(key);
    return () => Object.fromEntries(keys.flatMap((key, i) => (before[i].result === undefined ? [] : [[key, { oldValue: before[i].result }]])));
  });
  announce(changes);
}

async function clear(): Promise<void> {
  await remove(Object.keys(await readAll()));
}

async function getBytesInUse(query?: string | string[] | null): Promise<number> {
  return Object.entries(await get(query)).reduce((sum, [key, value]) => sum + key.length + JSON.stringify(value).length, 0);
}

/** Chrome accepts a callback as well as a promise. */
function withCallback<A extends unknown[], R>(run: (...args: A) => Promise<R>) {
  return (...args: [...A, ((result: R) => void)?] | A): Promise<R> => {
    const last = args[args.length - 1];
    if (typeof last !== "function") return run(...(args as A));
    const result = run(...(args.slice(0, -1) as A));
    void result.then(last as (value: R) => void);
    return result;
  };
}

const PAGE_URL = `${location.origin}${import.meta.env.BASE_URL}`;
const APP_ID = "essentials-web";
const sender = { id: APP_ID, url: PAGE_URL };

type Respond = (response: unknown) => void;
const onMessage = createEvent<[unknown, typeof sender, Respond]>();

/** Copies both ways, so the panel and the background code never share an object. */
function sendMessage(message: unknown): Promise<unknown> {
  return new Promise((resolve) => {
    let answered = false;
    const respond: Respond = (response) => {
      if (answered) return;
      answered = true;
      resolve(asJson(response));
    };
    const results = onMessage.emit(asJson(message), sender, respond);
    if (!results.includes(true) && !answered) resolve(undefined);
  });
}

function createPort(name: string) {
  const onPortMessage = createEvent<[unknown]>();
  const onDisconnect = createEvent<[]>();
  return { name, sender, onMessage: onPortMessage, onDisconnect };
}

const onConnect = createEvent<[unknown]>();

function connect(info?: { name?: string }) {
  const panel = createPort(info?.name ?? "");
  const background = createPort(info?.name ?? "");
  let open = true;
  const close = (other: typeof panel) => () => {
    if (!open) return;
    open = false;
    other.onDisconnect.emit();
  };
  const post = (other: typeof panel) => (message: unknown) => {
    if (!open) throw new Error("Attempting to use a disconnected port object");
    const copy = asJson(message);
    queueMicrotask(() => void other.onMessage.emit(copy));
  };
  const panelPort = { ...panel, postMessage: post(background), disconnect: close(background) };
  queueMicrotask(() => void onConnect.emit({ ...background, postMessage: post(panel), disconnect: close(panel) }));
  return panelPort;
}

interface Alarm {
  name: string;
  scheduledTime: number;
  periodInMinutes?: number;
}
const onAlarm = createEvent<[Alarm]>();
const alarms = new Map<string, { alarm: Alarm; timer: number }>();

/** Alarms run while the page is open. */
function createAlarm(name: string, info: { delayInMinutes?: number; periodInMinutes?: number; when?: number }): Promise<void> {
  clearAlarm(name);
  const minutes = info.delayInMinutes ?? info.periodInMinutes ?? 1;
  const delayMs = info.when !== undefined ? Math.max(0, info.when - Date.now()) : minutes * 60_000;
  const alarm: Alarm = { name, scheduledTime: Date.now() + delayMs, periodInMinutes: info.periodInMinutes };
  const timer = window.setTimeout(() => {
    alarms.delete(name);
    if (info.periodInMinutes) void createAlarm(name, { periodInMinutes: info.periodInMinutes });
    onAlarm.emit(alarm);
  }, delayMs);
  alarms.set(name, { alarm, timer });
  return Promise.resolve();
}

function clearAlarm(name: string): boolean {
  const found = alarms.get(name);
  if (found) window.clearTimeout(found.timer);
  return alarms.delete(name);
}

const manifest = { version: __APP_VERSION__, version_name: __APP_VERSION__ };

const standIn = {
  storage: {
    local: {
      QUOTA_BYTES: 50 * 1024 * 1024,
      get: withCallback(get),
      set: withCallback(set),
      remove: withCallback(remove),
      clear: withCallback(clear),
      getBytesInUse: withCallback(getBytesInUse),
    },
    onChanged: storageChanged,
  },
  runtime: {
    id: APP_ID,
    getURL: (path: string) => `${PAGE_URL}${path.replace(/^\//, "")}`,
    getManifest: () => manifest,
    reload: () => location.reload(),
    sendMessage,
    connect,
    onMessage,
    onConnect,
    onInstalled: createEvent<[]>(),
  },
  tabs: {
    query: () => Promise.resolve([]),
    create: ({ url }: { url: string }) => {
      window.open(url, "_blank", "noopener");
      return Promise.resolve({});
    },
  },
  alarms: {
    create: createAlarm,
    get: (name: string) => Promise.resolve(alarms.get(name)?.alarm),
    clear: (name: string) => Promise.resolve(clearAlarm(name)),
    onAlarm,
  },
};

Object.assign(globalThis, { chrome: standIn });
