import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { mountQuestions } from "./questions";
import { styles } from "./styles";

export default definePluginApp(app => {
  app.contentScripts.register({
    id: "question-menu",
    mount() {
      const sheet = document.createElement("style");
      sheet.textContent = styles;
      document.head.append(sheet);
      const dispose = mountQuestions(document);
      return () => {
        dispose();
        sheet.remove();
      };
    },
  });
});
