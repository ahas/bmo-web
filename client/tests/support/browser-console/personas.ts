// The public persona lists, the reader's catalogue and a supervisor's choices as the agency answers them: a plugin of
// one persona, one of two, one already installed and one the review refuses; the words `fail` searched fail the list.

import type { UnitAnswer } from "./state";

const titled = (ko: string, en: string, ja: string, zh: string) => ({ ko, en, ja, "zh-CN": zh });

const PLUGINS: Record<string, { title: Record<string, string>; personas: Record<string, Record<string, string>> }> = {
  "owner/calm-voice": {
    title: titled("차분한 상담가", "Calm counsellor", "落ち着いた相談役", "沉稳顾问"),
    personas: { calm: titled("차분한 상담가", "Calm counsellor", "落ち着いた相談役", "沉稳顾问") }
  },
  "owner/pair-of-personas-with-a-very-long-repository-name-to-wrap": {
    title: titled("성격이 둘인 페르소나 모음: 다정한 조력자와 꼼꼼한 검토자", "Two personas: a warm helper and a meticulous reviewer of everything", "二人のペルソナ：優しい助手と几帳面な確認役", "两个人设：温暖的帮手与一丝不苟的审阅者"),
    personas: {
      warm: titled("언제나 다정하게 이야기를 끝까지 들어 주는 조력자", "A warm helper who always listens to the very end", "いつも最後まで話を聞いてくれる優しい助手", "总是耐心听完的温暖帮手"),
      exact: titled("꼼꼼한 검토자", "Meticulous reviewer", "几帳面な確認役", "严谨的审阅者")
    }
  },
  "owner/held": { title: titled("이미 설치한 페르소나", "Installed persona", "導入済みペルソナ", "已安装的人设"), personas: { held: titled("이미 설치한 페르소나", "Installed persona", "導入済みペルソナ", "已安装的人设") } },
  "owner/refused": { title: titled("검토에 걸리는 페르소나", "Refused persona", "確認で断られるペルソナ", "审查被拒的人设"), personas: { bad: titled("거절", "Refused", "拒否", "拒绝") } }
};

const installed = new Set(["owner/held"]);
let chosen: string | null = null;
let voice: string | null = null;

const keyOf = (repository: string) => repository.split("/")[1]!;
const partsOf = (repository: string, piece: boolean) =>
  Object.entries(PLUGINS[repository]!.personas).map(([name, titles]) => ({ kind: "persona", name, path: name, titles, descriptions: {}, permissions: { network: [], secrets: [] }, ...(piece ? { piece: `${keyOf(repository)}/persona/${name}` } : {}) }));

function appOf(repository: string): Record<string, unknown> {
  const { title } = PLUGINS[repository]!;

  return {
    id: `1-${keyOf(repository)}`, key: keyOf(repository), kind: "persona", name: keyOf(repository), title: title.ko, description: "", language: "ko", titles: title, descriptions: {}, machine: [], names: {}, server: null,
    parts: partsOf(repository, true), leftOut: [], listing: {}, sharedAt: null, extension: null, builtIn: false, on: null,
    origin: { repository: `https://github.com/${repository}`, commit: "c".repeat(40), gitRef: null }, maker: "1", owner: "1", targets: [], version: "1",
    versions: [{ version: "1", sharedAt: 0, sourceHash: "h", permissions: {}, memories: [], review: {}, parts: partsOf(repository, true), leftOut: [] }],
    permissions: {}, memories: [], review: {}, approval: { required: false, approved: false }, installs: 1, withdrawn: null, promotion: null,
    installed: { version: "1", how: "self" }, updateWaiting: false, permissionsGrown: false,
    may: { install: true, update: false, uninstall: true, clone: false, withdraw: false, approve: false, promote: false, recall: [], turnOn: [] }
  };
}

const choices = () => ({
  speech: "answering",
  persona: { original: null, chosen, installed: [...installed].flatMap((repository) => partsOf(repository, true).map((part) => ({ item: part.piece!, title: part.titles }))) },
  voice: { original: null, chosen: voice, installed: [{ item: "voice-a", voiceName: "i-0000000000000001", title: "Voice A", state: "ready", failure: null }], own: [] }
});

export const answerPersonas: UnitAnswer = async (path, request) => {
  if (/^\/catalogue\/\d+\/public$/.test(path)) {
    if (new URL(request.url).searchParams.get("q") === "fail") return Response.json({ code: "unreachable", error: "no list" }, { status: 502 });

    const items = Object.entries(PLUGINS).map(([repository, one], at) => ({
      repository, commit: "c".repeat(40), name: keyOf(repository), kind: "persona", titles: one.title, descriptions: titled("대화 방식과 성격을 바꿉니다.", "Changes how it talks and behaves.", "話し方と性格を変えます。", "改变说话方式和性格。"),
      language: "ko", category: null, developer: null, iconName: null, kinds: { persona: Object.keys(one.personas).length }, stars: 40 - at, updatedAt: "2026-12-01T00:00:00Z", adult: false, source: "list"
    }));

    return Response.json({ items, total: items.length, nextCursor: null, sources: [] });
  }
  if (/^\/catalogue\/\d+$/.test(path) && request.method === "GET") return Response.json({ company: "1", ceiling: [], apps: [...installed].map(appOf), notices: [] });

  const act = /^\/catalogue\/\d+\/github\/(preview|install)$/.exec(path);

  if (act !== null) {
    const repository = String(((await request.json()) as { url?: unknown }).url).split("@")[0]!.replace("https://github.com/", "");
    const plugin = PLUGINS[repository];

    if (plugin === undefined) return Response.json({ code: "not-found", error: "none" }, { status: 404 });
    if (act[1] === "preview") {
      return Response.json({
        repository: `https://github.com/${repository}`, gitRef: null, commit: "c".repeat(40), fileCount: 3, readme: null, kind: "persona", name: keyOf(repository), title: plugin.title, description: "", language: "ko",
        permissions: {}, memories: [], extension: null, parts: partsOf(repository, false), leftOut: [], listing: {}
      });
    }
    if (repository === "owner/refused") return Response.json({ code: "review-refused", error: "refused" }, { status: 422 });

    installed.add(repository);

    return Response.json(appOf(repository));
  }
  if (/^\/supervisors\/[^/]+\/choices$/.test(path)) {
    if (request.method === "PUT") {
      const body = (await request.json()) as { persona?: string | null; voice?: string | null };

      if (body.persona !== undefined) chosen = body.persona;
      if (body.voice !== undefined) voice = body.voice;
    }

    return Response.json(choices());
  }

  return null;
};
