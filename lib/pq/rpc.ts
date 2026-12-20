export const RPC_URL =
  process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";

export type RawAccount = {
  owner: string;
  lamports: number;
  executable: boolean;
  data: Uint8Array;
};

let nextId = 1;

async function call<T>(method: string, params: unknown[]): Promise<T> {
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(RPC_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
      cache: "no-store",
    });
    if (res.status !== 429 || attempt >= 3) break;
    await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
  }
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error.message}`);
  return json.result as T;
}

type WireAccount = {
  owner: string;
  lamports: number;
  executable: boolean;
  data: [string, "base64"];
} | null;

function decode(a: WireAccount): RawAccount | null {
  if (!a) return null;
  return {
    owner: a.owner,
    lamports: a.lamports,
    executable: a.executable,
    data: Uint8Array.from(Buffer.from(a.data[0], "base64")),
  };
}

export async function getMultipleAccounts(
  addresses: string[],
): Promise<(RawAccount | null)[]> {
  const out: (RawAccount | null)[] = [];
  for (let i = 0; i < addresses.length; i += 100) {
    const chunk = addresses.slice(i, i + 100);
    const r = await call<{ value: WireAccount[] }>("getMultipleAccounts", [
      chunk,
      { encoding: "base64", commitment: "confirmed" },
    ]);
    out.push(...r.value.map(decode));
  }
  return out;
}

export type SignatureInfo = {
  signature: string;
  slot: number;
  blockTime: number | null;
  err: unknown;
};

export function getSignaturesForAddress(address: string, limit: number) {
  return call<SignatureInfo[]>("getSignaturesForAddress", [
    address,
    { limit, commitment: "confirmed" },
  ]);
}

export type TxResult = {
  transaction: {
    message: {
      accountKeys: string[];
      header: { numRequiredSignatures: number };
    };
  };
  meta: { loadedAddresses?: { writable: string[]; readonly: string[] } } | null;
} | null;

export function getTransaction(signature: string) {
  return call<TxResult>("getTransaction", [
    signature,
    {
      encoding: "json",
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    },
  ]);
}

export function getSlot() {
  return call<number>("getSlot", [{ commitment: "confirmed" }]);
}

/** Run async fn over items with bounded concurrency (public RPCs rate-limit hard). */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

/** getProgramAccounts filtered by the 1-byte jito_bytemuck discriminator at offset 0. */
export async function getProgramAccountsByDiscriminator(
  program: string,
  discriminator: number,
): Promise<{ pubkey: string; account: RawAccount }[]> {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  if (discriminator < 1 || discriminator > 57) throw new Error("discriminator out of base58 single-char range");
  const r = await call<{ pubkey: string; account: WireAccount }[]>("getProgramAccounts", [
    program,
    {
      encoding: "base64",
      commitment: "confirmed",
      filters: [{ memcmp: { offset: 0, bytes: ALPHABET[discriminator] } }],
    },
  ]);
  return r.map((x) => ({ pubkey: x.pubkey, account: decode(x.account)! }));
}

export async function getProgramAccounts(
  program: string,
  filters: unknown[],
  dataSlice?: { offset: number; length: number },
): Promise<{ pubkey: string; account: RawAccount }[]> {
  const r = await call<{ pubkey: string; account: WireAccount }[]>("getProgramAccounts", [
    program,
    { encoding: "base64", commitment: "confirmed", filters, ...(dataSlice ? { dataSlice } : {}) },
  ]);
  return r.map((x) => ({ pubkey: x.pubkey, account: decode(x.account)! }));
}
