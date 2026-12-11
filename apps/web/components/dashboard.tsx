"use client";
import { OnceProvider } from "@/lib/client";
import type { PublicDeployment } from "@/lib/deployment";
import { ActivityLog, NgnNote, CarrierPanel, ExporterPanel, ImporterPanel, LenderPanel, ObligationHeader, ObligationProvider, RecoveryPanel, VerifierPanel, ViewModeBanner } from "./panels";

export function Dashboard({ dep }: { dep: PublicDeployment }) {
  return (
    <OnceProvider dep={dep}>
      <ObligationProvider>
      <ObligationHeader />
          <NgnNote />
      <ViewModeBanner />
      <main className="board">
        <CarrierPanel />
        <ExporterPanel />
        <LenderPanel role="lenderA" def="0.4" />
        <LenderPanel role="lenderB" def="0.2" />
        <LenderPanel role="lenderC" def="0.1" />
        <RecoveryPanel />
        <ImporterPanel />
        <VerifierPanel />
        <ActivityLog />
      </main>
      <footer className="muted foot">Post-quantum signatures on the decisions that matter; ECDSA still carries transactions until QDay Phase 2. The BL token is protocol-level document control.</footer>
      </ObligationProvider>
    </OnceProvider>
  );
}
