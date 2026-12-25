type Project = { id: string; name: string; kind: "personal" | "standard" };
type Count = { key: string | null; count: number };

export function rankProjects(projects: readonly Project[], groups: readonly Count[]) {
  const totals = new Map(groups.map(({ key, count }) => [key, count]));
  const visible = projects
    .filter(project => project.kind === "standard")
    .map(({ id, name }) => ({ id, name, count: totals.get(id) ?? 0 }))
    // При равном числе чатов оставляем привычный порядок из меню BB.
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  return {
    personalId: projects.find(project => project.kind === "personal")?.id,
    visible,
  };
}
