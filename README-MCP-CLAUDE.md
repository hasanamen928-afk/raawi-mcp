# Raawi MCP connector for Claude

This package adds a remote MCP endpoint at `POST /mcp` to the existing Raawi app. It preserves the original app and adds two MCP tools:

- `list_voices`: lists the five voice names already configured in Raawi.
- `generate_voiceover`: generates spoken audio through the same Gemini TTS model family used by the app and returns MCP audio content.

## Required environment variables

- `GEMINI_API_KEY`: Google Gemini API key with access to the TTS models used by this project.
- `MCP_API_KEY`: a long, random secret used as a bearer token by the MCP endpoint.

Never commit either secret to source control or expose it in browser code.

## Local run

```bash
npm install
npm run dev
```

The app listens on port 3000. Configure `GEMINI_API_KEY` and `MCP_API_KEY` in the server environment. The MCP endpoint is `/mcp`.

## Deploy

Deploy the Node app to a public HTTPS host such as Google Cloud Run, set both environment variables as secrets, and make sure the service listens on the `PORT` provided by the platform. This source currently retains the original app's fixed port setting (`3000`); before Cloud Run deployment, change `const PORT = 3000` in `server.ts` to `const PORT = Number(process.env.PORT || 3000)`.

## Connect from Claude

In Claude, add a custom remote connector using the deployed HTTPS MCP URL ending in `/mcp`. If the Claude connector setup supports custom bearer-token headers, set:

`Authorization: Bearer YOUR_MCP_API_KEY`

If the Claude account's connector UI does not allow custom authorization headers, place the MCP endpoint behind a supported OAuth gateway or another compatible authentication proxy. Do not remove authentication just to make the connector work.

## Important notes

- The endpoint is stateless Streamable HTTP and currently handles MCP POST requests.
- `generate_voiceover` returns audio content. Whether the audio is directly playable or downloadable depends on the MCP client UI.
- The model names are inherited from the source app. Availability and quotas depend on the Google project and Gemini API access.
- Run `npm run lint` and `npm run build` after installing dependencies before deploying.
