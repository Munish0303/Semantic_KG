/** Plain-language definitions shown on hover wherever <Term> is used. */
export const GLOSSARY: Record<string, string> = {
  "knowledge graph": "A database that stores things (reactors, sensors, recipes, batches) as boxes and the links between them as arrows. Here: Neo4j.",
  ontology: "A machine-readable dictionary of the plant: what each kind of thing is called (EN/DE), synonyms, what codes mean, what equipment can do, and which data is valid.",
  "ISA-88": "The industry standard for batch production. It splits a plant into Site → Area → Process cell → Unit → Equipment module, and a recipe into Unit procedures → Operations → Phases.",
  unit: "One main machine in the plant, e.g. reactor R101 or mixer M201. A batch runs on one unit at a time.",
  "equipment module": "A function block inside a unit, e.g. the heating jacket or the agitator of reactor R101.",
  phase: "The smallest recipe step: heat, hold, stir, cool, dose …",
  "unit procedure": "The part of a recipe that runs on one unit, e.g. \"Citrus Base on a reactor\".",
  recipe: "The instructions for making one product (e.g. Citrus Base), split into unit procedures and phases.",
  batch: "One production run of a recipe. The simulated plant has 30 batches.",
  capability: "Something a piece of equipment can do, e.g. Heating up to 150 °C or HighShearMixing. Recipe phases require capabilities.",
  Cypher: "Neo4j's query language (like SQL for graphs). The AI writes Cypher; the database runs it.",
  SHACL: "A W3C standard for writing data rules, e.g. \"every sensor tag must have a unit\". Data that breaks a rule becomes a finding.",
  SKOS: "A W3C standard for vocabularies: preferred names, synonyms and translations of terms and codes.",
  OWL: "A W3C standard for describing classes of things and how they relate (e.g. a Reactor is a kind of Unit).",
  n10s: "Neosemantics: the Neo4j plugin that loads OWL/SKOS/SHACL files into the database and runs SHACL validation.",
  LLM: "Large language model. Here: Groq-hosted open models that translate text to queries and write reports. The LLM never decides; rules and graph traversals do.",
  traversal: "Walking from one box in the graph along its arrows to everything connected to it.",
};

export type GlossaryKey = keyof typeof GLOSSARY;
