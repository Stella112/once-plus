// POST /api/v1/documents/extract (multipart: file = PDF/PNG/JPEG/WebP). ADVISORY ONLY: if LLM_API_KEY is set, Claude reads
// the bill of lading and proposes fields in ONCE's canonical form for the carrier to review. Nothing is signed or stored;
// the carrier must check every field before signing. Without LLM_API_KEY → 501 and the UI keeps the manual form.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { serverSecret } from "@/lib/server";
import { fail, json, rateLimit } from "@/lib/http";
export const dynamic = "force-dynamic";

const Extracted = z.object({
  blNumber: z.string().describe("Bill of lading number exactly as printed"),
  vessel: z.string(),
  voyage: z.string(),
  cargo: z.string().describe("Description of goods, with quantity"),
  portOfLoading: z.string().describe("UN/LOCODE if printed, else the port name"),
  portOfDischarge: z.string().describe("UN/LOCODE if printed, else the port name"),
  amount: z.string().describe("Invoice amount as a decimal number of USD, empty string if not on the document"),
  uncertainFields: z.array(z.string()).describe("Names of fields that were unreadable, missing or ambiguous"),
});
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export async function POST(req: Request) {
  const key = serverSecret("LLM_API_KEY");
  if (!key) return json({ enabled: false, message: "AI reading is off (LLM_API_KEY not set). Use the manual form." }, 501);
  const limited = rateLimit(req, "extract", 10);
  if (limited) return limited;
  let file: File | null = null;
  try { file = (await req.formData()).get("file") as File | null; } catch { /* handled below */ }
  if (!file || typeof file === "string") return fail(400, "upload a file field named 'file'");
  if (file.size > 10 * 1024 * 1024) return fail(413, "file too large (10 MB max)");
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const media = file.type === "application/pdf" ? null : IMAGE_TYPES.find((t) => t === file!.type);
  if (file.type !== "application/pdf" && !media) return fail(415, "PDF, PNG, JPEG or WebP only");

  const client = new Anthropic({ apiKey: key });
  try {
    const response = await client.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "low", format: zodOutputFormat(Extracted) },
      system: "You read shipping documents. Extract only what is printed on the document; never invent values. Put any field you cannot read with confidence in uncertainFields and leave it as an empty string.",
      messages: [{
        role: "user",
        content: [
          media
            ? { type: "image", source: { type: "base64", media_type: media, data } }
            : { type: "document", source: { type: "base64", media_type: "application/pdf", data } },
          { type: "text", text: "Extract the bill of lading fields." },
        ],
      }],
    });
    if (response.stop_reason === "refusal") return fail(422, "The document could not be read automatically. Use the manual form.");
    if (!response.parsed_output) return fail(422, "No fields could be extracted. Use the manual form.");
    return json({ enabled: true, advisory: true, fields: response.parsed_output, notice: "Advisory only: check every field against the paper document before signing." });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return fail(502, "LLM_API_KEY was rejected.");
    if (e instanceof Anthropic.RateLimitError) return fail(429, "AI reading is busy; try again shortly or use the manual form.");
    if (e instanceof Anthropic.APIError) return fail(502, `AI reading failed (${e.status}). Use the manual form.`);
    return fail(502, "AI reading failed. Use the manual form.");
  }
}
