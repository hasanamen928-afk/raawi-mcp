import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { Express, Request, Response } from "express";

const VOICES = ["Charon", "Fenrir", "Kore", "Puck", "Zephyr"] as const;
type Voice = (typeof VOICES)[number];

function createMcpServer() {
  const server = new McpServer({ name: "Raawi Voice Studio", version: "1.0.0" });

  server.registerTool(
    "list_voices",
    {
      title: "List available narrator voices",
      description: "Lists the five Gemini TTS voices configured in the Raawi voice studio.",
      inputSchema: {},
    },
    async () => ({
      content: [{ type: "text", text: JSON.stringify(VOICES.map((name) => ({ name })), null, 2) }],
    }),
  );

  server.registerTool(
    "generate_voiceover",
    {
      title: "Generate Arabic or English voiceover",
      description: "Creates spoken audio using the Gemini TTS engine configured in Raawi. Returns audio content for the client to save or play.",
      inputSchema: {
        text: z.string().min(1).max(12000).describe("Text to narrate"),
        voiceName: z.enum(VOICES).default("Charon").describe("Gemini narrator voice"),
        style: z.string().max(800).default("Warm, authoritative Arabic documentary narrator").describe("Voice and delivery style in English, for example deep cinematic documentary narrator"),
        direction: z.string().max(500).default("").describe("Scene emotion or performance direction"),
        pacing: z.enum(["slow", "medium", "flowing"]).default("medium"),
        isQuranic: z.boolean().default(false).describe("Set true only when the text contains Quranic verses"),
      },
    },
    async ({ text, voiceName, style, direction, pacing, isQuranic }) => {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return { isError: true, content: [{ type: "text", text: "GEMINI_API_KEY is not configured on the server." }] };
      }
      try {
        const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });
        const arabic = /[\u0600-\u06FF]/.test(text);
        const pace = pacing === "slow"
          ? "Measured, unhurried cinematic narration with deliberate pauses."
          : pacing === "flowing"
            ? "Fluent, engaging storytelling rhythm with crisp diction."
            : "Balanced documentary cadence with natural pauses and dramatic emphasis.";
        const stylePrompt = [
          `Consistent ${arabic ? "Arabic" : "English"} narrator voice: ${style}.`,
          pace,
          "Maintain a consistent vocal identity, clear diction, and natural studio-quality delivery.",
          direction ? `Scene vocal direction: ${direction}.` : "",
          isQuranic ? "Recite Quranic verses respectfully with careful pronunciation and Tajweed-aware delivery." : "",
        ].filter(Boolean).join(" ");

        let response;
        try {
          response = await ai.models.generateContent({
            model: "gemini-3.8-flash-lite-tts",
            contents: [{ role: "user", parts: [{ text: text.trim(), speechMetadata: { style: stylePrompt } }] }],
            config: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (!message.includes("429") && !message.includes("RESOURCE_EXHAUSTED")) throw error;
          response = await ai.models.generateContent({
            model: "gemini-3.8-flash-tts",
            contents: [{ role: "user", parts: [{ text: text.trim(), speechMetadata: { style: stylePrompt } }] }],
            config: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } },
          });
        }
        const audio = response.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
        if (!audio?.data) throw new Error("Gemini returned no audio data.");
        const mimeType = audio.mimeType || "audio/wav";
        return {
          content: [
            { type: "text", text: `Voiceover generated successfully. Voice: ${voiceName}. MIME type: ${mimeType}.` },
            { type: "audio", data: audio.data, mimeType },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { isError: true, content: [{ type: "text", text: `Voice generation failed: ${message}` }] };
      }
    },
  );
  return server;
}

export function attachMcpEndpoint(app: Express) {
  app.post("/mcp", async (req: Request, res: Response) => {
    const expected = process.env.MCP_API_KEY;
    if (!expected) {
      res.status(503).json({ error: "MCP_API_KEY is not configured." });
      return;
    }
    const auth = req.header("authorization") || "";
    const supplied = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (supplied.length !== expected.length || supplied !== expected) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const server = createMcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("[MCP] Request failed", error);
      if (!res.headersSent) res.status(500).json({ error: "MCP request failed" });
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  });
}
