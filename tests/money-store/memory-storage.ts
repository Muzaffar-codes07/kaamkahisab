import { vi } from "vitest";

export function stubMemoryStorage() {
  const records = new Map<string, string>();
  const storage = {
    records,
    get length() { return records.size; },
    getItem: vi.fn((key: string) => records.get(key) ?? null),
    key: vi.fn((index: number) => [...records.keys()][index] ?? null),
    setItem: vi.fn((key: string, value: string) => { records.set(key, value); }),
    removeItem: vi.fn((key: string) => { records.delete(key); }),
  };
  const browser = Object.assign(new EventTarget(), { localStorage: storage });
  vi.stubGlobal("window", browser);
  return { storage, browser };
}

export function withMemoryStorage(run: (memory: ReturnType<typeof stubMemoryStorage>) => void): void {
  const memory = stubMemoryStorage();
  try {
    run(memory);
  } finally {
    vi.unstubAllGlobals();
  }
}
