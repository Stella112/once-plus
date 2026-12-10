// ONCE indexer: polls ONCE contract logs in ≤1,000-block windows and POSTs signed webhooks.
// Every request carries X-Once-Signature (ML-DSA-65 over keccak256(`${timestamp}.${body}`)), X-Once-Timestamp, X-Once-Key-Hash.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { keccak256, parseEventLogs, stringToBytes, type Address, type Hex, type Log, type PublicClient } from "viem";
import {
  finalityStatus, onceFinanceAbi, onceSettlementAbi, paymentIdentityAbi, signWebhook, type Finality, type OnceAddresses,
  type PqSigner, type WebhookEvent,
} from "@once/sdk";

export interface WebhookPayload {
  id: Hex;
  type: WebhookEvent;
  chainId: number;
  blockNumber: string;
  txHash: Hex;
  logIndex: number;
  data: Record<string, unknown>;
  emittedAt: string;
}
interface State { cursor: string; pendingPqFinal: { shipmentId: Hex; txHash: Hex; blockNumber: string }[]; delivered: number; failed: number }

export interface IndexerOptions {
  publicClient: PublicClient;
  chainId: number;
  addresses: OnceAddresses;
  startBlock: bigint;
  signer: PqSigner;
  webhookUrls: string[];
  statePath?: string;
  /** Injectable for tests; defaults to zkEVM batch RPCs. */
  finality?: (txHash: Hex) => Promise<Finality>;
  /** Max windows per poll (keeps one poll bounded). */
  maxWindows?: number;
  log?: (s: string) => void;
}

const ABI = [...onceFinanceAbi, ...onceSettlementAbi, ...paymentIdentityAbi];
const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

export class Indexer {
  state: State;
  readonly sent: { url: string; payload: WebhookPayload; status: number }[] = [];
  constructor(private o: IndexerOptions) {
    this.state = o.statePath && existsSync(o.statePath)
      ? (JSON.parse(readFileSync(o.statePath, "utf8")) as State)
      : { cursor: o.startBlock.toString(), pendingPqFinal: [], delivered: 0, failed: 0 };
  }

  private save() {
    if (!this.o.statePath) return;
    mkdirSync(path.dirname(this.o.statePath), { recursive: true });
    writeFileSync(this.o.statePath, JSON.stringify(this.state, null, 2));
  }

  private payload(type: WebhookEvent, l: Pick<Log, "blockNumber" | "transactionHash" | "logIndex">, data: Record<string, unknown>): WebhookPayload {
    return {
      id: keccak256(stringToBytes(`${type}:${l.transactionHash}:${l.logIndex}`)), type, chainId: this.o.chainId,
      blockNumber: String(l.blockNumber), txHash: l.transactionHash!, logIndex: l.logIndex!, data, emittedAt: new Date().toISOString(),
    };
  }

  async deliver(p: WebhookPayload) {
    const body = json(p);
    for (const url of this.o.webhookUrls) {
      let status = 0;
      for (let attempt = 0; attempt < 3 && !(status >= 200 && status < 300); attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        const headers = { "content-type": "application/json", "X-Once-Event": p.type, ...(await signWebhook(body, this.o.signer)) };
        status = await fetch(url, { method: "POST", headers, body }).then((r) => r.status).catch(() => 0);
      }
      this.sent.push({ url, payload: p, status });
      if (status >= 200 && status < 300) this.state.delivered++; else { this.state.failed++; this.o.log?.(`webhook ${p.type} → ${url} failed (${status})`); }
    }
  }

  /** Map one decoded log to a webhook (or none). */
  private map(l: ReturnType<typeof parseEventLogs<typeof ABI>>[number]): WebhookPayload | null {
    const a = l.args as Record<string, unknown>;
    switch (l.eventName) {
      case "ClaimFunded": return this.payload("claim.funded", l, { shipmentId: a.shipmentId, payout: a.payout, target: a.target });
      case "Settled":
      case "Released":
        this.state.pendingPqFinal.push({ shipmentId: a.shipmentId as Hex, txHash: l.transactionHash!, blockNumber: String(l.blockNumber) });
        return this.payload("settlement.confirmed", l, { shipmentId: a.shipmentId, amount: a.amount, via: l.eventName, payer: a.payer ?? null });
      case "RerouteRequested": return this.payload("reroute.requested", l, { identity: a.id, newPayout: a.newPayout, readyAt: a.readyAt, nonce: a.nonce });
      case "RerouteExecuted": return this.payload("reroute.completed", l, { identity: a.id, oldPayout: a.oldPayout, newPayout: a.newPayout });
      case "Refunded": return this.payload("refund.executed", l, { shipmentId: a.shipmentId, importer: a.importer, amount: a.amount, byAttestation: a.byAttestation });
      default: return null;
    }
  }

  /** One bounded poll: scan new windows, emit events in chain order, then re-check pending PQ-finality. */
  async pollOnce(): Promise<WebhookPayload[]> {
    const out: WebhookPayload[] = [];
    const latest = await this.o.publicClient.getBlockNumber({ cacheTime: 0 });
    let from = BigInt(this.state.cursor);
    const addrs = [this.o.addresses.finance, this.o.addresses.settlement, this.o.addresses.identity] as Address[];
    for (let i = 0; from <= latest && i < (this.o.maxWindows ?? 50); i++) {
      const to = from + 999n > latest ? latest : from + 999n;
      const logs = await this.o.publicClient.getLogs({ address: addrs, fromBlock: from, toBlock: to });
      const decoded = parseEventLogs({ abi: ABI, logs, strict: false })
        .sort((x, y) => Number(x.blockNumber! - y.blockNumber!) || x.logIndex! - y.logIndex!);
      for (const l of decoded) {
        const p = this.map(l);
        if (p) { await this.deliver(p); out.push(p); }
      }
      from = to + 1n;
      this.state.cursor = from.toString();
      this.save();
    }
    const fin = this.o.finality ?? ((h: Hex) => finalityStatus(this.o.publicClient, h).then((s) => s.status));
    const still: State["pendingPqFinal"] = [];
    for (const p of this.state.pendingPqFinal) {
      const f = await fin(p.txHash).catch(() => "Pending" as Finality);
      if (f === "ZkVerified") {
        const w = this.payload("settlement.pq_final", { blockNumber: BigInt(p.blockNumber), transactionHash: p.txHash, logIndex: 0 } as never, { shipmentId: p.shipmentId, finality: f });
        w.id = keccak256(stringToBytes(`settlement.pq_final:${p.txHash}`));
        await this.deliver(w);
        out.push(w);
      } else still.push(p);
    }
    this.state.pendingPqFinal = still;
    this.save();
    return out;
  }
}
