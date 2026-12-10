import {
  encodeFunctionData, parseEventLogs, recoverTypedDataAddress, toHex,
  type Address, type Hex, type PublicClient, type TransactionReceipt, type WalletClient,
} from "viem";
import { onceFinanceAbi, onceRegistryAbi, onceSettlementAbi, paymentIdentityAbi, tusd8Abi } from "./abi.ts";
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
import { keccak256, stringToBytes } from "viem";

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
}
export interface OnceConfig {
  chainId: number;
  addresses: OnceAddresses;
  publicClient: PublicClient;
  /** Default wallet for write methods; each call may override with `{ wallet }`. */
  wallet?: WalletClient;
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
export interface OpenClaimParams { shipmentId: Hex; target: bigint; repayment: bigint; expiry: bigint; maxContributors: number }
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
    async verify(d: SignedDocument, expect: { ecdsaSigner: Address; mldsaPkHash: Hex }) {
      const digest = documentDigest(chainId, A.registry, d.message);
      const signer = await recoverTypedDataAddress({
        domain: registryDomain(chainId, A.registry), types: documentTypes, primaryType: "Document", message: d.message, signature: d.ecdsaSignature,
      });
      const ecdsaOk = signer.toLowerCase() === expect.ecdsaSigner.toLowerCase();
      const keyOk = keccak256(d.pqPublicKey) === expect.mldsaPkHash;
      const pqOk = keyOk && mldsaVerify(d.pqPublicKey, digest, d.pqSignature);
      return { ecdsaOk, pqOk, digestOk: digest === d.digest, status: ecdsaOk && pqOk ? OfflineStatus.DocumentValid : "Document signature INVALID" };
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
      prep(A.finance, onceFinanceAbi, "openClaim", [p.shipmentId, p.target, p.repayment, p.expiry, p.maxContributors]),
    openClaim: (p: OpenClaimParams, o?: WriteOpts): Promise<TxResult> => send(finance.prepareOpenClaim(p), o),
    prepareApprove: (amount: bigint): PreparedTx => prep(A.tUSD8, tusd8Abi, "approve", [A.finance, amount]),
    approve: (amount: bigint, o?: WriteOpts): Promise<TxResult> => send(finance.prepareApprove(amount), o),
    prepareContribute: (shipmentId: Hex, amount: bigint): PreparedTx => prep(A.finance, onceFinanceAbi, "contribute", [shipmentId, amount]),
    /** Approves (if allowance is short) then contributes. */
    async contribute(shipmentId: Hex, amount: bigint, o: WriteOpts = {}): Promise<TxResult> {
      const me = walletAddress(o);
      const allowance = await read<bigint>(A.tUSD8, tusd8Abi, "allowance", [me, A.finance]);
      if (allowance < amount) await send(prep(A.tUSD8, tusd8Abi, "approve", [A.finance, amount]), o);
      return send(prep(A.finance, onceFinanceAbi, "contribute", [shipmentId, amount]), o);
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
    /** Refund after verifyDeadline (no attestation needed). */
    refundAfterDeadline: (shipmentId: Hex, o?: WriteOpts): Promise<TxResult> =>
      send(prep(A.settlement, onceSettlementAbi, "refund", [shipmentId, 0n, "0x", "0x"]), o),
  };

  // ------------------------------------------------------------------ obligations (aggregate view + disputes)
  const obligations = {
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
    prepareOpenDispute: (shipmentId: Hex) => prep(A.settlement, onceSettlementAbi, "openDispute", [shipmentId]),
    openDispute: (shipmentId: Hex, o?: WriteOpts) => send(obligations.prepareOpenDispute(shipmentId), o),
    prepareResolveDispute: (shipmentId: Hex, delivered: boolean) => prep(A.settlement, onceSettlementAbi, "resolveDispute", [shipmentId, delivered]),
    resolveDispute: (shipmentId: Hex, delivered: boolean, o?: WriteOpts) => send(obligations.prepareResolveDispute(shipmentId, delivered), o),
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
    json: (r: OnceReceipt) => receiptJson(r),
    digest: (r: OnceReceipt): Hex => receiptDigest(r),
  };

  // ------------------------------------------------------------------ offline
  const offline = {
    status: OfflineStatus,
    /** Sign while off-line: all inputs supplied locally (no RPC). */
    sign: (p: Omit<Parameters<typeof signAuthorization>[0], "chainId" | "token" | "settlement">) =>
      signAuthorization({ ...p, chainId, token: A.tUSD8, settlement: A.settlement }),
    encode: encodeFrames,
    decode: decodeFrames,
    decoder: () => new FrameDecoder(),
    /** Submit through a relayer REST API (POST /api/v1/obligations/settle) once back on-line. */
    async relay(apiBaseUrl: string, a: SignedAuthorization): Promise<{ hash: Hex; status: string }> {
      const res = await fetch(`${apiBaseUrl.replace(/\/$/, "")}/api/v1/obligations/settle`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(a),
      });
      const body = (await res.json()) as { hash?: Hex; status?: string; error?: string };
      if (!res.ok || !body.hash) throw new Error(body.error ?? `relay failed (${res.status})`);
      return { hash: body.hash, status: body.status ?? "submitted" };
    },
  };

  return {
    chainId, addresses: A, publicClient: pc,
    documents, identities, obligations, finance, settlement, refunds, receipts, offline,
    crypto: { mldsaVerify },
    finality: { status: (txHash: Hex) => finalityStatus(pc, txHash) },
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
