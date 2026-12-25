import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { mountWarnings } from "./warnings";

export default definePluginApp(app => {
  app.contentScripts.register({
    id: "instruction-warnings",
    mount: () => mountWarnings(document),
  });
});
