import { createAppServer } from "./app.js";
import { getConfig } from "./config.js";

const config = getConfig();
const server = createAppServer(config);

server.listen(config.app.port, config.app.host, () => {
  console.log(
    `${config.app.name} backend listening on http://${config.app.host}:${config.app.port}`
  );
  console.log(
    `AI provider: ${config.ai.provider} | protocol: ${config.ai.protocol}${config.ai.protocol === "auto" ? ` (preferred ${config.ai.preferredProtocol})` : ""} | configured: ${config.ai.baseUrl && config.ai.apiKey ? "yes" : "no"} | model: ${config.ai.model} | base URL: ${config.ai.baseUrl || "未设置"}`
  );
});
