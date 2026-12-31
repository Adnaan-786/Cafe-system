import fs from 'node:fs';
import path from 'node:path';

export const CHECKOUT_REF_TTL_MS = 48 * 3_600_000;

export type CheckoutRef = { id: string; fingerprint: string; at: number };

/** Store just the order identity before forwarding any customer data to the POS. */
export type CheckoutRefs = {
  read(storeId: string, key: string): Promise<CheckoutRef | undefined>;
  reserve(storeId: string, key: string, ref: CheckoutRef): Promise<CheckoutRef>;
  prune(before: number): Promise<void>;
};

export function fileCheckoutRefs(dir: string): CheckoutRefs {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = (storeId: string, key: string) => path.join(dir, `${storeId}-${key}.json`);
  const read = (target: string): CheckoutRef | undefined => {
    try {
      return JSON.parse(fs.readFileSync(target, 'utf8')) as CheckoutRef;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  };

  return {
    async read(storeId, key) {
      const target = file(storeId, key);
      return read(target);
    },
    async reserve(storeId, key, ref) {
      const target = file(storeId, key);
      const saved = read(target);
      if (saved && ref.at - saved.at <= CHECKOUT_REF_TTL_MS) return saved;
      const temp = `${target}.tmp`;
      try {
        fs.writeFileSync(temp, JSON.stringify(ref), { mode: 0o600 });
        fs.utimesSync(temp, ref.at / 1000, ref.at / 1000);
        fs.renameSync(temp, target);
      } finally {
        fs.rmSync(temp, { force: true });
      }
      return ref;
    },
    async prune(before) {
      for (const entry of fs.readdirSync(dir)) {
        const target = path.join(dir, entry);
        if ((fs.statSync(target, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) < before) {
          fs.rmSync(target, { force: true });
        }
      }
    },
  };
}
