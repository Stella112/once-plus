"use client";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { FrameDecoder } from "@once/sdk";

/** Animated multi-frame QR (ADR-011 frames). `data-frames` exposes the frame strings for copy/paste and tests. */
export function AnimatedQR({ frames, testId, label }: { frames: string[]; testId: string; label: string }) {
  const [urls, setUrls] = useState<string[]>([]);
  const [i, setI] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.all(frames.map((f) => QRCode.toDataURL(f, { errorCorrectionLevel: "M", margin: 1, width: 220 }))).then((u) => live && setUrls(u));
    setI(0);
    return () => { live = false; };
  }, [frames]);
  useEffect(() => {
    if (urls.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % urls.length), 450);
    return () => clearInterval(t);
  }, [urls.length]);
  return (
    <figure className="qr" data-testid={testId} data-frames={JSON.stringify(frames)}>
      {urls[i] ? <img src={urls[i]} alt={`${label} QR frame ${i + 1} of ${urls.length}`} width={220} height={220} /> : <div className="qr-ph" />}
      <figcaption>{label} · frame {i + 1}/{frames.length}</figcaption>
      <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(frames.join("\n"))}>copy frames</button>
    </figure>
  );
}

/** Camera scanner (qr-scanner) + paste fallback. Calls onComplete with the decoded payload once all frames arrive. */
export function FrameScanner({ onComplete, testId }: { onComplete: (payload: unknown) => void; testId: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<string>("");
  const [err, setErr] = useState<string>("");
  const [paste, setPaste] = useState("");
  const dec = useRef(new FrameDecoder());

  const feed = (frame: string) => {
    try {
      if (dec.current.push(frame)) {
        const p = dec.current.result();
        dec.current = new FrameDecoder();
        setProgress("complete");
        setScanning(false);
        onComplete(p);
      } else {
        const { received, total } = dec.current.progress;
        setProgress(`${received}/${total} frames`);
      }
    } catch (e) {
      dec.current = new FrameDecoder();
      setErr((e as Error).message);
    }
  };

  useEffect(() => {
    if (!scanning || !video.current) return;
    let scanner: { start(): Promise<void>; destroy(): void } | undefined;
    let dead = false;
    import("qr-scanner").then(({ default: QrScanner }) => {
      if (dead || !video.current) return;
      const s = new QrScanner(video.current, (r) => feed(r.data), { returnDetailedScanResult: true, maxScansPerSecond: 15 });
      scanner = s;
      s.start().catch((e: unknown) => { setErr(`camera: ${String(e)}`); setScanning(false); });
    });
    return () => { dead = true; scanner?.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning]);

  return (
    <div className="scanner" data-testid={testId}>
      <div className="row">
        <button type="button" onClick={() => { setErr(""); setScanning((s) => !s); }}>{scanning ? "Stop camera" : "Scan with camera"}</button>
        {progress && <span className="muted">{progress}</span>}
      </div>
      {scanning && <video ref={video} className="video" muted playsInline />}
      <textarea placeholder="…or paste QR frames (one per line)" value={paste} onChange={(e) => setPaste(e.target.value)} data-testid={`${testId}-paste`} rows={2} />
      <button type="button" data-testid={`${testId}-load`} disabled={!paste.trim()} onClick={() => { setErr(""); dec.current = new FrameDecoder(); for (const f of paste.trim().split(/\s*\n\s*/)) feed(f); setPaste(""); }}>Load pasted frames</button>
      {err && <p className="err">{err}</p>}
    </div>
  );
}
