"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { concat, createPublicClient, createWalletClient, custom, keccak256, stringToHex, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevumTestnet, createOnce, explainError, pqSignerFromSeed, veilKeypairFromSeed, type Once, type PqSigner, type SignedAuthorization, type SignedDocument, type VeilEnvelope, type VeilKeypair } from "@once/sdk";
import type { PublicDeployment } from "./deployment";

// Browser demo keys: TESTNET ONLY (§T4). Next inlines only literal process.env.NEXT_PUBLIC_* references.
const DEMO_KEYS = {
  carrier: process.env.NEXT_PUBLIC_DEMO_CARRIER_PK,
  exporter: process.env.NEXT_PUBLIC_DEMO_EXPORTER_PK,
  exporterNew: process.env.NEXT_PUBLIC_DEMO_EXPORTER_NEW_PK,
  lenderA: process.env.NEXT_PUBLIC_DEMO_LENDER_A_PK,
  lenderB: process.env.NEXT_PUBLIC_DEMO_LENDER_B_PK,
  lenderC: process.env.NEXT_PUBLIC_DEMO_LENDER_C_PK,
  importer: process.env.NEXT_PUBLIC_DEMO_IMPORTER_PK,
  approver: process.env.NEXT_PUBLIC_DEMO_ROUTE_APPROVER_PK,
} as const;
const DEMO_SEEDS = {
  carrier: process.env.NEXT_PUBLIC_DEMO_CARRIER_MLDSA_SEED,
  recovery: process.env.NEXT_PUBLIC_DEMO_RECOVERY_MLDSA_SEED,
  verifier: process.env.NEXT_PUBLIC_DEMO_VERIFIER_MLDSA_SEED,
} as const;
export type Role = keyof typeof DEMO_KEYS;
export type PqRole = keyof typeof DEMO_SEEDS | "lenderA" | "lenderB" | "lenderC";
export const VEIL_PARTIES = ["exporter", "lenderA", "lenderB", "lenderC", "importer", "verifier"] as const;
export type VeilParty = (typeof VEIL_PARTIES)[number] | "approver";
export const ROLE_LABEL: Record<Role, string> = {
  carrier: "Carrier", exporter: "Exporter", exporterNew: "Exporter (new payout)", lenderA: "Lender A", lenderB: "Lender B",
  lenderC: "Lender C", importer: "Importer", approver: "Route approver",
};

export class OfflineError extends Error {
  constructor() { super("Offline: this step needs the network. Go online to continue."); }
}

/** Signed documents in wire form (bigint → string), so they survive JSON, localStorage and QR. */
export const docToWire = (d: SignedDocument) => ({
  ...d, message: { ...d.message, amount: d.message.amount.toString(), verifyDeadline: d.message.verifyDeadline.toString(), sigDeadline: d.message.sigDeadline.toString() },
});
export type WireDocument = ReturnType<typeof docToWire>;
export const docFromWire = (w: WireDocument): SignedDocument => ({
  ...w, message: { ...w.message, amount: BigInt(w.message.amount), verifyDeadline: BigInt(w.message.verifyDeadline), sigDeadline: BigInt(w.message.sigDeadline) },
});

export interface CarrierKeys { ecdsaSigner: Address; mldsaPkHash: Hex; fetchedAt: string }
export interface LogLine { at: string; level: "ok" | "err" | "info"; text: string; hash?: Hex }

interface Ctx {
  dep: PublicDeployment;
  once: Once;
  publicClient: PublicClient;
  offline: boolean;
  manualOffline: boolean;
  setManualOffline(v: boolean): void;
  walletSource: "demo" | "injected";
  setWalletSource(v: "demo" | "injected"): void;
  wallet(role: Role): WalletClient | null;
  address(role: Role): Address | null;
  pq(role: PqRole): PqSigner | null;
  /** Veil keypair for a party, derived in the browser from that party's own demo secret (never sent anywhere). */
  veil(party: VeilParty): VeilKeypair | null;
  veils: Record<string, VeilEnvelope>;
  saveVeil(bl: string, e: VeilEnvelope): void;
  hasDemoKeys: boolean;
  bl: string;
  setBl(v: string): void;
  docs: Record<string, WireDocument>;
  saveDoc(bl: string, d: WireDocument): void;
  auths: Record<string, SignedAuthorization>;
  saveAuth(bl: string, a: SignedAuthorization | null): void;
  carrierKeys: CarrierKeys | null;
  refreshCarrierKeys(): Promise<void>;
  log: LogLine[];
  /** Run an action, log plain-language result/error, bump `tick` so panels re-read chain state. */
  run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined>;
  busy: string | null;
  tick: number;
  txUrl(hash: Hex): string | null;
}
const OnceCtx = createContext<Ctx | null>(null);
export const useOnce = () => {
  const c = useContext(OnceCtx);
  if (!c) throw new Error("useOnce outside provider");
  return c;
};

const load = <T,>(k: string, d: T): T => {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
};

export function OnceProvider({ dep, children }: { dep: PublicDeployment; children: ReactNode }) {
  const [manualOffline, setManualOffline] = useState(false);
  const [navOffline, setNavOffline] = useState(false);
  const offline = manualOffline || navOffline;
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const [walletSource, setWalletSource] = useState<"demo" | "injected">("demo");
  const [injected, setInjected] = useState<WalletClient | null>(null);
  const [bl, setBl] = useState("BL4471");
  const [docs, setDocs] = useState<Record<string, WireDocument>>({});
  const [veils, setVeils] = useState<Record<string, VeilEnvelope>>({});
  const [auths, setAuths] = useState<Record<string, SignedAuthorization>>({});
  const [carrierKeys, setCarrierKeys] = useState<CarrierKeys | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const ns = `once:${dep.network}:${dep.addresses.registry}`;

  useEffect(() => {
    setDocs(load(`${ns}:docs`, {}));
    setAuths(load(`${ns}:auths`, {}));
    setVeils(load(`${ns}:veils`, {}));
    setCarrierKeys(load(`${ns}:carrierKeys`, null));
    const upd = () => setNavOffline(!navigator.onLine);
    upd();
    window.addEventListener("online", upd);
    window.addEventListener("offline", upd);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => { window.removeEventListener("online", upd); window.removeEventListener("offline", upd); };
  }, [ns]);

  // All chain reads/writes go through the same-origin proxy and are refused while offline.
  const transport = useMemo(() => custom({
    async request({ method, params }: { method: string; params?: unknown }) {
      if (offlineRef.current) throw new OfflineError();
      const r = await fetch("/api/rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: params ?? [] }) });
      const j = (await r.json()) as { result?: unknown; error?: { message: string; data?: unknown; code?: number } };
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code ?? -32000, data: j.error.data });
      return j.result;
    },
  }), []);
  const publicClient = useMemo(() => createPublicClient({ chain: { ...aevumTestnet, id: dep.chainId }, transport }), [transport, dep.chainId]);
  const once = useMemo(() => createOnce({ chainId: dep.chainId, publicClient: publicClient as never, addresses: dep.addresses, startBlock: BigInt(dep.startBlock) }), [publicClient, dep]);

  const demoWallets = useMemo(() => {
    const out: Partial<Record<Role, WalletClient>> = {};
    for (const [r, k] of Object.entries(DEMO_KEYS)) if (k) out[r as Role] = createWalletClient({ account: privateKeyToAccount(k as Hex), chain: { ...aevumTestnet, id: dep.chainId }, transport });
    return out;
  }, [transport, dep.chainId]);
  const pqSigners = useMemo(() => {
    const out: Partial<Record<PqRole, PqSigner>> = {};
    for (const [r, s] of Object.entries(DEMO_SEEDS)) if (s) out[r as PqRole] = pqSignerFromSeed(s as Hex);
    // lenders sign their financing terms with ML-DSA-65; demo keys derived from each lender's testnet demo key
    for (const r of ["lenderA", "lenderB", "lenderC"] as const) { const k = DEMO_KEYS[r]; if (k) out[r] = pqSignerFromSeed(keccak256(concat([k as Hex, stringToHex("ONCE-TERMS-v1")]))); }
    return out;
  }, []);

  useEffect(() => {
    if (walletSource !== "injected") return;
    const eth = (window as unknown as { ethereum?: { request(a: unknown): Promise<unknown> } }).ethereum;
    if (!eth) { setLog((l) => [{ at: new Date().toISOString(), level: "err" as const, text: "No injected wallet found (install a browser wallet)." }, ...l]); setWalletSource("demo"); return; }
    eth.request({ method: "eth_requestAccounts" }).then((accs) => {
      const a = (accs as Address[])[0];
      setInjected(createWalletClient({ account: a, chain: { ...aevumTestnet, id: dep.chainId }, transport: custom(eth) }));
    }).catch(() => setWalletSource("demo"));
  }, [walletSource, dep.chainId]);

  const veilKeys = useMemo(() => {
    const out: Partial<Record<VeilParty, VeilKeypair>> = {};
    const sec: Partial<Record<VeilParty, string | undefined>> = {
      exporter: DEMO_KEYS.exporter, lenderA: DEMO_KEYS.lenderA, lenderB: DEMO_KEYS.lenderB, lenderC: DEMO_KEYS.lenderC,
      importer: DEMO_KEYS.importer, approver: DEMO_KEYS.approver, verifier: DEMO_SEEDS.verifier,
    };
    for (const [p, s] of Object.entries(sec)) if (s) out[p as VeilParty] = veilKeypairFromSeed(keccak256(concat([s as Hex, stringToHex("ONCE-VEIL-v1")])), p);
    return out;
  }, []);
  const veil = useCallback((p: VeilParty) => veilKeys[p] ?? null, [veilKeys]);
  const saveVeil = useCallback((b: string, e: VeilEnvelope) => setVeils((x) => { const n = { ...x, [b]: e }; localStorage.setItem(`${ns}:veils`, JSON.stringify(n)); return n; }), [ns]);

  const wallet = useCallback((role: Role) => (walletSource === "injected" ? injected : demoWallets[role] ?? null), [walletSource, injected, demoWallets]);
  const address = useCallback((role: Role) => wallet(role)?.account?.address ?? null, [wallet]);
  const pq = useCallback((role: PqRole) => pqSigners[role] ?? null, [pqSigners]);

  const saveDoc = useCallback((b: string, d: WireDocument) => setDocs((x) => { const n = { ...x, [b]: d }; localStorage.setItem(`${ns}:docs`, JSON.stringify(n)); return n; }), [ns]);
  const saveAuth = useCallback((b: string, a: SignedAuthorization | null) => setAuths((x) => {
    const n = { ...x };
    if (a) n[b] = a; else delete n[b];
    localStorage.setItem(`${ns}:auths`, JSON.stringify(n));
    return n;
  }), [ns]);

  const refreshCarrierKeys = useCallback(async () => {
    const r = await fetch(`/api/v1/carriers/${dep.carrierId}`);
    if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error ?? "carrier keys unavailable");
    const k = (await r.json()) as CarrierKeys;
    setCarrierKeys(k);
    localStorage.setItem(`${ns}:carrierKeys`, JSON.stringify(k));
  }, [dep.carrierId, ns]);
  useEffect(() => { if (!offline) refreshCarrierKeys().catch(() => {}); }, [offline, refreshCarrierKeys]);

  const run = useCallback(async <T,>(label: string, fn: () => Promise<T>) => {
    setBusy(label);
    try {
      const v = await fn();
      const hash = (v as { hash?: Hex } | undefined)?.hash;
      setLog((l) => [{ at: new Date().toISOString(), level: "ok" as const, text: label, hash }, ...l].slice(0, 50));
      return v;
    } catch (e) {
      const msg = e instanceof OfflineError || (e as { cause?: unknown })?.cause instanceof OfflineError ? new OfflineError().message : explainError(e).message;
      setLog((l) => [{ at: new Date().toISOString(), level: "err" as const, text: `${label} — FAILED: ${msg}` }, ...l].slice(0, 50));
      return undefined;
    } finally {
      setBusy(null);
      setTick((t) => t + 1);
    }
  }, []);

  const txUrl = useCallback((h: Hex) => (dep.explorer ? `${dep.explorer}/tx/${h}` : null), [dep.explorer]);

  const value: Ctx = {
    dep, once, publicClient: publicClient as unknown as PublicClient, offline, manualOffline, setManualOffline, walletSource, setWalletSource, wallet, address, pq, veil, veils, saveVeil,
    hasDemoKeys: Object.values(DEMO_KEYS).some(Boolean), bl, setBl, docs, saveDoc, auths, saveAuth, carrierKeys, refreshCarrierKeys,
    log, run, busy, tick, txUrl,
  };
  return <OnceCtx.Provider value={value}>{children}</OnceCtx.Provider>;
}

/** Known demo addresses → role labels (receipt page). */
export function useAddressBook(): Record<string, string> {
  const { address } = useOnce();
  const book: Record<string, string> = {};
  for (const r of Object.keys(ROLE_LABEL) as Role[]) { const a = address(r); if (a) book[a.toLowerCase()] = ROLE_LABEL[r]; }
  return book;
}
