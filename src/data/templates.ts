export {
  ACCENT_SWATCHES,
  PROJECT_COLORS,
  PROJECT_TEMPLATES,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
  colorIdToHex,
  getTemplateById,
  hexToColorId,
  normalizeTemplateId,
  projectTypeIdToLabel,
  projectTypeLabelToId,
  resolveTemplateScaffoldCommand,
  templateSupportsCliSetup,
} from './templateRegistry';
export type { ProjectColorMeta, ProjectTemplate, ProjectTypeMeta } from './templateRegistry';
