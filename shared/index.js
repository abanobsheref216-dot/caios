/** CAIOS shared — نقطة دخول واحدة */
export { createSafePath, escapeRegex, slugify, isoDate } from "./paths.js";
export { buildFrontmatter, parseFrontmatter, normalizeTags } from "./frontmatter.js";
export {
  formatTimestamp,
  parseTimestamp,
  decodeEntities,
  stripCode,
  extractKeywords,
  chunkText,
  normalizeArabic,
  tokenize,
  STOPWORDS,
} from "./text.js";
export { buildDashboard, readFollowers, PLATFORM_SPEC } from "./dashboard.js";
export { buildMemory, splitSections, classify, RULES, KEPT } from "./memory.js";
export {
  validateProjectName,
  buildProject,
  buildProjectsIndex,
  PROJECT_KINDS,
  RESERVED_SLUGS,
  DEFAULT_KIND,
} from "./projects.js";
export {
  isCritical,
  planReview,
  checkOwnership,
  checkViolations,
  classifyFailure,
  nextWorker,
  buildHandoff,
  summarizeOutput,
  WORKERS,
  CRITICAL_PATTERNS,
} from "./team.js";
