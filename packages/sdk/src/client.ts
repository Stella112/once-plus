import {
  encodeFunctionData, parseEventLogs, recoverTypedDataAddress, toHex,
  type Abi, type Address, type Hex, type Log, type PublicClient, type TransactionReceipt, type WalletClient,
} from "viem";
import { onceFinanceAbi, onceRegistryAbi, onceSettlementAbi, paymentIdentityAbi, tusd8Abi, onceMeteredAbi, oncePurchasesAbi, onceMilestonesAbi } from "./abi.ts";
import { documentHash, normalizeBl, type BillOfLadingContent } from "./canonical.ts";
import {
  deliveryDigest, deliveryTypes, documentDigest, documentTypes, failureDigest, registryDomain, rerouteDigest,
  settlementDomain, shipmentIdOf, type DocumentMessage,
} from "./eip712.ts";
import { authorizationNonce, previewWaterfall } from "./math.ts";
import { mldsaVerify, type PqSigner } from "./crypto.ts";
import { decodeFrames, encodeFrames, FrameDecoder, OfflineStatus, signAuthorization, type SignedAuthorization } from "./offline.ts";
import { finalityStatus } from "./finality.ts";
import { explainError } from "./errors.ts";
import { canonicalJson } from "./canonical.ts";
import { keccak256, parseSignature, parseUnits, stringToBytes } from "viem";
import { veilDecrypt, veilEncrypt } from "./veil.ts";
import { FINALITY_LABELS } from "./finality.ts";

/** Amounts: bigint base units, or a decimal tUSD8 string such as "0.70" (6 decimals). */
export type Amount = bigint | string | number;
export const toUnits = (a: Amount): bigint => (typeof a === "bigint" ? a : parseUnits(String(a), 6));
/** What a lender signs with ML-DSA-65 before contributing; its keccak256 is stored on-chain. */
export interface LenderTerms { v: "once.terms.v1"; chainId: number; finance: Address; shipmentId: Hex; lender: Address; amount: string; target: string; repayment: string; expiry: string }
export interface SignedTerms { terms: LenderTerms; publicKey: Hex; signature: Hex; termsHash: Hex }

export const STATES = [
  "None", "Registered", "FinancingOpen", "Financed", "Delivered", "Settled", "FinancingExpired", "Refunded", "Disputed", "Defaulted",
] as const;
export type StateName = (typeof STATES)[number];

export interface OnceAddresses {
  registry: Address;
  identity: Address;
  finance: Address;
  settlement: Address;
  tUSD8: Address;
  /** OnceMetered (recipe 3, time-metered escrow), if deployed. */
  metered?: Address;
  /** OncePurchases (recipe 4, shared purchasing), if deployed. */
  purchases?: Address;
  /** OnceMilestones (recipe 5, milestone payments), if deployed. */
  milestones?: Address;
}
export interface OnceConfig {
  chainId: number;
  addresses: OnceAddresses;
  publicClient: PublicClient;
  /** Default wallet for write methods; each call may override with `{ wallet }`. */
  wallet?: WalletClient;
  /** Relayer REST base URL used by settlement.relay / offline.relay (POST /api/v1/obligations/settle). */
  relayUrl?: string;
  /** First block to scan for events (deployment block). */
  startBlock?: bigint;
  /** Legacy (type 0) transactions — required on Aevum. Default true. */
  legacy?: boolean;
}

export interface PreparedTx {
  chainId: number;
  to: Address;
  data: Hex;
  value: bigint;
}
export interface WriteOpts {
  wallet?: WalletClient;
  gas?: bigint;
}
export interface TxResult {
  hash: Hex;
  receipt: TransactionReceipt;
}

export interface SignedDocument {
  message: DocumentMessage;
  digest: Hex;
  ecdsaSignature: Hex;
  pqPublicKey: Hex;
  pqSignature: Hex;
}

export interface RegisterIdentityParams { id: Hex; payout: Address; recoveryPkHash: Hex; approver: Address }
export interface OpenClaimParams { shipmentId: Hex; target: Amount; repayment: Amount; expiry: bigint; maxContributors: number }
export interface ClaimInput { shipmentId: Hex; target: Amount; repayment: Amount; expiry?: bigint; maxContributors?: number }
export interface RefundParams { shipmentId: Hex; sigDeadline: bigint; verifierPublicKey: Hex; verifierSignature: Hex }
export interface OnceDistribution { index: bigint; recipient: Address; amount: bigint; kind: "Lender" | "FeeReserve" | "Exporter"; logIndex: number }
export interface OnceReceipt {
  shipmentId: Hex; txHash: Hex; blockNumber: bigint; amountIn: bigint; via: string;
  distributions: OnceDistribution[]; controlTo: Address | null;
}

export class OnceTxError extends Error {
  constructor(public hash: Hex, public receipt: TransactionReceipt) {
    super(`transaction ${hash} reverted`);
  }
}

/** Create a ONCE SDK instance. */
export function createOnce(cfg: OnceConfig) {
  const { chainId, addresses: A, publicClient: pc } = cfg;
  const legacy = cfg.legacy ?? true;
  const startBlock = cfg.startBlock ?? 0n;

  const prep = (to: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[]): PreparedTx => ({
    chainId,
    to,
    data: encodeFunctionData({ abi: abi as never, functionName, args } as never),
    value: 0n,
  });

  async function send(p: PreparedTx, opts: WriteOpts = {}): Promise<TxResult> {
    const w = opts.wallet ?? cfg.wallet;
    if (!w?.account) throw new Error("a WalletClient with an account is required for write methods");
    const common = { account: w.account, chain: w.chain ?? null, to: p.to, data: p.data, value: p.value, ...(opts.gas ? { gas: opts.gas } : {}) };
    const hash = legacy
      ? await w.sendTransaction({ ...common, type: "legacy", gasPrice: await pc.getGasPrice() } as never)
      : await w.sendTransaction(common as never);
    const receipt = await pc.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new OnceTxError(hash, receipt);
    return { hash, receipt };
  }

  const read = <T>(address: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[] = []) =>
    pc.readContract({ address, abi: abi as never, functionName, args } as never) as Promise<T>;

  const walletAddress = (opts: WriteOpts = {}) => {
    const w = opts.wallet ?? cfg.wallet;
    if (!w?.account) throw new Error("wallet required");
    return w.account.address;
  };
  const now = async () => (await pc.getBlock()).timestamp;

  // ------------------------------------------------------------------ documents
  const documents = {
    normalizeBl,
    hashContent: (c: BillOfLadingContent | Record<string, unknown>) => documentHash(c),
    shipmentId: (carrierId: Hex, bl: string) => shipmentIdOf(carrierId, normalizeBl(bl)),
    digest: (m: DocumentMessage) => documentDigest(chainId, A.registry, m),
    /** Carrier signs a document with its ECDSA wallet and its ML-DSA signer (same EIP-712 digest). */
    async sign(m: DocumentMessage, pq: PqSigner, opts: WriteOpts = {}): Promise<SignedDocument> {
      const w = opts.wallet ?? cfg.wallet;
      if (!w?.account) throw new Error("carrier wallet required");
      const message = { ...m, blNumber: normalizeBl(m.blNumber) };
      const digest = documentDigest(chainId, A.registry, message);
      const ecdsaSignature = await w.signTypedData({
        account: w.account, domain: registryDomain(chainId, A.registry), types: documentTypes, primaryType: "Document", message,
      });
      return { message, digest, ecdsaSignature, pqPublicKey: pq.publicKey, pqSignature: await pq.sign(digest) };
    },
    /** Off-line verification against the carrier's ECDSA address and pinned ML-DSA key hash. */
    async verify(d: SignedDocument, expect?: { ecdsaSigner: Address; mldsaPkHash: Hex }) {
      // without pinned keys, read the carrier's ECDSA signer and ML-DSA key hash from the registry (online)
      if (!expect) {
        const c = await documents.carrier(d.message.carrierId);
        expect = { ecdsaSigner: c.ecdsaSigner, mldsaPkHash: c.mldsaPkHash };
      }
      const id = shipmentIdOf(d.message.carrierId, normalizeBl(d.message.blNumber));
      const digest = documentDigest(chainId, A.registry, d.message);
      const signer = await recoverTypedDataAddress({
        domain: registryDomain(chainId, A.registry), types: documentTypes, primaryType: "Document", message: d.message, signature: d.ecdsaSignature,
      });
      const ecdsaOk = signer.toLowerCase() === expect.ecdsaSigner.toLowerCase();
      const keyOk = keccak256(d.pqPublicKey) === expect.mldsaPkHash;
      const pqOk = keyOk && mldsaVerify(d.pqPublicKey, digest, d.pqSignature);
      return { id, ecdsaOk, pqOk, digestOk: digest === d.digest, status: ecdsaOk && pqOk ? OfflineStatus.DocumentValid : "Document signature INVALID" };
    },
    prepareRegister: (d: SignedDocument, ciphertextHash: Hex = toHex(0, { size: 32 })) =>
      prep(A.registry, onceRegistryAbi, "registerDocument", [d.message, d.ecdsaSignature, d.pqPublicKey, d.pqSignature, ciphertextHash]),
    register: (d: SignedDocument, ciphertextHash?: Hex, opts?: WriteOpts) => send(documents.prepareRegister(d, ciphertextHash), opts),
    prepareAmend: (d: SignedDocument, ciphertextHash: Hex = toHex(0, { size: 32 })) =>
      prep(A.registry, onceRegistryAbi, "amendDocument", [d.message, d.ecdsaSignature, d.pqPublicKey, d.pqSignature, ciphertextHash]),
    amend: (d: SignedDocument, ciphertextHash?: Hex, opts?: WriteOpts) => send(documents.prepareAmend(d, ciphertextHash), opts),
    async get(shipmentId: Hex) {
      const s = await read<{ state: number; version: number; verifyDeadline: bigint; importer: Address; carrierId: Hex; exporterIdentity: Hex; documentHash: Hex; ciphertextHash: Hex; amount: bigint }>(
        A.registry, onceRegistryAbi, "getShipment", [shipmentId]);
      return { ...s, stateName: STATES[s.state] as StateName };
    },
    /** Shipment record plus its current BL controller. */
    async retrieve(shipmentId: Hex) {
      const [s, controller] = await Promise.all([documents.get(shipmentId), documents.controllerOf(shipmentId)]);
      return { ...s, shipmentId, controller };
    },
    controllerOf: (shipmentId: Hex) => read<Address>(A.registry, onceRegistryAbi, "controllerOf", [shipmentId]),
    carrier: (carrierId: Hex) => read<{ ecdsaSigner: Address; active: boolean; exists: boolean; mldsaPkHash: Hex }>(A.registry, onceRegistryAbi, "getCarrier", [carrierId]),
  };

  // ------------------------------------------------------------------ identities
  const identities = {
    get: (id: Hex) => read<{ operator: Address; payout: Address; approver: Address; nonce: bigint; exists: boolean; recoveryPkHash: Hex }>(A.identity, paymentIdentityAbi, "identityOf", [id]),
    isFrozen: (id: Hex) => read<boolean>(A.identity, paymentIdentityAbi, "isFrozen", [id]),
    pendingReroute: (id: Hex) => read<{ newPayout: Address; readyAt: bigint; approved: boolean; active: boolean }>(A.identity, paymentIdentityAbi, "pendingRerouteOf", [id]),
    /** Current payout, or null while frozen. */
    async payoutOf(id: Hex): Promise<Address | null> {
      if (await read<boolean>(A.identity, paymentIdentityAbi, "isFrozen", [id])) return null;
      return read<Address>(A.identity, paymentIdentityAbi, "payoutOf", [id]);
    },
    /** Resolve an identity to where it pays now (null payout while a reroute is pending). */
    async resolve(id: Hex) {
      const [rec, frozen, pending] = await Promise.all([identities.get(id), identities.isFrozen(id), identities.pendingReroute(id)]);
      return { id, exists: rec.exists, payout: frozen ? null : rec.payout, frozen, approver: rec.approver, recoveryPkHash: rec.recoveryPkHash, pendingReroute: pending.active ? pending : null };
    },
    /** Start a reroute: the recovery authority signs (ML-DSA-65), payouts freeze; then approveReroute → executeReroute after the delay. */
    reroute: (p: { id: Hex; newPayout: Address; recovery: PqSigner; sigDeadline?: bigint }, o?: WriteOpts): Promise<TxResult> =>
      (async () => identities.requestReroute({ ...p, sigDeadline: p.sigDeadline ?? (await now()) + 3600n }, o))(),
    prepareRegister: (p: RegisterIdentityParams): PreparedTx =>
      prep(A.identity, paymentIdentityAbi, "register", [p.id, p.payout, p.recoveryPkHash, p.approver]),
    register: (p: RegisterIdentityParams, o?: WriteOpts): Promise<TxResult> => send(identities.prepareRegister(p), o),
    async rerouteSignature(p: { id: Hex; newPayout: Address; sigDeadline: bigint; recovery: PqSigner }): Promise<Hex> {
      const { nonce } = await read<{ nonce: bigint }>(A.identity, paymentIdentityAbi, "identityOf", [p.id]);
      return p.recovery.sign(rerouteDigest(chainId, A.identity, { id: p.id, newPayout: p.newPayout, nonce: BigInt(nonce), sigDeadline: p.sigDeadline }));
    },
    prepareRequestReroute: (p: { id: Hex; newPayout: Address; sigDeadline: bigint; recoveryPublicKey: Hex; recoverySignature: Hex }): PreparedTx =>
      prep(A.identity, paymentIdentityAbi, "requestReroute", [p.id, p.newPayout, p.sigDeadline, p.recoveryPublicKey, p.recoverySignature]),
    async requestReroute(p: { id: Hex; newPayout: Address; sigDeadline: bigint; recovery: PqSigner }, o?: WriteOpts): Promise<TxResult> {
      const recoverySignature = await identities.rerouteSignature(p);
      return send(identities.prepareRequestReroute({ ...p, recoveryPublicKey: p.recovery.publicKey, recoverySignature }), o);
    },
    prepareApproveReroute: (id: Hex): PreparedTx => prep(A.identity, paymentIdentityAbi, "approveReroute", [id]),
    approveReroute: (id: Hex, o?: WriteOpts): Promise<TxResult> => send(identities.prepareApproveReroute(id), o),
    prepareExecuteReroute: (id: Hex): PreparedTx => prep(A.identity, paymentIdentityAbi, "executeReroute", [id]),
    executeReroute: (id: Hex, o?: WriteOpts): Promise<TxResult> => send(identities.prepareExecuteReroute(id), o),
    prepareCancelReroute: (id: Hex): PreparedTx => prep(A.identity, paymentIdentityAbi, "cancelReroute", [id]),
    cancelReroute: (id: Hex, o?: WriteOpts): Promise<TxResult> => send(identities.prepareCancelReroute(id), o),
  };

  // ------------------------------------------------------------------ finance
  const finance = {
    claim: (shipmentId: Hex) => read<{ target: bigint; repayment: bigint; raised: bigint; expiry: bigint; maxContributors: number; exists: boolean; funded: boolean }>(A.finance, onceFinanceAbi, "claimOf", [shipmentId]),
    async contributions(shipmentId: Hex) {
      const [lenders, amounts] = await read<[Address[], bigint[]]>(A.finance, onceFinanceAbi, "contributionsOf", [shipmentId]);
      return lenders.map((lender, i) => ({ lender, amount: amounts[i] }));
    },
    prepareOpenClaim: (p: OpenClaimParams): PreparedTx =>
      prep(A.finance, onceFinanceAbi, "openClaim", [p.shipmentId, toUnits(p.target), toUnits(p.repayment), p.expiry, p.maxContributors]),
    /** Open the shipment's one claim. Amounts as "0.70" or base units; expiry defaults to 30 min, max lenders to 10. */
    async openClaim(p: ClaimInput, o?: WriteOpts): Promise<TxResult> {
      const expiry = p.expiry ?? (await now()) + 1800n;
      return send(finance.prepareOpenClaim({ shipmentId: p.shipmentId, target: toUnits(p.target), repayment: toUnits(p.repayment), expiry, maxContributors: p.maxContributors ?? 10 }), o);
    },
    /** Claim, contributions and each lender's recorded terms hash. */
    async inspect(shipmentId: Hex) {
      const [claim, contributions] = await Promise.all([finance.claim(shipmentId), finance.contributions(shipmentId)]);
      const terms = await Promise.all(contributions.map((c) => read<Hex>(A.finance, onceFinanceAbi, "termsHashOf", [shipmentId, c.lender])));
      return { shipmentId, claim, contributions: contributions.map((c, i) => ({ ...c, termsHash: terms[i] })) };
    },
    /** Lender signs its financing terms with ML-DSA-65 (off-chain); the hash goes on-chain with the contribution. */
    async signTerms(p: { shipmentId: Hex; lender: Address; amount: Amount }, pq: PqSigner): Promise<SignedTerms> {
      const c = await finance.claim(p.shipmentId);
      const terms: LenderTerms = { v: "once.terms.v1", chainId, finance: A.finance, shipmentId: p.shipmentId, lender: p.lender, amount: toUnits(p.amount).toString(), target: c.target.toString(), repayment: c.repayment.toString(), expiry: c.expiry.toString() };
      const termsHash = keccak256(stringToBytes(canonicalJson(terms)));
      return { terms, publicKey: pq.publicKey, signature: await pq.sign(termsHash), termsHash };
    },
    verifyTerms: (t: SignedTerms): boolean =>
      keccak256(stringToBytes(canonicalJson(t.terms))) === t.termsHash && mldsaVerify(t.publicKey, t.termsHash, t.signature),
    prepareApprove: (amount: bigint): PreparedTx => prep(A.tUSD8, tusd8Abi, "approve", [A.finance, amount]),
    approve: (amount: bigint, o?: WriteOpts): Promise<TxResult> => send(finance.prepareApprove(amount), o),
    prepareContribute: (shipmentId: Hex, amount: Amount, termsHash?: Hex): PreparedTx =>
      termsHash
        ? prep(A.finance, onceFinanceAbi, "contribute", [shipmentId, toUnits(amount), termsHash])
        : prep(A.finance, onceFinanceAbi, "contribute", [shipmentId, toUnits(amount)]),
    /**
     * Approves (if allowance is short) then contributes. Either `contribute(shipmentId, amount, opts)` or
     * `contribute({ shipmentId, amount, terms? }, opts)`; with `terms` (an ML-DSA signer) the lender's signed terms hash is recorded.
     */
    async contribute(a: Hex | { shipmentId: Hex; amount: Amount; terms?: PqSigner | SignedTerms }, b?: Amount | WriteOpts, c: WriteOpts = {}): Promise<TxResult & { terms?: SignedTerms }> {
      const p = typeof a === "string" ? { shipmentId: a, amount: b as Amount } : a;
      const o = typeof a === "string" ? c : ((b as WriteOpts) ?? {});
      const amount = toUnits(p.amount);
      const me = walletAddress(o);
      const signed = p.terms ? ("termsHash" in p.terms ? p.terms : await finance.signTerms({ shipmentId: p.shipmentId, lender: me, amount }, p.terms)) : undefined;
      const allowance = await read<bigint>(A.tUSD8, tusd8Abi, "allowance", [me, A.finance]);
      if (allowance < amount) await send(prep(A.tUSD8, tusd8Abi, "approve", [A.finance, amount]), o);
      return { ...(await send(finance.prepareContribute(p.shipmentId, amount, signed?.termsHash), o)), terms: signed };
    },
    prepareWithdrawExpired: (shipmentId: Hex): PreparedTx => prep(A.finance, onceFinanceAbi, "withdrawExpired", [shipmentId]),
    withdrawExpired: (shipmentId: Hex, o?: WriteOpts): Promise<TxResult> => send(prep(A.finance, onceFinanceAbi, "withdrawExpired", [shipmentId]), o),
  };

  // ------------------------------------------------------------------ settlement
  const feeBps = () => read<bigint>(A.settlement, onceSettlementAbi, "feeBps");
  const settlement = {
    feeBps,
    escrowOf: (shipmentId: Hex) => read<bigint>(A.settlement, onceSettlementAbi, "escrowOf", [shipmentId]),
    nonce: (p: { shipmentId: Hex; version: number; payer: Address; amount: bigint; attemptId: Hex }) =>
      authorizationNonce({ chainId, settlement: A.settlement, ...p }),
    /** Carrier signs a Delivery confirmation (ECDSA, EIP-712). */
    async signDelivery(shipmentId: Hex, sigDeadline: bigint, o: WriteOpts = {}) {
      const w = o.wallet ?? cfg.wallet;
      if (!w?.account) throw new Error("carrier wallet required");
      const { version } = await documents.get(shipmentId);
      return w.signTypedData({
        account: w.account, domain: settlementDomain(chainId, A.settlement), types: deliveryTypes, primaryType: "Delivery",
        message: { shipmentId, version, sigDeadline },
      });
    },
    deliveryDigest: (shipmentId: Hex, version: number, sigDeadline: bigint) => deliveryDigest(chainId, A.settlement, { shipmentId, version, sigDeadline }),
    prepareConfirmDelivery: (shipmentId: Hex, sigDeadline: bigint, carrierSignature: Hex) =>
      prep(A.settlement, onceSettlementAbi, "confirmDelivery", [shipmentId, sigDeadline, carrierSignature]),
    async confirmDelivery(shipmentId: Hex, o: WriteOpts & { sigDeadline?: bigint } = {}) {
      const sigDeadline = o.sigDeadline ?? (await now()) + 3600n;
      return send(settlement.prepareConfirmDelivery(shipmentId, sigDeadline, await settlement.signDelivery(shipmentId, sigDeadline, o)), o);
    },
    /** Importer signs an EIP-3009 authorization for this shipment (reads version/amount from chain). */
    async authorize(p: { shipmentId: Hex; attemptId?: Hex; validBefore?: bigint; kind?: SignedAuthorization["kind"] }, o: WriteOpts = {}) {
      const w = o.wallet ?? cfg.wallet;
      if (!w) throw new Error("importer wallet required");
      const s = await documents.get(p.shipmentId);
      return signAuthorization({
        wallet: w, kind: p.kind, chainId, token: A.tUSD8, settlement: A.settlement, shipmentId: p.shipmentId,
        version: s.version, amount: s.amount, attemptId: p.attemptId ?? keccak256(stringToBytes(`${p.shipmentId}:${Date.now()}`)),
        validBefore: p.validBefore ?? (await now()) + 3600n,
      });
    },
    prepareSettle: (a: SignedAuthorization) =>
      prep(A.settlement, onceSettlementAbi, "settle", [a.binding.shipmentId, a.binding.attemptId, BigInt(a.validAfter), BigInt(a.validBefore), a.v, a.r, a.s]),
    settle: (a: SignedAuthorization, o?: WriteOpts) => send(settlement.prepareSettle(a), o),
    prepareDeposit: (a: SignedAuthorization) =>
      prep(A.settlement, onceSettlementAbi, "deposit", [a.binding.shipmentId, a.binding.attemptId, BigInt(a.validAfter), BigInt(a.validBefore), a.v, a.r, a.s]),
    deposit: (a: SignedAuthorization, o?: WriteOpts) => send(settlement.prepareDeposit(a), o),
    prepareRelease: (shipmentId: Hex) => prep(A.settlement, onceSettlementAbi, "release", [shipmentId]),
    release: (shipmentId: Hex, o?: WriteOpts) => send(settlement.prepareRelease(shipmentId), o),
    /** Quote the waterfall for a payment (default: the obligation amount): fee, each lender, exporter. */
    quote: (shipmentId: Hex, amount?: Amount) => settlement.previewWaterfall(shipmentId, amount === undefined ? undefined : toUnits(amount)),
    /**
     * Relay a signed authorization and return the settlement receipt. Uses `relayUrl` (the ONCE relayer API)
     * if configured, else sends with the given/default wallet (anyone can relay; the payee is fixed by the contract).
     */
    async relay(a: SignedAuthorization, o: WriteOpts & { relayUrl?: string } = {}): Promise<OnceReceipt> {
      const url = o.relayUrl ?? cfg.relayUrl;
      const hash = url ? (await offline.relay(url, a)).hash : (await (a.kind === "once.deposit.v1" ? settlement.deposit(a, o) : settlement.settle(a, o))).hash;
      if (url) await pc.waitForTransactionReceipt({ hash });
      return a.kind === "once.deposit.v1" ? ({ shipmentId: a.binding.shipmentId, txHash: hash, blockNumber: 0n, amountIn: BigInt(a.value), via: "Deposited", distributions: [], controlTo: null } as OnceReceipt) : receipts.fromTx(hash);
    },
    /** Waterfall preview computed locally from on-chain state. */
    async previewWaterfall(shipmentId: Hex, amount?: bigint) {
      const [s, c, fee] = await Promise.all([documents.get(shipmentId), finance.claim(shipmentId), feeBps()]);
      const contributions = c.funded ? await finance.contributions(shipmentId) : [];
      return previewWaterfall({ amount: amount ?? s.amount, feeBps: fee, claim: c.funded ? { target: c.target, repayment: c.repayment, contributions } : undefined });
    },
  };

  // ------------------------------------------------------------------ refunds
  const refunds = {
    failureDigest: (shipmentId: Hex, version: number, sigDeadline: bigint): Hex => failureDigest(chainId, A.settlement, { shipmentId, version, sigDeadline }),
    /** Independent verifier attests failure with ML-DSA. */
    async attestFailure(shipmentId: Hex, verifier: PqSigner, sigDeadline?: bigint): Promise<RefundParams> {
      const dl = sigDeadline ?? (await now()) + 3600n;
      const { version } = await documents.get(shipmentId);
      return { shipmentId, sigDeadline: dl, verifierPublicKey: verifier.publicKey, verifierSignature: await verifier.sign(failureDigest(chainId, A.settlement, { shipmentId, version, sigDeadline: dl })) };
    },
    prepareRefund: (a: RefundParams): PreparedTx =>
      prep(A.settlement, onceSettlementAbi, "refund", [a.shipmentId, a.sigDeadline, a.verifierPublicKey, a.verifierSignature]),
    refund: (a: RefundParams, o?: WriteOpts): Promise<TxResult> =>
      send(prep(A.settlement, onceSettlementAbi, "refund", [a.shipmentId, a.sigDeadline, a.verifierPublicKey, a.verifierSignature]), o),
    /** Can this obligation be refunded now, and how? */
    async checkEligibility(shipmentId: Hex) {
      const [s, escrow] = await Promise.all([documents.get(shipmentId), settlement.escrowOf(shipmentId)]);
      const t = await now();
      const stateOk = s.stateName === "Registered" || s.stateName === "FinancingExpired";
      const reason = !stateOk ? `not refundable in state ${s.stateName} (financed obligations go to dispute)` : escrow === 0n ? "nothing escrowed" : null;
      const afterDeadline = t > s.verifyDeadline;
      return { shipmentId, eligible: reason === null, reason, escrow, needs: afterDeadline ? ("nothing (verify deadline passed)" as const) : ("verifier ML-DSA-65 failure attestation" as const), verifyDeadline: s.verifyDeadline };
    },
    /** Execute a refund: with the verifier's attestation, or after the verify deadline if none is given. */
    execute: (a: RefundParams | Hex, o?: WriteOpts): Promise<TxResult> => (typeof a === "string" ? refunds.refundAfterDeadline(a, o) : refunds.refund(a, o)),
    /** Refund after verifyDeadline (no attestation needed). */
    refundAfterDeadline: (shipmentId: Hex, o?: WriteOpts): Promise<TxResult> =>
      send(prep(A.settlement, onceSettlementAbi, "refund", [shipmentId, 0n, "0x", "0x"]), o),
  };

  // ------------------------------------------------------------------ obligations (aggregate view + disputes)
  const obligations = {
    /** An obligation is created when the carrier's signed BL is registered (same as documents.register). */
    create: (d: SignedDocument, ciphertextHash?: Hex, o?: WriteOpts) => documents.register(d, ciphertextHash, o),
    inspect: (shipmentId: Hex) => obligations.get(shipmentId),
    /** Cancel an obligation that never had a financing claim (exporter only). Financed obligations cannot be cancelled. */
    prepareCancel: (shipmentId: Hex) => prep(A.settlement, onceSettlementAbi, "cancel", [shipmentId]),
    cancel: (shipmentId: Hex, o?: WriteOpts) => send(obligations.prepareCancel(shipmentId), o),
    async get(shipmentId: Hex) {
      const [shipment, claim, escrow] = await Promise.all([documents.get(shipmentId), finance.claim(shipmentId), settlement.escrowOf(shipmentId)]);
      if (shipment.state === 0) return { shipmentId, exists: false as const };
      const [contributions, controller] = await Promise.all([finance.contributions(shipmentId), documents.controllerOf(shipmentId)]);
      let waterfall: Awaited<ReturnType<typeof settlement.previewWaterfall>> | null = null;
      try {
        waterfall = await settlement.previewWaterfall(shipmentId);
      } catch {
        waterfall = null;
      }
      return { shipmentId, exists: true as const, shipment, claim, contributions, escrow, controller, waterfall };
    },
    /**
     * Public check of one obligation, by id or by carrier + BL number (normalized). Every field is a fresh chain read.
     * `recipe`: "refunds" when the state is Refunded, else "trade-finance".
     */
    async verify(q: Hex | { carrierId: Hex; bl: string }) {
      const id = typeof q === "string" ? q : documents.shipmentId(q.carrierId, q.bl);
      const blk = await pc.getBlock({ blockTag: "latest" });
      const at = { lastVerifiedBlock: blk.number, lastVerifiedAt: new Date(Number(blk.timestamp) * 1000).toISOString() };
      // Every recipe returns the described field set. Fields a recipe has no equivalent for are null (no carrier, no
      // document); recipe-specific data is under `details`.
      const std = (x: { recipe: "metered" | "shared-purchasing" | "milestones"; state: string; version: number | null; claimExists: boolean; raised: bigint; target: bigint; expiry: bigint; payeeIdentity: Hex; details: Record<string, unknown> }) =>
        Promise.all([identities.isFrozen(x.payeeIdentity), identities.resolve(x.payeeIdentity)]).then(([frozen, p]) => ({
          id, exists: true as const, recipe: x.recipe, state: x.state, carrierId: null, version: x.version, documentHash: null,
          claimExists: x.claimExists, raised: x.raised, target: x.target, expiry: x.expiry, exporterIdentityFrozen: frozen, controller: p.payout, ...at, details: x.details,
        }));
      if (A.metered) {
        const m = await metered.inspect(id);
        if (m.exists) return std({ recipe: "metered", state: m.closed ? "Closed" : "Open", version: null, claimExists: false, raised: m.amount, target: m.amount,
          expiry: m.startTime + m.duration, payeeIdentity: m.sellerIdentity, details: { payer: m.payer, sellerIdentity: m.sellerIdentity, startTime: m.startTime, duration: m.duration, amount: m.amount } });
      }
      if (A.metered) {
        const t = await metered.inspectTicks(id);
        if (t.exists) return std({ recipe: "metered", state: t.closed ? "Closed" : t.halted ? "Halted" : "Open", version: 1, claimExists: false, raised: t.tickAmount * BigInt(t.ticks),
          target: t.tickAmount * BigInt(t.ticks), expiry: t.openedAt + BigInt(t.ticks) * t.tickDeadline, payeeIdentity: t.sellerIdentity,
          details: { mode: "verified-tick", payer: t.payer, sellerIdentity: t.sellerIdentity, tickAmount: t.tickAmount, ticks: t.ticks, released: t.released, halted: t.halted, tickDeadline: t.tickDeadline, verifierPkHash: t.verifierPkHash } });
      }
      if (A.purchases) {
        const p = await purchases.inspect(id);
        if (p.exists) return std({ recipe: "shared-purchasing", state: p.stateName, version: null, claimExists: true, raised: p.raised, target: p.target, expiry: p.expiry,
          payeeIdentity: p.sellerIdentity, details: { sellerIdentity: p.sellerIdentity, confirmer: p.confirmer, deliverBy: p.deliverBy, maxFunders: p.maxFunders, funders: p.contributions } });
      }
      if (A.milestones) {
        const m = await milestones.inspect(id);
        if (m.exists) return std({ recipe: "milestones", state: m.closed ? "Closed" : "Open", version: 1, claimExists: false, raised: m.total, target: m.total, expiry: m.finalDeadline,
          payeeIdentity: m.payeeIdentity, details: { payer: m.payer, payeeIdentity: m.payeeIdentity, released: m.released, milestones: m.milestones } });
      }
      const [s, claim] = await Promise.all([documents.get(id), finance.claim(id)]);
      if (s.state === 0) return { id, exists: false as const, lastVerifiedBlock: blk.number, lastVerifiedAt: new Date(Number(blk.timestamp) * 1000).toISOString() };
      const [frozen, controller] = await Promise.all([identities.isFrozen(s.exporterIdentity), documents.controllerOf(id)]);
      return {
        id, exists: true as const,
        recipe: (s.stateName === "Refunded" ? "refunds" : "trade-finance") as "refunds" | "trade-finance",
        state: s.stateName, carrierId: s.carrierId, version: s.version, documentHash: s.documentHash,
        claimExists: claim.exists, raised: claim.raised, target: claim.target, expiry: claim.expiry,
        exporterIdentityFrozen: frozen, controller,
        lastVerifiedBlock: blk.number, lastVerifiedAt: new Date(Number(blk.timestamp) * 1000).toISOString(),
      };
    },
    prepareOpenDispute: (shipmentId: Hex) => prep(A.settlement, onceSettlementAbi, "openDispute", [shipmentId]),
    openDispute: (shipmentId: Hex, o?: WriteOpts) => send(obligations.prepareOpenDispute(shipmentId), o),
    prepareResolveDispute: (shipmentId: Hex, delivered: boolean) => prep(A.settlement, onceSettlementAbi, "resolveDispute", [shipmentId, delivered]),
    resolveDispute: (shipmentId: Hex, delivered: boolean, o?: WriteOpts) => send(obligations.prepareResolveDispute(shipmentId, delivered), o),
  };

  // ------------------------------------------------------------------ metered (recipe 3: time-metered escrow)
  const M = () => { if (!A.metered) throw new Error("OnceMetered is not deployed on this network"); return A.metered; };
  type SignedOpen = { id: Hex; payer: Address; sellerIdentity: Hex; duration: bigint; amount: bigint; auth: { validAfter: bigint; validBefore: bigint; v: number; r: Hex; s: Hex } };
  type SignedTicks = { id: Hex; payer: Address; sellerIdentity: Hex; tickAmount: bigint; ticks: number; tickDeadline: bigint; verifierPkHash: Hex; auth: { validAfter: bigint; validBefore: bigint; v: number; r: Hex; s: Hex } };
  const metered = {
    async inspect(id: Hex): Promise<{ id: Hex; exists: boolean; payer: Address; sellerIdentity: Hex; startTime: bigint; duration: bigint; amount: bigint; closed: boolean }> {
      const s = await read<{ payer: Address; sellerIdentity: Hex; startTime: bigint; duration: bigint; amount: bigint; closed: boolean }>(M(), onceMeteredAbi, "sessionOf", [id]);
      return { id, exists: s.payer !== "0x0000000000000000000000000000000000000000", ...s };
    },
    /** The payer signs ONE EIP-3009 receiveWithAuthorization (to = OnceMetered); no gas, no RPC beyond the nonce read. */
    async signOpen(p: { id: Hex; sellerIdentity: Hex; duration: bigint; amount: Amount; wallet: WalletClient; validBefore?: bigint }): Promise<SignedOpen> {
      const amount = toUnits(p.amount);
      const payer = p.wallet.account!.address;
      const nonce = await read<Hex>(M(), onceMeteredAbi, "authorizationNonce", [p.id, payer, p.sellerIdentity, p.duration, amount]);
      const validBefore = p.validBefore ?? (await now()) + 3600n;
      const sig = await p.wallet.signTypedData({
        account: p.wallet.account!, domain: { name: "tUSD8", version: "2", chainId, verifyingContract: A.tUSD8 },
        types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
        primaryType: "ReceiveWithAuthorization", message: { from: payer, to: M(), value: amount, validAfter: 0n, validBefore, nonce },
      });
      const { v, r, s } = parseSignature(sig);
      return { id: p.id, payer, sellerIdentity: p.sellerIdentity, duration: p.duration, amount, auth: { validAfter: 0n, validBefore, v: Number(v), r, s } };
    },
    prepareOpen: (o: SignedOpen) => prep(M(), onceMeteredAbi, "open", [o.id, o.payer, o.sellerIdentity, o.duration, o.amount, o.auth]),
    open: (o: SignedOpen, w?: WriteOpts) => send(metered.prepareOpen(o), w),
    prepareStop: (id: Hex) => prep(M(), onceMeteredAbi, "stop", [id]),
    stop: (id: Hex, w?: WriteOpts) => send(metered.prepareStop(id), w),
    prepareRelease: (id: Hex) => prep(M(), onceMeteredAbi, "release", [id]),
    release: (id: Hex, w?: WriteOpts) => send(metered.prepareRelease(id), w),
    // ---- verified-tick mode
    async inspectTicks(id: Hex): Promise<{ id: Hex; exists: boolean; payer: Address; sellerIdentity: Hex; tickAmount: bigint; ticks: number; released: number; halted: boolean; closed: boolean; openedAt: bigint; tickDeadline: bigint; verifierPkHash: Hex }> {
      const t = await read<{ payer: Address; sellerIdentity: Hex; tickAmount: bigint; ticks: number; released: number; halted: boolean; closed: boolean; openedAt: bigint; tickDeadline: bigint; verifierPkHash: Hex }>(M(), onceMeteredAbi, "tickSessionOf", [id]);
      return { id, exists: t.payer !== "0x0000000000000000000000000000000000000000", ...t };
    },
    /** The payer signs ONE authorization for ticks × tickAmount (to = OnceMetered). tickDeadline = seconds allowed per tick. */
    async signOpenTicks(p: { id: Hex; sellerIdentity: Hex; tickAmount: Amount; ticks: number; tickDeadline: bigint; verifierPkHash: Hex; wallet: WalletClient; validBefore?: bigint }): Promise<SignedTicks> {
      const tickAmount = toUnits(p.tickAmount);
      const payer = p.wallet.account!.address;
      const nonce = await read<Hex>(M(), onceMeteredAbi, "tickAuthorizationNonce", [p.id, payer, p.sellerIdentity, tickAmount, p.ticks, p.tickDeadline, p.verifierPkHash]);
      const validBefore = p.validBefore ?? (await now()) + 3600n;
      const sig = await p.wallet.signTypedData({
        account: p.wallet.account!, domain: { name: "tUSD8", version: "2", chainId, verifyingContract: A.tUSD8 },
        types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
        primaryType: "ReceiveWithAuthorization", message: { from: payer, to: M(), value: tickAmount * BigInt(p.ticks), validAfter: 0n, validBefore, nonce },
      });
      const { v, r, s } = parseSignature(sig);
      return { id: p.id, payer, sellerIdentity: p.sellerIdentity, tickAmount, ticks: p.ticks, tickDeadline: p.tickDeadline, verifierPkHash: p.verifierPkHash, auth: { validAfter: 0n, validBefore, v: Number(v), r, s } };
    },
    prepareOpenTicks: (o: SignedTicks) => prep(M(), onceMeteredAbi, "openTicks", [o.id, o.payer, o.sellerIdentity, o.tickAmount, o.ticks, o.tickDeadline, o.verifierPkHash, o.auth]),
    openTicks: (o: SignedTicks, w?: WriteOpts) => send(metered.prepareOpenTicks(o), w),
    /** EIP-712 digest the verifier ML-DSA-signs: Tick (accept) or TickFail (fail). */
    tickDigest: (id: Hex, index: number, sigDeadline: bigint, fail = false) => read<Hex>(M(), onceMeteredAbi, fail ? "tickFailDigest" : "tickDigest", [id, index, sigDeadline]),
    prepareReleaseTick: (p: { id: Hex; index: number; sigDeadline: bigint; verifierPk: Hex; verifierSig: Hex }) =>
      prep(M(), onceMeteredAbi, "releaseTick", [p.id, p.index, p.sigDeadline, p.verifierPk, p.verifierSig]),
    releaseTick: (p: { id: Hex; index: number; sigDeadline: bigint; verifierPk: Hex; verifierSig: Hex }, w?: WriteOpts) => send(metered.prepareReleaseTick(p), { gas: 6_000_000n, ...w }),
    prepareHalt: (p: { id: Hex; index: number; sigDeadline: bigint; verifierPk: Hex; verifierSig: Hex }) =>
      prep(M(), onceMeteredAbi, "halt", [p.id, p.index, p.sigDeadline, p.verifierPk, p.verifierSig]),
    halt: (p: { id: Hex; index: number; sigDeadline: bigint; verifierPk: Hex; verifierSig: Hex }, w?: WriteOpts) => send(metered.prepareHalt(p), { gas: 6_000_000n, ...w }),
    prepareRefundRemaining: (id: Hex) => prep(M(), onceMeteredAbi, "refundRemaining", [id]),
    refundRemaining: (id: Hex, w?: WriteOpts) => send(metered.prepareRefundRemaining(id), w),
  };

  // shared EIP-3009 signing for recipe contracts (to = the recipe contract; nonce read from it)
  type Auth3009 = { validAfter: bigint; validBefore: bigint; v: number; r: Hex; s: Hex };
  async function sign3009(wallet: WalletClient, to: Address, value: bigint, nonce: Hex, validBefore?: bigint): Promise<Auth3009> {
    const vb = validBefore ?? (await now()) + 3600n;
    const sig = await wallet.signTypedData({
      account: wallet.account!, domain: { name: "tUSD8", version: "2", chainId, verifyingContract: A.tUSD8 },
      types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
      primaryType: "ReceiveWithAuthorization", message: { from: wallet.account!.address, to, value, validAfter: 0n, validBefore: vb, nonce },
    });
    const { v, r, s } = parseSignature(sig);
    return { validAfter: 0n, validBefore: vb, v: Number(v), r, s };
  }

  // ------------------------------------------------------------------ purchases (recipe 4: shared purchasing)
  const P = () => { if (!A.purchases) throw new Error("OncePurchases is not deployed on this network"); return A.purchases; };
  const PURCHASE_STATES = ["None", "Open", "Funded", "Paid", "Refunded"] as const;
  type SignedContribution = { id: Hex; funder: Address; amount: bigint; attemptId: Hex; auth: Auth3009 };
  const purchases = {
    /** Open a shared purchase; the caller becomes the confirmer. Defaults: delivery window 1 day after expiry, 10 funders. */
    prepareOpen: (p: { sellerIdentity: Hex; target: Amount; expiry: bigint; deliverBy?: bigint; maxFunders?: number }) =>
      prep(P(), oncePurchasesAbi, "open", [p.sellerIdentity, toUnits(p.target), p.expiry, p.deliverBy ?? p.expiry + 86_400n, p.maxFunders ?? 10]),
    async open(p: { sellerIdentity: Hex; target: Amount; expiry: bigint; deliverBy?: bigint; maxFunders?: number }, o?: WriteOpts) {
      const r = await send(purchases.prepareOpen(p), o);
      const ev = parseEventLogs({ abi: oncePurchasesAbi, logs: r.receipt.logs, eventName: "PurchaseOpened" })[0];
      return { ...r, id: (ev as unknown as { args: { id: Hex } }).args.id };
    },
    /** The funder signs ONE EIP-3009 authorization (no gas); anyone relays it with contribute(). */
    async signContribution(p: { id: Hex; amount: Amount; wallet: WalletClient; attemptId?: Hex }): Promise<SignedContribution> {
      const amount = toUnits(p.amount), funder = p.wallet.account!.address;
      const attemptId = p.attemptId ?? keccak256(stringToBytes(`${p.id}:${funder}:${Date.now()}`));
      const nonce = await read<Hex>(P(), oncePurchasesAbi, "authorizationNonce", [p.id, funder, amount, attemptId]);
      return { id: p.id, funder, amount, attemptId, auth: await sign3009(p.wallet, P(), amount, nonce) };
    },
    prepareContribute: (c: SignedContribution) => prep(P(), oncePurchasesAbi, "contribute", [c.id, c.funder, c.amount, c.attemptId, c.auth]),
    contribute: (c: SignedContribution, o?: WriteOpts) => send(purchases.prepareContribute(c), o),
    prepareConfirm: (id: Hex) => prep(P(), oncePurchasesAbi, "confirm", [id]),
    confirm: (id: Hex, o?: WriteOpts) => send(purchases.prepareConfirm(id), o),
    /** Refund every funder: missed target after expiry, or no delivery by deliverBy. The confirmer reports a failure with fail(). */
    prepareRefund: (id: Hex) => prep(P(), oncePurchasesAbi, "refund", [id]),
    refund: (id: Hex, o?: WriteOpts) => send(purchases.prepareRefund(id), o),
    prepareFail: (id: Hex) => prep(P(), oncePurchasesAbi, "failVerification", [id]),
    fail: (id: Hex, o?: WriteOpts) => send(purchases.prepareFail(id), o),
    async inspect(id: Hex) {
      const p = await read<{ confirmer: Address; sellerIdentity: Hex; target: bigint; raised: bigint; expiry: bigint; deliverBy: bigint; maxFunders: number; state: number }>(P(), oncePurchasesAbi, "purchaseOf", [id]);
      const fs = p.state === 0 ? [] : await read<Address[]>(P(), oncePurchasesAbi, "fundersOf", [id]);
      const contributions = await Promise.all(fs.map(async (f) => ({ funder: f, amount: await read<bigint>(P(), oncePurchasesAbi, "contributionOf", [id, f]) })));
      return { id, exists: p.state !== 0, ...p, stateName: PURCHASE_STATES[p.state], contributions };
    },
  };

  // ------------------------------------------------------------------ milestones (recipe 5: milestone payments)
  const MS = () => { if (!A.milestones) throw new Error("OnceMilestones is not deployed on this network"); return A.milestones; };
  type SignedMilestones = { id: Hex; payer: Address; payeeIdentity: Hex; amounts: bigint[]; verifierPkHashes: Hex[]; finalDeadline: bigint; auth: Auth3009 };
  const milestones = {
    /** The payer escrows the full price with ONE EIP-3009 signature; anyone relays open(). */
    async sign(p: { id: Hex; payeeIdentity: Hex; milestones: { amount: Amount; verifierPkHash: Hex }[]; finalDeadline: bigint; wallet: WalletClient }): Promise<SignedMilestones> {
      const amounts = p.milestones.map((m) => toUnits(m.amount)), vks = p.milestones.map((m) => m.verifierPkHash), payer = p.wallet.account!.address;
      const nonce = await read<Hex>(MS(), onceMilestonesAbi, "authorizationNonce", [p.id, payer, p.payeeIdentity, amounts, vks, p.finalDeadline]);
      const total = amounts.reduce((a, b) => a + b, 0n);
      return { id: p.id, payer, payeeIdentity: p.payeeIdentity, amounts, verifierPkHashes: vks, finalDeadline: p.finalDeadline, auth: await sign3009(p.wallet, MS(), total, nonce) };
    },
    prepareOpen: (m: SignedMilestones) => prep(MS(), onceMilestonesAbi, "open", [m.id, m.payer, m.payeeIdentity, m.amounts, m.verifierPkHashes, m.finalDeadline, m.auth]),
    open: (m: SignedMilestones, o?: WriteOpts) => send(milestones.prepareOpen(m), o),
    digest: (id: Hex, index: number, sigDeadline: bigint) => read<Hex>(MS(), onceMilestonesAbi, "milestoneDigest", [id, BigInt(index), sigDeadline]),
    /** The verifier attests completion: ML-DSA-65 over Milestone(id, index, version, sigDeadline). */
    async attest(id: Hex, index: number, verifier: PqSigner, sigDeadline?: bigint) {
      const dl = sigDeadline ?? (await now()) + 3600n;
      return { id, index, sigDeadline: dl, verifierPublicKey: verifier.publicKey, verifierSignature: await verifier.sign(await milestones.digest(id, index, dl)) };
    },
    prepareRelease: (a: { id: Hex; index: number; sigDeadline: bigint; verifierPublicKey: Hex; verifierSignature: Hex }) =>
      prep(MS(), onceMilestonesAbi, "release", [a.id, BigInt(a.index), a.sigDeadline, a.verifierPublicKey, a.verifierSignature]),
    release: (a: { id: Hex; index: number; sigDeadline: bigint; verifierPublicKey: Hex; verifierSignature: Hex }, o?: WriteOpts) => send(milestones.prepareRelease(a), { gas: 6_000_000n, ...o }),
    prepareRefundRemaining: (id: Hex) => prep(MS(), onceMilestonesAbi, "refundRemaining", [id]),
    refundRemaining: (id: Hex, o?: WriteOpts) => send(milestones.prepareRefundRemaining(id), o),
    async inspect(id: Hex) {
      const [o, ms] = await Promise.all([
        read<{ payer: Address; payeeIdentity: Hex; total: bigint; released: bigint; finalDeadline: bigint; closed: boolean }>(MS(), onceMilestonesAbi, "obligationOf", [id]),
        read<{ amount: bigint; verifierPkHash: Hex; released: boolean }[]>(MS(), onceMilestonesAbi, "milestonesOf", [id]),
      ]);
      return { id, exists: o.payer !== "0x0000000000000000000000000000000000000000", ...o, milestones: ms };
    },
  };

  // ------------------------------------------------------------------ receipts
  const KINDS = ["Lender", "FeeReserve", "Exporter"] as const;
  const receipts = {
    /** Decode the settlement receipt of a tx (Settled/Released, Distribution×n, ControlTransferred). */
    async fromTx(txHash: Hex): Promise<OnceReceipt> {
      const r = await pc.getTransactionReceipt({ hash: txHash });
      const logs = parseEventLogs({ abi: onceSettlementAbi, logs: r.logs.filter((l) => l.address.toLowerCase() === A.settlement.toLowerCase()) });
      const settled = logs.find((l) => l.eventName === "Settled" || l.eventName === "Released");
      if (!settled) throw new Error("not a ONCE settlement transaction");
      const args = settled.args as { shipmentId: Hex; amount: bigint };
      const distributions: OnceDistribution[] = logs
        .filter((l) => l.eventName === "Distribution")
        .map((l) => {
          const a = l.args as { index: bigint; recipient: Address; amount: bigint; kind: number };
          return { index: a.index, recipient: a.recipient, amount: a.amount, kind: KINDS[a.kind], logIndex: l.logIndex };
        });
      const ct = logs.find((l) => l.eventName === "ControlTransferred");
      return {
        shipmentId: args.shipmentId, txHash, blockNumber: r.blockNumber, amountIn: args.amount, via: settled.eventName,
        distributions, controlTo: ct ? (ct.args as { importer: Address }).importer : null,
      };
    },
    /**
     * Receipt for a metered, shared-purchasing or milestone obligation: every payout and refund event the recipe contract
     * emitted for this id (all transactions, scanned in ≤1,000-block windows). txHash/blockNumber = the last payout tx.
     * For shared purchasing, `funders` lists each co-buyer's contribution, so every funder can hold the receipt.
     */
    async forRecipe(id: Hex, recipe: "metered" | "shared-purchasing" | "milestones") {
      const address = recipe === "metered" ? A.metered : recipe === "shared-purchasing" ? A.purchases : A.milestones;
      if (!address) throw new Error(`${recipe} is not deployed on this network`);
      const abi = (recipe === "metered" ? onceMeteredAbi : recipe === "shared-purchasing" ? oncePurchasesAbi : onceMilestonesAbi) as Abi;
      const latest = await pc.getBlockNumber({ cacheTime: 0 });
      const raw: Log[] = [];
      for (let from = startBlock; from <= latest; from += 1000n) {
        const to = from + 999n > latest ? latest : from + 999n;
        raw.push(...((await pc.request({ method: "eth_getLogs", params: [{ address, topics: [null, id], fromBlock: toHex(from), toBlock: toHex(to) }] } as never)) as Log[]));
      }
      const logs = parseEventLogs({ abi, logs: raw.map((l) => ({ ...l, blockNumber: BigInt(l.blockNumber as unknown as string), logIndex: Number(l.logIndex) })) as never }) as unknown as { eventName: string; args: Record<string, unknown>; transactionHash: Hex; blockNumber: bigint }[];
      const distributions: { index: number; recipient: Address; amount: bigint; kind: string }[] = [];
      const funders: { funder: Address; amount: bigint }[] = [];
      let last: { transactionHash: Hex; blockNumber: bigint } | null = null;
      const payeeKind = recipe === "milestones" ? "Payee" : "Seller";
      for (const l of logs) {
        const a = l.args;
        if (l.eventName === "Distribution") { distributions.push({ index: distributions.length, recipient: a.recipient as Address, amount: a.amount as bigint, kind: Number(a.kind) === 1 ? "FeeReserve" : payeeKind }); last = l; }
        else if (l.eventName === "Refunded") { distributions.push({ index: distributions.length, recipient: (a.funder ?? a.payer) as Address, amount: a.amount as bigint, kind: "Refund" }); last = l; }
        else if (l.eventName === "Contributed") funders.push({ funder: a.funder as Address, amount: a.amount as bigint });
        else if (l.eventName === "SessionClosed") {
          const s = await metered.inspect(id);
          distributions.push({ index: 0, recipient: await read<Address>(address, onceMeteredAbi, "feeReserve", []), amount: a.fee as bigint, kind: "FeeReserve" });
          distributions.push({ index: 1, recipient: a.sellerPayout as Address, amount: a.seller as bigint, kind: "Seller" });
          distributions.push({ index: 2, recipient: s.payer, amount: a.refund as bigint, kind: "Refund" });
          last = l;
        }
      }
      if (!last) return null;
      return { shipmentId: id, recipe, txHash: last.transactionHash, blockNumber: last.blockNumber, distributions, controlTo: null, ...(recipe === "shared-purchasing" ? { funders } : {}) };
    },
    /** Find the settlement tx for a shipment by scanning ≤1,000-block windows from startBlock. */
    async find(shipmentId: Hex, o: { fromBlock?: bigint; maxWindows?: number } = {}): Promise<OnceReceipt | null> {
      const latest = await pc.getBlockNumber({ cacheTime: 0 });
      let from = o.fromBlock ?? startBlock;
      const events = onceSettlementAbi.filter((x) => x.type === "event" && (x.name === "Settled" || x.name === "Released"));
      for (let i = 0; from <= latest && i < (o.maxWindows ?? 500); i++) {
        const to = from + 999n > latest ? latest : from + 999n;
        // one query per event: viem only applies indexed-arg filters with a single `event`
        const logs = (
          await Promise.all(events.map((event) => pc.getLogs({ address: A.settlement, event: event as never, args: { shipmentId } as never, fromBlock: from, toBlock: to })))
        ).flat() as unknown as { transactionHash: Hex }[];
        if (logs.length) return receipts.fromTx(logs[0].transactionHash);
        from = to + 1n;
      }
      return null;
    },
    /** Re-check a receipt against the chain; optionally verify an attestor's ML-DSA signature over it. */
    async verify(r: OnceReceipt, attestation?: { publicKey: Hex; signature: Hex; expectedPkHash?: Hex }): Promise<{ onchainMatch: boolean; pqValid?: boolean }> {
      const fresh = await receipts.fromTx(r.txHash);
      const onchainMatch = canonicalJson(receiptJson(fresh)) === canonicalJson(receiptJson(r));
      let pqValid: boolean | undefined;
      if (attestation) {
        const keyOk = !attestation.expectedPkHash || keccak256(attestation.publicKey) === attestation.expectedPkHash;
        pqValid = keyOk && mldsaVerify(attestation.publicKey, receiptDigest(r), attestation.signature);
      }
      return { onchainMatch, pqValid };
    },
    /** The settlement receipt of a shipment (scans events from the deployment block). */
    retrieve: (shipmentId: Hex, o?: { fromBlock?: bigint; maxWindows?: number }) => receipts.find(shipmentId, o),
    /** Canonical JSON export of a receipt (what the attestor signs), optionally with its attestation. */
    export: (r: OnceReceipt, attestation?: unknown) => canonicalJson(attestation ? { receipt: receiptJson(r), attestation } : receiptJson(r)),
    json: (r: OnceReceipt) => receiptJson(r),
    digest: (r: OnceReceipt): Hex => receiptDigest(r),
  };

  // ------------------------------------------------------------------ offline
  const offline = {
    status: OfflineStatus,
    /** Sign while off-line: all inputs supplied locally (no RPC). */
    /**
     * Importer signs while off-line (no RPC): an EIP-3009 authorization bound to one obligation.
     * Amount "1.00" or base units; version defaults to 1, validity to 1 hour from the device clock.
     */
    sign: (p: { shipmentId: Hex; amount: Amount; wallet?: WalletClient; version?: number; attemptId?: Hex; validAfter?: bigint; validBefore?: bigint; kind?: SignedAuthorization["kind"] }) => {
      const wallet = p.wallet ?? cfg.wallet;
      if (!wallet) throw new Error("importer wallet required");
      return signAuthorization({
        wallet, kind: p.kind, chainId, token: A.tUSD8, settlement: A.settlement, shipmentId: p.shipmentId, version: p.version ?? 1,
        amount: toUnits(p.amount), attemptId: p.attemptId ?? keccak256(stringToBytes(`${p.shipmentId}:${Date.now()}:${Math.random()}`)),
        validAfter: p.validAfter, validBefore: p.validBefore ?? BigInt(Math.floor(Date.now() / 1000) + 3600),
      });
    },
    encode: encodeFrames,
    decode: decodeFrames,
    decoder: () => new FrameDecoder(),
    /** Submit through a relayer REST API (POST /api/v1/obligations/settle) once back on-line. */
    async relay(apiBaseUrl: string, a: SignedAuthorization): Promise<{ hash: Hex; status: string }> {
      const res = await fetch(`${apiBaseUrl.replace(/\/$/, "")}/api/v1/obligations/settle`, {
        method: "POST", headers: { "content-type": "application/json" },
        // the described body: {shipmentId, attemptId, validAfter, validBefore, v, r, s} (+ function for an escrow deposit)
        body: JSON.stringify({ shipmentId: a.binding.shipmentId, attemptId: a.binding.attemptId, validAfter: String(a.validAfter), validBefore: String(a.validBefore), v: a.v, r: a.r, s: a.s, ...(a.kind === "once.deposit.v1" ? { function: "deposit" } : {}) }),
      });
      const body = (await res.json()) as { txHash?: Hex; status?: string; error?: string; message?: string };
      if (!res.ok || !body.txHash) throw new Error(body.message ?? body.error ?? `relay failed (${res.status})`);
      return { hash: body.txHash, status: body.status ?? "submitted" };
    },
  };

  return {
    chainId, addresses: A, publicClient: pc,
    documents, identities, obligations, finance, settlement, refunds, receipts, offline,
    crypto: {
      /** Veil: encrypt for permitted parties (X25519 + ML-KEM-768). */
      encrypt: veilEncrypt,
      decrypt: veilDecrypt,
      pqSign: (signer: PqSigner, message: Hex) => signer.sign(message),
      pqVerify: mldsaVerify,
      mldsaVerify,
    },
    metered,
    purchases,
    milestones,
    finality: { status: (txHash: Hex) => finalityStatus(pc, txHash), labels: FINALITY_LABELS },
    explainError,
  };
}

export type Once = ReturnType<typeof createOnce>;

function receiptJson(r: { shipmentId: Hex; txHash: Hex; blockNumber: bigint; amountIn: bigint; distributions: { index: bigint; recipient: Address; amount: bigint; kind: string }[]; controlTo: Address | null }) {
  return {
    shipmentId: r.shipmentId, txHash: r.txHash, blockNumber: r.blockNumber.toString(), amountIn: r.amountIn.toString(),
    distributions: r.distributions.map((d) => ({ index: d.index.toString(), recipient: d.recipient.toLowerCase(), amount: d.amount.toString(), kind: d.kind })),
    controlTo: r.controlTo?.toLowerCase() ?? null,
  };
}
function receiptDigest(r: Parameters<typeof receiptJson>[0]): Hex {
  return keccak256(stringToBytes(canonicalJson(receiptJson(r))));
}
