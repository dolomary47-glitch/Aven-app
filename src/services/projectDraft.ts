import * as yaml from 'js-yaml';
import {
  DraftNoteItem,
  DraftTaskItem,
  DraftTasksByStatus,
  DraftValidationIssue,
  DraftValidationResult,
  Project,
  ProjectColorId,
  ProjectDraftData,
  ProjectNote,
  ProjectTask,
  ProjectTypeId,
  TaskPriority,
  TaskStatus,
  TemplateId,
} from '../types/aven';
import {
  PROJECT_COLORS,
  PROJECT_TEMPLATES,
  PROJECT_TYPES,
  getTemplateById,
  hexToColorId,
  normalizeTemplateId,
  projectTypeLabelToId,
} from '../data/templateRegistry';

export const DRAFT_FORMAT_ID = 'veyn-project-draft';
const LEGACY_DRAFT_FORMAT_ID = 'aven-project-draft';
export const DRAFT_SCHEMA_VERSION = 1;

const VALID_TYPE_IDS = new Set<ProjectTypeId>(PROJECT_TYPES.map((t) => t.id));
const VALID_COLOR_IDS = new Set<ProjectColorId>(PROJECT_COLORS.map((c) => c.id));
const VALID_TEMPLATE_IDS = new Set<TemplateId>(PROJECT_TEMPLATES.map((t) => t.id));
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high']);
const TASK_STATUS_KEYS: TaskStatus[] = ['todo', 'in_progress', 'in_review', 'done'];

const KNOWN_ROOT_KEYS = new Set([
  'format',
  'schema_version',
  'project',
  'tasks',
  'notes',
  'documents',
]);

const SECRET_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: 'OpenAI / API Secret Key', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { label: 'GitHub Token', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: 'Google API Key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { label: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  {
    label: 'Assigned Secret / Token',
    regex: /\b(?:api[_-]?key|secret|access[_-]?token|password|client[_-]?secret)\s*[:=]\s*['"]?[A-Za-z0-9_/+=-]{16,}['"]?/i,
  },
];

export interface SecretFinding {
  field: string;
  label: string;
}

export function detectPotentialSecrets(data: ProjectDraftData): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const checkText = (field: string, value: string | undefined) => {
    if (!value) return;
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.regex.test(value)) {
        findings.push({ field, label: pattern.label });
      }
    }
  };

  checkText('project.description', data.project.description);
  checkText('documents.readme', data.documents.readme);
  checkText('documents.architecture', data.documents.architecture);
  checkText('bodyMarkdown', data.bodyMarkdown);
  for (const status of TASK_STATUS_KEYS) {
    for (const t of data.tasks[status]) {
      checkText(`tasks.${status}.${t.title}`, t.description);
    }
  }
  for (const n of data.notes) {
    checkText(`notes.${n.title}`, n.content);
  }
  return findings;
}

export function makeDraftId(prefix = 'draft'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function buildDefaultReadme(
  name: string,
  description: string,
  templateId: TemplateId
): string {
  const tpl = getTemplateById(templateId);
  const cleanName = name.trim() || 'Untitled Project';
  const cleanDesc =
    description.trim() || '[Placeholder: Add a concise summary of what this project does and who it is for.]';

  const setupLines = [
    tpl.requiredTools.length > 0
      ? `- Required tools: ${tpl.requiredTools.join(', ')}`
      : '- Required tools: None required beyond a local editor',
    tpl.installCommand ? `- Install dependencies: \`${tpl.installCommand}\`` : null,
    tpl.runCommand ? `- Run locally: \`${tpl.runCommand}\`` : null,
  ].filter(Boolean);

  return [
    `# ${cleanName}`,
    '',
    cleanDesc,
    '',
    '## Stack',
    '',
    `- Template: ${tpl.name}`,
    tpl.technologies.length > 0
      ? `- Technologies: ${tpl.technologies.join(', ')}`
      : '- Technologies: [Placeholder: Specify languages or frameworks]',
    '',
    '## Setup',
    '',
    ...setupLines,
    '',
    '## Next Steps',
    '',
    '- [Placeholder: Document environment variables in a local `.env.example` file — never commit secrets.]',
    '- [Placeholder: Add build, test, and deployment instructions.]',
    '',
  ].join('\n');
}

export function buildDefaultArchitecture(
  name: string,
  typeId: ProjectTypeId,
  templateId: TemplateId
): string {
  const tpl = getTemplateById(templateId);
  const cleanName = name.trim() || 'Untitled Project';
  const entryList =
    tpl.expectedEntryFiles.length > 0
      ? tpl.expectedEntryFiles.map((f) => `- \`${f}\``).join('\n')
      : '- [Placeholder: Add main entry points once defined]';

  return [
    `# ${cleanName} — Architecture`,
    '',
    '## Overview',
    '',
    `- Project type: \`${typeId}\``,
    `- Starter template: \`${tpl.id}\` (${tpl.name} v${tpl.version})`,
    '- [Placeholder: Describe the high-level system architecture and primary data flow.]',
    '',
    '## Key Files & Directories',
    '',
    entryList,
    '- `.veyn/` — Local Veyn workspace metadata, draft snapshot, tasks, notes, and generation manifest.',
    '',
    '## Components & Modules',
    '',
    '- [Placeholder: List core modules, services, or routes and their responsibilities.]',
    '',
    '## Data & Persistence',
    '',
    '- [Placeholder: Document database, local storage, or external API dependencies.]',
    '',
    '## Security & Configuration',
    '',
    '- [Placeholder: Outline authentication, validation rules, and configuration management.]',
    '- Never store API keys, tokens, or credentials inside `.veyn/` or draft Markdown files.',
    '',
  ].join('\n');
}

export function createEmptyDraftData(overrides?: Partial<ProjectDraftData['project']>): ProjectDraftData {
  const template: TemplateId = overrides?.template ?? 'react_vite';
  const tpl = getTemplateById(template);
  const name = overrides?.name ?? '';
  const description = overrides?.description ?? '';
  const type: ProjectTypeId = overrides?.type ?? tpl.suggestedTypeId;

  return {
    format: DRAFT_FORMAT_ID,
    schema_version: DRAFT_SCHEMA_VERSION,
    project: {
      name,
      description,
      type,
      category: overrides?.category ?? 'Personal',
      color: overrides?.color ?? 'cobalt',
      template,
    },
    tasks: {
      todo: [],
      in_progress: [],
      in_review: [],
      done: [],
    },
    notes: [],
    documents: {
      readme: '',
      architecture: '',
    },
  };
}

export function projectToDraftData(project: Project): ProjectDraftData {
  const tasks: DraftTasksByStatus = {
    todo: [],
    in_progress: [],
    in_review: [],
    done: [],
  };

  for (const t of project.tasks) {
    tasks[t.status].push({
      id: t.id,
      title: t.title,
      description: t.description,
      priority: t.priority,
    });
  }

  const notes: DraftNoteItem[] = project.notes.map((n) => ({
    id: n.id,
    title: n.title,
    content: n.content,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  }));

  const findDoc = (target: string): string => {
    const stack = [...project.files];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (node.type === 'file' && node.path.toLowerCase() === target.toLowerCase()) {
        return node.content ?? '';
      }
      if (node.children) stack.push(...node.children);
    }
    return '';
  };

  return {
    format: DRAFT_FORMAT_ID,
    schema_version: DRAFT_SCHEMA_VERSION,
    project: {
      name: project.name,
      description: project.description,
      type: projectTypeLabelToId(project.type),
      category: project.category,
      color: hexToColorId(project.accentColor),
      template: normalizeTemplateId(project.templateId) ?? 'empty',
    },
    tasks,
    notes,
    documents: {
      readme: findDoc('README.md'),
      architecture: findDoc('ARCHITECTURE.md'),
    },
  };
}

export function validateProjectDraft(data: ProjectDraftData): DraftValidationResult {
  const errors: DraftValidationIssue[] = [];
  const warnings: DraftValidationIssue[] = [];

  if (data.format !== DRAFT_FORMAT_ID && data.format !== LEGACY_DRAFT_FORMAT_ID) {
    errors.push({
      field: 'format',
      message: `Expected format "${DRAFT_FORMAT_ID}", got "${String(data.format)}".`,
      severity: 'error',
    });
  }

  if (typeof data.schema_version !== 'number' || data.schema_version !== DRAFT_SCHEMA_VERSION) {
    errors.push({
      field: 'schema_version',
      message: `Unsupported schema_version "${String(data.schema_version)}". Expected ${DRAFT_SCHEMA_VERSION}.`,
      severity: 'error',
    });
  }

  if (!data.project.name || !data.project.name.trim()) {
    errors.push({
      field: 'project.name',
      message: 'Project name is required.',
      severity: 'error',
    });
  } else if (data.project.name.trim().length > 100) {
    errors.push({
      field: 'project.name',
      message: 'Project name must be 100 characters or fewer.',
      severity: 'error',
    });
  }

  if (!VALID_TYPE_IDS.has(data.project.type)) {
    errors.push({
      field: 'project.type',
      message: `Invalid project type "${String(data.project.type)}". Allowed: ${Array.from(VALID_TYPE_IDS).join(', ')}.`,
      severity: 'error',
    });
  }

  if (!VALID_COLOR_IDS.has(data.project.color)) {
    errors.push({
      field: 'project.color',
      message: `Invalid project color "${String(data.project.color)}". Allowed: ${Array.from(VALID_COLOR_IDS).join(', ')}.`,
      severity: 'error',
    });
  }

  if (!VALID_TEMPLATE_IDS.has(data.project.template)) {
    errors.push({
      field: 'project.template',
      message: `Invalid template "${String(data.project.template)}". Allowed: ${Array.from(VALID_TEMPLATE_IDS).join(', ')}.`,
      severity: 'error',
    });
  } else {
    const tpl = getTemplateById(data.project.template);
    if (VALID_TYPE_IDS.has(data.project.type) && !tpl.compatibleTypes.includes(data.project.type)) {
      warnings.push({
        field: 'project.type',
        message: `Template "${tpl.name}" is usually paired with ${tpl.compatibleTypes.join(', ')} rather than "${data.project.type}".`,
        severity: 'warning',
      });
    }
  }

  if (!data.project.description.trim()) {
    warnings.push({
      field: 'project.description',
      message: 'Adding a short description improves README.md and project overview clarity.',
      severity: 'warning',
    });
  }

  for (const status of TASK_STATUS_KEYS) {
    const list = data.tasks[status];
    if (!Array.isArray(list)) {
      errors.push({
        field: `tasks.${status}`,
        message: `tasks.${status} must be an array.`,
        severity: 'error',
      });
      continue;
    }
    list.forEach((task, idx) => {
      if (!task.title || !task.title.trim()) {
        errors.push({
          field: `tasks.${status}[${idx}].title`,
          message: `Task #${idx + 1} in "${status}" is missing a title.`,
          severity: 'error',
        });
      }
      if (!VALID_PRIORITIES.has(task.priority)) {
        errors.push({
          field: `tasks.${status}[${idx}].priority`,
          message: `Task "${task.title || idx + 1}" has invalid priority "${String(task.priority)}". Allowed: low, medium, high.`,
          severity: 'error',
        });
      }
    });
  }

  data.notes.forEach((note, idx) => {
    if (!note.title || !note.title.trim()) {
      errors.push({
        field: `notes[${idx}].title`,
        message: `Note #${idx + 1} is missing a title.`,
        severity: 'error',
      });
    }
  });

  const secrets = detectPotentialSecrets(data);
  for (const finding of secrets) {
    warnings.push({
      field: finding.field,
      message: `Possible secret detected (${finding.label}). Remove credentials before saving or generating.`,
      severity: 'warning',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function serializeProjectDraft(data: ProjectDraftData): string {
  const cleanTasks: Record<TaskStatus, Array<{ title: string; description: string; priority: TaskPriority }>> = {
    todo: data.tasks.todo.map((t) => ({
      title: t.title.trim(),
      description: t.description ?? '',
      priority: t.priority,
    })),
    in_progress: data.tasks.in_progress.map((t) => ({
      title: t.title.trim(),
      description: t.description ?? '',
      priority: t.priority,
    })),
    in_review: data.tasks.in_review.map((t) => ({
      title: t.title.trim(),
      description: t.description ?? '',
      priority: t.priority,
    })),
    done: data.tasks.done.map((t) => ({
      title: t.title.trim(),
      description: t.description ?? '',
      priority: t.priority,
    })),
  };

  const cleanNotes = data.notes.map((n) => ({
    title: n.title.trim(),
    content: n.content ?? '',
    createdAt: n.createdAt || new Date().toISOString(),
  }));

  const frontMatterObj: Record<string, unknown> = {
    format: DRAFT_FORMAT_ID,
    schema_version: DRAFT_SCHEMA_VERSION,
    project: {
      name: data.project.name.trim(),
      description: data.project.description ?? '',
      type: data.project.type,
      category: data.project.category.trim() || 'Personal',
      color: data.project.color,
      template: data.project.template,
    },
    tasks: cleanTasks,
    notes: cleanNotes,
    documents: {
      readme: data.documents.readme ?? '',
      architecture: data.documents.architecture ?? '',
    },
    ...(data.extraFrontMatter ?? {}),
  };

  const yamlText = yaml.dump(frontMatterObj, {
    lineWidth: 120,
    noRefs: true,
    sortKeys: false,
  });

  const body =
    data.bodyMarkdown !== undefined && data.bodyMarkdown.trim().length > 0
      ? data.bodyMarkdown.trimEnd()
      : [
          `# ${data.project.name.trim() || 'Project Draft'}`,
          '',
          data.project.description.trim() || 'Project blueprint managed by Veyn.',
          '',
          '> This file uses the canonical `veyn-project-draft` schema (v1).',
          '> Import it in Veyn → Drafts to review, edit, and generate the project locally.',
        ].join('\n');

  return `---\n${yamlText}---\n\n${body}\n`;
}

export interface ParseDraftResult {
  ok: boolean;
  data?: ProjectDraftData;
  validation: DraftValidationResult;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function parseProjectDraft(markdown: string): ParseDraftResult {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/);

  if (!match) {
    return {
      ok: false,
      validation: {
        valid: false,
        errors: [
          {
            field: 'front_matter',
            message: 'Missing YAML front matter block delimited by `---`.',
            severity: 'error',
          },
        ],
        warnings: [],
      },
    };
  }

  let raw: unknown;
  try {
    raw = yaml.load(match[1], { schema: yaml.JSON_SCHEMA });
  } catch (err) {
    return {
      ok: false,
      validation: {
        valid: false,
        errors: [
          {
            field: 'yaml',
            message: `Invalid YAML syntax: ${err instanceof Error ? err.message : String(err)}`,
            severity: 'error',
          },
        ],
        warnings: [],
      },
    };
  }

  const root = asPlainObject(raw);
  if (!root) {
    return {
      ok: false,
      validation: {
        valid: false,
        errors: [
          {
            field: 'front_matter',
            message: 'YAML front matter must be a mapping object.',
            severity: 'error',
          },
        ],
        warnings: [],
      },
    };
  }

  const errors: DraftValidationIssue[] = [];
  const warnings: DraftValidationIssue[] = [];

  const formatRaw = asString(root.format);
  if (formatRaw !== DRAFT_FORMAT_ID && formatRaw !== LEGACY_DRAFT_FORMAT_ID) {
    errors.push({
      field: 'format',
      message: `Expected format "${DRAFT_FORMAT_ID}", got "${formatRaw || '(missing)'}".`,
      severity: 'error',
    });
  }

  const versionRaw = root.schema_version;
  if (typeof versionRaw !== 'number' || versionRaw !== DRAFT_SCHEMA_VERSION) {
    errors.push({
      field: 'schema_version',
      message: `Unsupported schema_version "${String(versionRaw ?? '(missing)')}". Expected ${DRAFT_SCHEMA_VERSION}.`,
      severity: 'error',
    });
  }

  const projectObj = asPlainObject(root.project);
  if (!projectObj) {
    errors.push({
      field: 'project',
      message: 'Missing or invalid "project" object in front matter.',
      severity: 'error',
    });
  }

  const rawType = asString(projectObj?.type);
  const rawColor = asString(projectObj?.color, 'cobalt');
  const rawTemplate = asString(projectObj?.template);
  const normalizedTpl = normalizeTemplateId(rawTemplate);

  const typeId = VALID_TYPE_IDS.has(rawType as ProjectTypeId)
    ? (rawType as ProjectTypeId)
    : (rawType as ProjectTypeId);

  const colorId = VALID_COLOR_IDS.has(rawColor as ProjectColorId)
    ? (rawColor as ProjectColorId)
    : (rawColor as ProjectColorId);

  if (rawTemplate && !normalizedTpl) {
    errors.push({
      field: 'project.template',
      message: `Unknown template "${rawTemplate}". Allowed: ${Array.from(VALID_TEMPLATE_IDS).join(', ')}.`,
      severity: 'error',
    });
  } else if (rawTemplate && normalizedTpl && rawTemplate !== normalizedTpl) {
    warnings.push({
      field: 'project.template',
      message: `Normalized template alias "${rawTemplate}" to canonical ID "${normalizedTpl}".`,
      severity: 'warning',
    });
  }

  const tasksObj = asPlainObject(root.tasks) ?? {};
  const tasks: DraftTasksByStatus = {
    todo: [],
    in_progress: [],
    in_review: [],
    done: [],
  };

  for (const status of TASK_STATUS_KEYS) {
    const rawList = tasksObj[status];
    if (rawList === undefined || rawList === null) continue;
    if (!Array.isArray(rawList)) {
      errors.push({
        field: `tasks.${status}`,
        message: `tasks.${status} must be a list of task objects.`,
        severity: 'error',
      });
      continue;
    }
    rawList.forEach((item, idx) => {
      const obj = asPlainObject(item);
      if (!obj) {
        errors.push({
          field: `tasks.${status}[${idx}]`,
          message: `Task #${idx + 1} in "${status}" must be an object.`,
          severity: 'error',
        });
        return;
      }
      const priorityRaw = asString(obj.priority, 'medium').toLowerCase() as TaskPriority;
      const taskItem: DraftTaskItem = {
        id: asString(obj.id) || makeDraftId('dt'),
        title: asString(obj.title),
        description: asString(obj.description),
        priority: priorityRaw,
      };
      tasks[status].push(taskItem);
    });
  }

  const notes: DraftNoteItem[] = [];
  if (root.notes !== undefined && root.notes !== null) {
    if (!Array.isArray(root.notes)) {
      errors.push({
        field: 'notes',
        message: '"notes" must be a list of note objects.',
        severity: 'error',
      });
    } else {
      root.notes.forEach((item, idx) => {
        const obj = asPlainObject(item);
        if (!obj) {
          errors.push({
            field: `notes[${idx}]`,
            message: `Note #${idx + 1} must be an object.`,
            severity: 'error',
          });
          return;
        }
        notes.push({
          id: asString(obj.id) || makeDraftId('dn'),
          title: asString(obj.title),
          content: asString(obj.content),
          createdAt: asString(obj.createdAt) || new Date().toISOString(),
        });
      });
    }
  }

  const docsObj = asPlainObject(root.documents) ?? {};
  const extraFrontMatter: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(root)) {
    if (!KNOWN_ROOT_KEYS.has(k)) {
      extraFrontMatter[k] = v;
    }
  }

  const bodyMarkdown = match[2] ? match[2].replace(/^\n+/, '').trimEnd() : undefined;

  const data: ProjectDraftData = {
    format:
      formatRaw === DRAFT_FORMAT_ID || formatRaw === LEGACY_DRAFT_FORMAT_ID
        ? formatRaw
        : (formatRaw as 'veyn-project-draft'),
    schema_version: typeof versionRaw === 'number' ? versionRaw : Number(versionRaw),
    project: {
      name: asString(projectObj?.name),
      description: asString(projectObj?.description),
      type: typeId,
      category: asString(projectObj?.category, 'Personal'),
      color: colorId,
      template: normalizedTpl ?? (rawTemplate as TemplateId),
    },
    tasks,
    notes,
    documents: {
      readme: asString(docsObj.readme),
      architecture: asString(docsObj.architecture),
    },
    bodyMarkdown,
    extraFrontMatter: Object.keys(extraFrontMatter).length > 0 ? extraFrontMatter : undefined,
  };

  const schemaCheck = validateProjectDraft(data);
  const allErrors = [...errors];
  for (const e of schemaCheck.errors) {
    if (!allErrors.some((existing) => existing.field === e.field && existing.message === e.message)) {
      allErrors.push(e);
    }
  }
  const allWarnings = [...warnings];
  for (const w of schemaCheck.warnings) {
    if (!allWarnings.some((existing) => existing.field === w.field && existing.message === w.message)) {
      allWarnings.push(w);
    }
  }

  return {
    ok: allErrors.length === 0,
    data,
    validation: {
      valid: allErrors.length === 0,
      errors: allErrors,
      warnings: allWarnings,
    },
  };
}

export function countDraftTasks(tasks: DraftTasksByStatus): number {
  return (
    tasks.todo.length +
    tasks.in_progress.length +
    tasks.in_review.length +
    tasks.done.length
  );
}

export function draftTasksToProjectTasks(tasks: DraftTasksByStatus): ProjectTask[] {
  const now = new Date().toISOString();
  const out: ProjectTask[] = [];
  for (const status of TASK_STATUS_KEYS) {
    for (const item of tasks[status]) {
      out.push({
        id: item.id || makeDraftId('t'),
        title: item.title.trim(),
        description: item.description ?? '',
        status,
        priority: item.priority,
        category: 'Planned',
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  return out;
}

export function draftNotesToProjectNotes(notes: DraftNoteItem[]): ProjectNote[] {
  const now = new Date().toISOString();
  return notes.map((n) => ({
    id: n.id || makeDraftId('n'),
    title: n.title.trim(),
    content: n.content ?? '',
    category: 'Blueprint',
    createdAt: n.createdAt || now,
    updatedAt: n.updatedAt || now,
  }));
}

export function buildAiDraftPrompt(options: {
  idea: string;
  preferredTemplate?: TemplateId | '';
  preferredType?: ProjectTypeId | '';
}): string {
  const templateList = PROJECT_TEMPLATES.map(
    (t) => `  - \`${t.id}\`: ${t.name} (${t.defaultType}) — ${t.description}`
  ).join('\n');

  const typeList = PROJECT_TYPES.map((t) => `\`${t.id}\``).join(', ');
  const colorList = PROJECT_COLORS.map((c) => `\`${c.id}\``).join(', ');

  const preferences: string[] = [];
  if (options.preferredTemplate) {
    preferences.push(`- Preferred template: \`${options.preferredTemplate}\``);
  }
  if (options.preferredType) {
    preferences.push(`- Preferred project type: \`${options.preferredType}\``);
  }

  return `You are helping me plan a software project for Veyn, a local-first developer workspace.

## Workflow
1. First, read my project idea below.
2. Ask concise clarifying questions about any important missing details (scope, target platform, architecture, key features, or constraints). Do NOT generate the final file yet if critical details are unclear.
3. Once I confirm the answers, output **one single Markdown file** named \`project-draft.md\` wrapped in a \`\`\`markdown code block that strictly follows the canonical schema below.

## Rules
- Use valid YAML front matter delimited by \`---\`.
- Do NOT invent API keys, tokens, secrets, or real credentials.
- Do NOT include executable shell commands inside front matter.
- Use **only** the allowed enum IDs listed below.
- Leave \`[Placeholder: ...]\` markers in \`readme\` or \`architecture\` for details not yet decided.
- Organize initial tasks into the 4 exact status buckets: \`todo\`, \`in_progress\`, \`in_review\`, \`done\`.
- Allowed task priorities: \`low\`, \`medium\`, \`high\`.

## Allowed Enum IDs
- \`project.type\`: ${typeList}
- \`project.color\`: ${colorList}
- \`project.template\`:
${templateList}

## Required \`project-draft.md\` Schema
\`\`\`markdown
---
format: veyn-project-draft
schema_version: 1
project:
  name: "My Project"
  description: "Concise description of the project."
  type: web_app
  category: Personal
  color: cobalt
  template: react_vite
tasks:
  todo:
    - title: "Define core screens"
      description: "Sketch the main flows and data models."
      priority: high
  in_progress: []
  in_review: []
  done: []
notes:
  - title: "Initial Decisions"
    content: |
      # Initial Decisions
      - Key technical decisions and open questions.
documents:
  readme: |
    # My Project
    Concise README overview.
  architecture: |
    # Architecture
    High-level system structure and component boundaries.
---

# My Project
Optional human-readable summary below the front matter.
\`\`\`

## My Project Idea
${options.idea.trim() || '[Describe your project idea here]'}
${preferences.length > 0 ? `\n## Preferences\n${preferences.join('\n')}\n` : ''}`;
}
