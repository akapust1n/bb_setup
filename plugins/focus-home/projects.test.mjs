import test from "node:test";
import assert from "node:assert/strict";
import { rankProjects } from "./projects.ts";

const makeProjects = n => Array.from({length:n+1}, (_, i) => ({
  id: String(i), name: "Проект " + i, kind: i ? "standard" : "personal",
}));
const counts = (...values) => values.map((count, i) => ({key: String(i), count}));
const ids = data => data.visible.map(p => Number(p.id));

test("Включаем проекты без чатов и сохраняем порядок при одинаковых счётчиках", () => {
  const ranked = rankProjects(makeProjects(7), [...counts(99,2,3,2,9), {key:"deleted",count:10}, {key:null,count:100}]);
  assert.deepEqual(ids(ranked), [4,2,1,3,5,6,7]);
  assert.equal(ranked.personalId, "0");
});
test("Сначала сортируем, затем берём максимум десять проектов", () => {
  const ranked = rankProjects(makeProjects(13), [{key:"13", count:42}, {key:"12", count:2}]);
  assert.deepEqual(ids(ranked), [13,12,1,2,3,4,5,6,7,8]);
});
for (const n of [0, 1, 7, 10, 11]) {
  test("Без истории чатов и без личного пространства, проектов " + n, () => {
    assert.deepEqual(ids(rankProjects(makeProjects(n), [])), Array.from({length:Math.min(10,n)},(_,i)=>i+1));
  });
}
