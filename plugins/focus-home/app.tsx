import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { definePluginApp, useComposer, useSdk, type PluginHomepageSectionProps } from "@get-bb/plugin-sdk/app";
import { rankProjects } from "./projects";
import { styles } from "./styles";

function Folder({ index }: { index: number }) {
  const color = ["#438fee", "#dc9637", "#9672dc", "#32a388"][index % 4];
  return (
    <svg aria-hidden="true" width="23" height="22" viewBox="0 0 24 22" fill={color}>
      <path d="M1 5a2.6 2.6 0 0 1 2.6-2.6h5q1 0 1.7.75L12 5h8.4A2.6 2.6 0 0 1 23 7.6v9.8a2.6 2.6 0 0 1-2.6 2.6H3.6A2.6 2.6 0 0 1 1 17.4Z"/>
      <rect x="3" y="6.3" width="18" height="8" rx="1.1" fill="white" opacity=".86"/>
      <rect x="1" y="7.7" width="22" height="12.3" rx="2.5"/>
      <rect x="1" y="7.7" width="22" height="7.6" rx="2.5" fill="white" opacity=".12"/>
    </svg>
  );
}

function Home({ projectId }: PluginHomepageSectionProps) {
  const sdk = useSdk();
  const composer = useComposer();
  const root = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<ReturnType<typeof rankProjects>>();
  const [busy, setBusy] = useState<string>();
  const [issue, setIssue] = useState("");
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    const home = root.current?.closest<HTMLElement>('[data-testid="root-compose-compact-home"]');
    const viewport = home?.parentElement?.parentElement;
    if (!home || !viewport || !home.querySelector(':scope > [data-testid="plugin-homepage-sections"]')) return;

    // На низких экранах оставляем место под проекты. Высота черновика не влияет на отступ.
    const projects = root.current!;
    const update = () => {
      const height = viewport.clientHeight;
      const available = height - projects.offsetHeight - 170;
      home.style.setProperty("--fh-center", Math.min(height * .46, available) + "px");
    };
    const observer = new ResizeObserver(update);
    update();
    observer.observe(viewport);
    observer.observe(projects);
    return () => {
      observer.disconnect();
      home.style.removeProperty("--fh-center");
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      sdk.projects.list({ includePersonal: true, signal }),
      sdk.threads.count({ groupBy: "project", parentThreadId: "none", includeArchived: true, signal })
        .catch(() => ({ groups: [] })),
    ]).then(([projects, counts]) => {
      if (!signal.aborted) setData(rankProjects(projects, counts.groups ?? []));
    }).catch(() => {
      if (!signal.aborted) setIssue("Не удалось загрузить проекты.");
    });
    return () => controller.abort();
  }, [sdk, attempt]);

  async function choose(id: string) {
    if (busy || composer.scope.kind !== "new-thread") return;
    const target = projectId === id ? data?.personalId : id;
    if (!target) return;
    setBusy(id);
    setIssue("");
    try {
      // BB переносит черновик и вложения так же, как при выборе в штатном меню.
      const selection = await composer.setSelection({ projectId: target });
      if (selection.projectId !== target) {
        setIssue("Сейчас проект нельзя сменить. Проверьте выбор под полем ввода.");
        return;
      }
      if (root.current?.contains(document.activeElement)) composer.focus();
    } catch {
      setIssue("Не удалось выбрать проект. Повторите попытку или выберите его под полем ввода.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="fh-projects" ref={root}>
      <style>{styles}</style>
      {data && data.visible.length > 0 && <>
        <h2 className="fh-label">Проекты</h2>
        <div className="fh-grid">
          {data.visible.map((project, index) => {
            const active = projectId === project.id;
            return (
              <button type="button" className="fh-tile" key={project.id}
                aria-pressed={active} aria-busy={busy === project.id}
                disabled={!!busy || composer.isSubmitting || composer.scope.kind !== "new-thread"}
                title={active ? project.name + " · Снять выбор" : project.name}
                onClick={() => choose(project.id)}>
                <Folder index={index}/>
                <span>{project.name}</span>
                {active && <svg className="fh-check" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 8l3 3 7-7"/>
                </svg>}
              </button>
            );
          })}
        </div>
      </>}
      {issue && <div className="fh-issue" role="status">
        {issue}
        {!data && <button type="button" className="fh-link" onClick={() => { setIssue(""); setAttempt(attempt+1); }}>Повторить</button>}
      </div>}
    </div>
  );
}

export default definePluginApp(app => {
  app.slots.homepageSection({ id: "projects", title: "Проекты", component: Home });
});
