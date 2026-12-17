import type { ExperienceType, ThemeConfig } from "./schemas";
import { themeConfigSchema, templateConfigSchemas, type TemplateId } from "./schemas";

export type ThemePresetId = Exclude<ThemeConfig["preset"], "custom">;

export const themePresets: Record<ThemePresetId, ThemeConfig> = {
  blush: {
    preset: "blush",
    primary: "#8d4a5a",
    accent: "#d7b4a3",
    background: "#fbf6f4",
    font: "serif",
    card: "soft",
    radius: "lg",
    decorative: "botanical",
  },
  celebration: {
    preset: "celebration",
    primary: "#c2410c",
    accent: "#e8b15a",
    background: "#fff8ef",
    font: "display",
    card: "elevated",
    radius: "lg",
    decorative: "confetti",
  },
  ivory: {
    preset: "ivory",
    primary: "#3f342b",
    accent: "#b08948",
    background: "#fbf7f0",
    font: "serif",
    card: "outlined",
    radius: "sm",
    decorative: "rings",
  },
  festive: {
    preset: "festive",
    primary: "#1f4d3a",
    accent: "#9f2d3a",
    background: "#f4f7f4",
    font: "serif",
    card: "elevated",
    radius: "md",
    decorative: "snow",
  },
  ink: {
    preset: "ink",
    primary: "#1c1917",
    accent: "#78716c",
    background: "#f7f5f2",
    font: "sans",
    card: "outlined",
    radius: "md",
    decorative: "none",
  },
};

export type TemplateDefinition = {
  id: TemplateId;
  type: ExperienceType;
  preset: ThemePresetId;
  templateVersion: 1;
};

export const templates: TemplateDefinition[] = [
  { id: "baby-shower", type: "gift_registry", preset: "blush", templateVersion: 1 },
  { id: "birthday", type: "gift_registry", preset: "celebration", templateVersion: 1 },
  { id: "wedding", type: "gift_registry", preset: "ivory", templateVersion: 1 },
  { id: "anniversary", type: "gift_registry", preset: "ivory", templateVersion: 1 },
  { id: "valentines", type: "gift_registry", preset: "blush", templateVersion: 1 },
  { id: "christmas", type: "gift_registry", preset: "festive", templateVersion: 1 },
  { id: "housewarming", type: "gift_registry", preset: "celebration", templateVersion: 1 },
  { id: "graduation", type: "gift_registry", preset: "ink", templateVersion: 1 },
  { id: "secret-santa", type: "secret_santa", preset: "festive", templateVersion: 1 },
  { id: "personal-todo", type: "task_list", preset: "ink", templateVersion: 1 },
  { id: "shared-todo", type: "task_list", preset: "ink", templateVersion: 1 },
  { id: "shopping", type: "task_list", preset: "ink", templateVersion: 1 },
  { id: "grocery", type: "task_list", preset: "ink", templateVersion: 1 },
  { id: "travel", type: "task_list", preset: "celebration", templateVersion: 1 },
  { id: "housewarming-planner", type: "task_list", preset: "celebration", templateVersion: 1 },
  { id: "party", type: "task_list", preset: "celebration", templateVersion: 1 },
  { id: "desire-map", type: "vision_board", preset: "blush", templateVersion: 1 },
  { id: "vision-custom", type: "vision_board", preset: "ivory", templateVersion: 1 },
];

type SeedCategory = { title: string; description: string };

/**
 * Classic 3x3 desire map, read row by row (top-left to bottom-right). These are only
 * defaults seeded into a new board; users can rename, add, delete and reorder freely.
 */
const desireMapCategories: Record<string, SeedCategory[]> = {
  en: [
    { title: "Wealth", description: "Money, abundance and the comfort you want to feel." },
    { title: "Fame & Achievements", description: "Recognition, milestones and what you want to be known for." },
    { title: "Love & Marriage", description: "Partnership, romance and the relationship you dream of." },
    { title: "Family & Health", description: "Energy, wellbeing and the people closest to you." },
    { title: "Me & Beauty", description: "You at the center — how you want to look, feel and live." },
    { title: "Children & Creativity", description: "Kids, projects and everything you want to create." },
    { title: "Knowledge & Education", description: "Skills, books, courses and personal growth." },
    { title: "Career & Work", description: "Your work, business and professional path." },
    { title: "Travel, Friends & Support", description: "Places to see, friends and the people who help you." },
  ],
  sr: [
    { title: "Bogatstvo", description: "Novac, izobilje i komfor koji želiš da osećaš." },
    { title: "Slava i uspesi", description: "Priznanja, prekretnice i ono po čemu želiš da budeš poznat/a." },
    { title: "Ljubav i brak", description: "Partnerstvo, romantika i odnos o kom sanjaš." },
    { title: "Porodica i zdravlje", description: "Energija, dobro zdravlje i najbliži ljudi." },
    { title: "Ja i lepota", description: "Ti u centru — kako želiš da izgledaš, se osećaš i živiš." },
    { title: "Deca i kreativnost", description: "Deca, projekti i sve što želiš da stvoriš." },
    { title: "Znanje i obrazovanje", description: "Veštine, knjige, kursevi i lični rast." },
    { title: "Karijera i posao", description: "Tvoj posao, biznis i profesionalni put." },
    { title: "Putovanja, prijatelji i podrška", description: "Mesta koja želiš da vidiš, prijatelji i ljudi koji ti pomažu." },
  ],
};

/** Categories a new board starts with. Empty for templates without defaults. */
export function defaultVisionCategories(templateId: string, locale?: string | null): SeedCategory[] {
  if (templateId !== "desire-map") return [];
  const language = (locale ?? "en").slice(0, 2).toLowerCase();
  const seeds = desireMapCategories[language] ?? desireMapCategories.en ?? [];
  return seeds.map((category) => ({ ...category }));
}

export function getTemplate(id: string): TemplateDefinition | undefined {
  return templates.find((template) => template.id === id);
}

/** Per-template atmosphere tweaks so pages feel distinct beyond a colour swap. */
const templateAtmosphere: Record<string, Partial<ThemeConfig>> = {
  "baby-shower": { font: "serif", decorative: "botanical", radius: "lg", card: "soft" },
  birthday: { font: "display", decorative: "confetti", radius: "lg", card: "elevated" },
  wedding: { font: "serif", decorative: "rings", radius: "sm", card: "outlined", primary: "#3f342b", accent: "#b08948" },
  anniversary: { font: "serif", decorative: "rings", radius: "sm", card: "outlined" },
  valentines: { font: "serif", decorative: "botanical", radius: "lg", primary: "#8d4a5a", accent: "#e8b4bc" },
  christmas: { font: "serif", decorative: "snow", radius: "md", card: "elevated", primary: "#1f4d3a", accent: "#9f2d3a" },
  housewarming: { font: "display", decorative: "botanical", radius: "md", card: "soft", primary: "#5c4a2e", accent: "#c4a574" },
  graduation: { font: "sans", decorative: "none", radius: "md", card: "outlined", primary: "#1c1917", accent: "#78716c" },
  "secret-santa": { font: "serif", decorative: "snow", radius: "md", card: "elevated", primary: "#1f4d3a", accent: "#c45c26" },
  travel: { font: "display", decorative: "none", radius: "lg", card: "elevated", primary: "#0f4c5c", accent: "#e36414" },
  shopping: { font: "sans", decorative: "none", radius: "md", card: "outlined" },
  grocery: { font: "sans", decorative: "none", radius: "md", card: "soft", primary: "#2f5d50", accent: "#7aa874" },
  party: { font: "display", decorative: "confetti", radius: "lg", card: "elevated" },
  "desire-map": { font: "serif", decorative: "botanical", radius: "lg", card: "soft", primary: "#7a4a5e", accent: "#d9a46b", background: "#fbf6f2" },
  "vision-custom": { font: "serif", decorative: "none", radius: "lg", card: "soft", primary: "#3f342b", accent: "#c08a5a" },
};

export function resolveTheme(templateId: string, overrides?: Partial<ThemeConfig>): ThemeConfig {
  const template = getTemplate(templateId);
  const base = themePresets[template?.preset ?? "ink"];
  const atmosphere = templateAtmosphere[templateId] ?? {};
  return themeConfigSchema.parse({
    ...base,
    ...atmosphere,
    ...overrides,
    preset: overrides?.preset ?? base.preset,
  });
}

export function parseTemplateConfig(templateId: string, config: unknown) {
  const schema = templateConfigSchemas[templateId as TemplateId];
  if (!schema) {
    throw new Error(`Unknown template: ${templateId}`);
  }
  return schema.parse(config);
}
