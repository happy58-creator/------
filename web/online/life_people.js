/* みらいすごろくの 人の キャラクター（10人）。いただいた イラストを 1人ずつ 切りぬいた 画像（chars/*.png）。life_chars.js の あとに 読みこむ */
(function () {
  "use strict";
  const PEOPLE = [{"id": 10, "f": "m0", "name": "たろう", "kind": "普通の人"}, {"id": 11, "f": "m1", "name": "ゆうき", "kind": "優しい人"}, {"id": 12, "f": "m2", "name": "レオ", "kind": "冒険者"}, {"id": 13, "f": "m3", "name": "まこと", "kind": "サラリーマン"}, {"id": 14, "f": "m4", "name": "しょう", "kind": "ビジネスマン"}, {"id": 15, "f": "f0", "name": "はな", "kind": "普通の人"}, {"id": 16, "f": "f1", "name": "あかり", "kind": "優しい人"}, {"id": 17, "f": "f2", "name": "リナ", "kind": "冒険者"}, {"id": 18, "f": "f3", "name": "みさき", "kind": "会社員"}, {"id": 19, "f": "f4", "name": "れいこ", "kind": "ビジネスウーマン"}];
  const C = window.LIFE_CHARS, animalSvg = C.svg;
  for (const p of PEOPLE) C.list.push({ id: p.id, name: p.name, kind: p.kind });
  C.svg = id => {
    const p = PEOPLE.find(x => x.id === +id);
    return p ? `<img src="chars/${p.f}.png" class="chr-img" alt="${p.name}" draggable="false">` : animalSvg(id);
  };
})();
