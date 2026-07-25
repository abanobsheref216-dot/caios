/**
 * CAIOS — Knowledge Graph Engine
 *
 * بيحوّل الـ vault لـ directed graph: كل note = node، وكل wikilink = edge.
 *
 * الـ engine مبني بـ dependency injection عشان يتـtest لوحده من غير ما
 * نشغّل MCP server كامل، وعشان index.js يفضل هو المالك الوحيد للـ I/O.
 *
 * @param {object} deps
 * @param {string} deps.vaultPath          مسار الـ vault المطلق
 * @param {Function} deps.getAllNotes      (dir) => Promise<string[]> مسارات مطلقة
 * @param {Function} deps.readNoteCached   (file) => Promise<string|null>
 * @param {Function} deps.parseFrontmatter (content) => { meta, body, raw }
 * @param {Function} [deps.stat]           (file) => Promise<{mtimeMs}> للـ cache
 */

import path from "path";
import fsDefault from "fs/promises";
import {
  stripCode,
  normalizeArabic,
  tokenize as sharedTokenize,
  normalizeTags as sharedNormalizeTags,
} from "@caios/shared";

// ─── Constants ────────────────────────────────────────────────────────────────

/**
 * بيماتش [[link]] و [[link|alias]] و [[link#heading]] و ![[embed]].
 * المجموعات: 1=embed marker، 2=target، 3=heading، 4=alias
 *
 * ملاحظة: بنمنع `|` و `#` و `]` جوا الـ target عشان `[[a|b]]` ميتقراش target="a|b".
 */
const LINK_RE = /(!?)\[\[([^\]\n|#]+?)(?:#([^\]\n|]*))?(?:\|([^\]\n]*))?\]\]/g;

/**
 * كلمات شائعة مش بتفيد في حساب التشابه بين **العناوين**.
 *
 * ⚠️ دي مقصودة إنها تفضل منفصلة عن `STOPWORDS` بتاعت `@caios/shared` —
 * دي للعناوين (فيها "ملاحظة" و "note")، والتانية للكلام المنطوق (فيها
 * "yeah" و "دلوقتي"). دمجهم كان هيغيّر نتايج `suggest_links` من غير سبب.
 *
 * بتتـnormalize تحت عشان تطابق شكل الـ tokens الخارجة من `tokenize`.
 */
const TITLE_STOPWORDS_RAW = new Set([
  // English
  "the", "and", "for", "with", "from", "this", "that", "how", "why", "what",
  "into", "your", "our", "are", "was", "were", "has", "have", "not", "but",
  "you", "all", "can", "will", "its", "his", "her", "their", "about", "note",
  // عربي
  "في", "من", "على", "عن", "الى", "إلى", "مع", "هو", "هي", "ده", "دي",
  "اللي", "كل", "ايه", "إيه", "ازاي", "إزاي", "مش", "بس", "لو", "او", "أو",
  "بين", "بعد", "قبل", "عشان", "علشان", "يعني", "كان", "كانت", "ملاحظة",
]);

/**
 * نفس القايمة بعد الـ normalization.
 *
 * لازمة لأن `tokenize` بيوحّد الهمزات (`إلى` → `الي`) — لو قارنّا بالقايمة
 * الخام، `إلى` بعد التحويل مش هيلاقي نفسه فيها و**هيعدّي كـ كلمة دلالية**.
 * ده بالظبط نوع الباگ الصامت اللي بيعدّي من الاختبارات.
 */
const STOPWORDS = new Set(
  [...TITLE_STOPWORDS_RAW].map((w) => normalizeArabic(w.toLowerCase())),
);

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** حوّل مسار Windows/POSIX لشكل موحّد بـ `/` من غير امتداد `.md` */
function normalizeKey(relPath) {
  return relPath.replace(/\\/g, "/").replace(/\.md$/i, "").toLowerCase();
}

/** basename من غير امتداد */
function baseName(relPath) {
  return path.basename(relPath.replace(/\\/g, "/"), ".md");
}

// ℹ️ `stripCode` بقى في `@caios/shared` (SESSION_06). النسخة اللي كانت هنا
// كانت أدق من اللي هناك (بتتعامل مع ``double`` spans) — فبدل ما نستورد
// الأضعف، رفّعنا الشرط للمشترك والاتنين بقوا نسخة واحدة.
//
// السبب الأصلي لوجوده: Obsidian **مش** بيعمل render لـ `[[link]]` جوا code،
// فعدّها بيطلّع broken links وهمية (باگ #9 — سيشن 04).

/**
 * قسّم نص لكلمات دلالية بالـ stopwords بتاعت **العناوين**.
 *
 * بنستدعي `sharedTokenize` بـ `keepStopwords` عشان ناخد نفس التقسيم
 * والـ normalization، وبعدين نفلتر بقايمتنا إحنا.
 */
function tokenize(str) {
  return sharedTokenize(str, { keepStopwords: true }).filter((w) => !STOPWORDS.has(w));
}

/**
 * نظّم الـ tags لمصفوفة strings مهما كان شكلها في الـ frontmatter.
 *
 * ⚠️ لازم نرمي أي عنصر مش primitive. الـ templates بتاعة Obsidian فيها
 * `tags: [{{tags}}]` — و YAML بيقرا `{{tags}}` كـ nested map، فـ String(obj)
 * كان بيطلع tag اسمه "[object object]" في الإحصائيات.
 *
 * `split: true` لأن القراية بتشوف frontmatter كتبه بني آدم — `tags: a b`
 * بيتقري string واحد ولازم يتفك. الكتابة مش بتستخدم الخيار ده.
 *
 * 🔎 فرق مقصود عن النسخة القديمة: الـ shared **بيشيل التكرار**. tag متكرر
 * في نفس الـ note كان بيتعد مرتين في الإحصائيات — نفس عيلة باگ #8
 * (الـ broken links المكررة).
 */
const normalizeTags = (raw) => sharedNormalizeTags(raw, { split: true });

/** عدد العناصر المشتركة بين مصفوفتين */
function intersect(a, b) {
  const setB = new Set(b);
  return a.filter((x) => setB.has(x));
}

// ─── Engine ───────────────────────────────────────────────────────────────────

export function createGraphEngine({
  vaultPath,
  getAllNotes,
  readNoteCached,
  parseFrontmatter,
  fs = fsDefault,
}) {
  if (!vaultPath) throw new Error("createGraphEngine: vaultPath is required");

  /**
   * Cache للـ graph. بنعيد البناء بس لما تتغير بصمة الـ vault
   * (عدد الملفات + مسارتها + الـ mtimes). البصمة بتتحسب بـ stat لكل ملف —
   * أرخص بكتير من قراية ملف كامل، والـ readNoteCached بيمنع القراية المكررة أصلاً.
   */
  let cached = null; // { signature, graph }

  async function signatureOf(files) {
    const parts = [];
    for (const f of files.slice().sort()) {
      const st = await fs.stat(f).catch(() => null);
      parts.push(`${f}:${st ? st.mtimeMs : 0}`);
    }
    return parts.join("|");
  }

  /** امسح الـ cache — بينادى عليها بعد أي كتابة في الـ vault */
  function invalidate() {
    cached = null;
  }

  /**
   * ابني الـ graph من الـ vault.
   *
   * @returns {Promise<{
   *   nodes: Map<string, object>,
   *   edges: Array<{from:string,to:string,type:string}>,
   *   broken: Array<{from:string,target:string}>
   * }>}
   */
  async function build() {
    const files = await getAllNotes(vaultPath);
    const signature = await signatureOf(files);
    if (cached && cached.signature === signature) return cached.graph;

    const nodes = new Map(); // key = normalized relative path
    const byBasename = new Map(); // lowercase basename → [keys]

    // ── Pass 1: كل الـ nodes الأول، عشان نقدر نـresolve الـ links بعدين ──
    for (const file of files) {
      const rel = path.relative(vaultPath, file);
      const key = normalizeKey(rel);
      const content = (await readNoteCached(file)) || "";
      const { meta, body } = parseFrontmatter(content);
      const name = baseName(rel);

      const node = {
        key,
        path: rel.replace(/\\/g, "/"),
        name,
        title: meta.title ? String(meta.title) : name,
        tags: normalizeTags(meta.tags),
        folder: path.dirname(rel).replace(/\\/g, "/").replace(/^\.$/, ""),
        size: body.length,
        outgoing: [],
        incoming: [],
      };
      nodes.set(key, node);

      const bn = name.toLowerCase();
      if (!byBasename.has(bn)) byBasename.set(bn, []);
      byBasename.get(bn).push(key);
    }

    /** حوّل نص link لـ node key. Obsidian بيـresolve بالـ basename أو بالمسار. */
    function resolve(target) {
      const t = target.trim();
      if (!t) return null;
      const asPath = normalizeKey(t);
      if (nodes.has(asPath)) return asPath;
      const candidates = byBasename.get(baseName(t).toLowerCase());
      // لو فيه أكتر من note بنفس الاسم، Obsidian بياخد الأقرب —
      // إحنا بناخد الأول أبجدياً عشان النتيجة تبقى deterministic
      return candidates ? candidates.slice().sort()[0] : null;
    }

    // ── Pass 2: الـ edges ──
    const edges = [];
    const broken = [];
    const seen = new Set(); // يمنع تكرار نفس الـ edge

    for (const file of files) {
      const rel = path.relative(vaultPath, file);
      const fromKey = normalizeKey(rel);
      const content = stripCode((await readNoteCached(file)) || "");

      LINK_RE.lastIndex = 0;
      let m;
      while ((m = LINK_RE.exec(content)) !== null) {
        const isEmbed = m[1] === "!";
        const toKey = resolve(m[2]);

        if (!toKey) {
          // نفس الـ dedup بتاع الـ edges — note بتشاور 4 مرات على نفس الـ link
          // المكسور كانت بتطلع 4 صفوف في التقرير وتضخّم العدّاد
          const bid = `${fromKey}⇢${m[2].trim()}`;
          if (!seen.has(bid)) {
            seen.add(bid);
            broken.push({ from: fromKey, target: m[2].trim() });
          }
          continue;
        }
        if (toKey === fromKey) continue; // self-link مش edge

        const id = `${fromKey}→${toKey}`;
        if (seen.has(id)) continue;
        seen.add(id);

        edges.push({ from: fromKey, to: toKey, type: isEmbed ? "embed" : "link" });
        nodes.get(fromKey).outgoing.push(toKey);
        nodes.get(toKey).incoming.push(fromKey);
      }
    }

    const graph = { nodes, edges, broken };
    cached = { signature, graph };
    return graph;
  }

  // ─── Queries ────────────────────────────────────────────────────────────────

  /** لاقي node بالمسار أو بالاسم. بيرجّع الـ key أو null. */
  async function findNode(ref) {
    const { nodes } = await build();
    const asPath = normalizeKey(ref);
    if (nodes.has(asPath)) return asPath;
    const target = baseName(ref).toLowerCase();
    const hits = [...nodes.keys()].filter((k) => baseName(k).toLowerCase() === target);
    return hits.length ? hits.sort()[0] : null;
  }

  /** الجيران المباشرين (الاتجاهين) */
  function neighbors(graph, key) {
    const n = graph.nodes.get(key);
    if (!n) return [];
    return [...new Set([...n.outgoing, ...n.incoming])];
  }

  /**
   * BFS من node لحد depth معيّن.
   * @returns {Promise<Array<{key:string, depth:number, direction:string}>>}
   */
  async function related(ref, depth = 1) {
    const graph = await build();
    const start = await findNode(ref);
    if (!start) return null;

    const out = [];
    const visited = new Set([start]);
    let frontier = [start];

    for (let d = 1; d <= depth; d++) {
      const next = [];
      for (const key of frontier) {
        const node = graph.nodes.get(key);
        for (const nb of neighbors(graph, key)) {
          if (visited.has(nb)) continue;
          visited.add(nb);
          next.push(nb);
          const dir = node.outgoing.includes(nb)
            ? node.incoming.includes(nb)
              ? "both"
              : "outgoing"
            : "incoming";
          out.push({ key: nb, depth: d, direction: d === 1 ? dir : "indirect" });
        }
      }
      frontier = next;
      if (!frontier.length) break;
    }
    return out;
  }

  /** notes من غير أي link داخل أو خارج */
  async function orphans() {
    const graph = await build();
    return [...graph.nodes.values()]
      .filter((n) => !n.outgoing.length && !n.incoming.length)
      .map((n) => n.path)
      .sort();
  }

  /**
   * اقترح links لـ note على أساس tags وكلمات العنوان المشتركة.
   * deterministic — من غير أي AI call.
   *
   * الوزن: tag مشترك = 3، كلمة عنوان مشتركة = 2، نفس الـ folder = 1
   */
  async function suggest(ref, limit = 5) {
    const graph = await build();
    const key = await findNode(ref);
    if (!key) return null;

    const self = graph.nodes.get(key);
    const linked = new Set(neighbors(graph, key));
    const selfWords = new Set(tokenize(self.title).concat(tokenize(self.name)));

    const scored = [];
    for (const other of graph.nodes.values()) {
      if (other.key === key || linked.has(other.key)) continue;

      const sharedTags = intersect(self.tags, other.tags);
      const otherWords = new Set(tokenize(other.title).concat(tokenize(other.name)));
      const sharedWords = [...selfWords].filter((w) => otherWords.has(w));
      const sameFolder = self.folder && self.folder === other.folder ? 1 : 0;

      const score = sharedTags.length * 3 + sharedWords.length * 2 + sameFolder;
      if (score <= 0) continue;

      const reasons = [];
      if (sharedTags.length) reasons.push(`tags: ${sharedTags.join(", ")}`);
      if (sharedWords.length) reasons.push(`كلمات: ${sharedWords.join(", ")}`);
      if (sameFolder) reasons.push("نفس الـ folder");

      scored.push({ path: other.path, name: other.name, score, reasons });
    }

    // ترتيب ثابت: score تنازلي، وبعدين المسار أبجدياً عشان النتيجة متتغيرش
    scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    return scored.slice(0, limit);
  }

  /** عدد الـ connected components على الـ graph غير الموجّه (union-find) */
  function countComponents(graph) {
    const parent = new Map();
    const find = (x) => {
      while (parent.get(x) !== x) {
        parent.set(x, parent.get(parent.get(x)));
        x = parent.get(x);
      }
      return x;
    };
    for (const k of graph.nodes.keys()) parent.set(k, k);
    for (const e of graph.edges) {
      const a = find(e.from);
      const b = find(e.to);
      if (a !== b) parent.set(a, b);
    }
    return new Set([...graph.nodes.keys()].map(find)).size;
  }

  /** إحصائيات عامة عن الـ graph */
  async function stats() {
    const graph = await build();
    const nodeCount = graph.nodes.size;
    const edgeCount = graph.edges.length;

    const hubs = [...graph.nodes.values()]
      .map((n) => ({
        path: n.path,
        in: n.incoming.length,
        out: n.outgoing.length,
        degree: n.incoming.length + n.outgoing.length,
      }))
      .filter((n) => n.degree > 0)
      .sort((a, b) => b.degree - a.degree || a.path.localeCompare(b.path))
      .slice(0, 10);

    const allTags = new Map();
    for (const n of graph.nodes.values()) {
      for (const t of n.tags) allTags.set(t, (allTags.get(t) || 0) + 1);
    }

    return {
      nodes: nodeCount,
      edges: edgeCount,
      orphans: (await orphans()).length,
      broken: graph.broken.length,
      brokenList: graph.broken.slice(0, 20),
      components: countComponents(graph),
      avgDegree: nodeCount ? +((edgeCount * 2) / nodeCount).toFixed(2) : 0,
      hubs,
      topTags: [...allTags.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 10),
    };
  }

  return { build, invalidate, findNode, related, orphans, suggest, stats };
}

// exports للاختبار المباشر
export const __internals = { normalizeKey, baseName, tokenize, normalizeTags, stripCode, LINK_RE };
