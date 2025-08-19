
export default async function handler(req, res) {
  try {
    const DEFAULT_AGENT_ID = "agent_9901k319scqeftdt2x9nb1ht8p6j";
    const { agentId } = req.query || {};
    const finalAgentId = (agentId && String(agentId).trim()) || DEFAULT_AGENT_ID;

    const xiKey = process.env.ELEVENLABS_API_KEY;
    if (!xiKey) return res.status(500).json({ error: "Missing ELEVENLABS_API_KEY" });

    const r = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(finalAgentId)}`,
      { headers: { "xi-api-key": xiKey } }
    );
    const text = await r.text();
    if (!r.ok) return res.status(r.status).json({ error: text || "Failed to get signed URL" });
    const j = JSON.parse(text);
    if (!j.signed_url) return res.status(502).json({ error: "No signed_url in response" });
    return res.status(200).json({ signedUrl: j.signed_url });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Server error" });
  }
}
