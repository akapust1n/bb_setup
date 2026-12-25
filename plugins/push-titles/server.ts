import { randomUUID } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { decorate } from "./titles.ts";

const EXPO = "https://exp.host/--/api/v2/push/";

export default function plugin(bb: BbPluginApi) {
  // push-notifications шлёт запросы без авторизации, а bb доступен и через getbb.app,
  // поэтому маршруты закрыты случайным сегментом пути. Он переживает new URL("getReceipts", url).
  const secret = randomUUID();

  async function rewrite(body: string): Promise<string> {
    try {
      const projects = await bb.sdk.projects.list();
      const names = new Map(projects.map((p) => [p.id, p.name]));
      return JSON.stringify(
        JSON.parse(body).map((m: object) => decorate(m, names)),
      );
    } catch (error) {
      bb.log.warn(`Заголовок не изменён, пуш уходит как есть: ${error}`);
      return body;
    }
  }

  async function forward(method: string, body: string): Promise<Response> {
    const upstream = await fetch(EXPO + method, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body,
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { "content-type": "application/json" },
    });
  }

  bb.http.route(
    "POST",
    `/${secret}/send`,
    async (c) => forward("send", await rewrite(await c.req.text())),
    { auth: "none" },
  );
  bb.http.route(
    "POST",
    `/${secret}/getReceipts`,
    async (c) => forward("getReceipts", await c.req.text()),
    { auth: "none" },
  );

  const setRelay = (url: string) =>
    bb.sdk.plugins.updateSettings({
      pluginId: "push-notifications",
      values: { expoPushUrl: url },
    });

  // Сервис, а не onDispose: при перезагрузке старый сервис завершается до старта нового,
  // и возврат прямого адреса не затирает адрес нового поколения.
  bb.background.service("relay-url", {
    async start(signal) {
      if (signal.aborted) return;
      await setRelay(
        `${bb.server.loopbackBaseUrl}/api/v1/plugins/push-titles/http/${secret}/send`,
      );
      if (!signal.aborted) {
        await new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
      }
      await setRelay(`${EXPO}send`);
    },
  });
}
